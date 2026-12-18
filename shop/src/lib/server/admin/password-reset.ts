// 관리자 비밀번호 찾기: 계정 이메일로 재설정 링크(30분 유효, 한 번만 사용)를 보낸다.
// - 관리자 계정이 있는지 알 수 없도록 이메일이 없어도 같은 응답을 준다.
// - 같은 계정에는 1분에 한 번, 1시간에 5번까지만 보낸다.
// - 토큰 원문은 메일에만 있고 DB 에는 해시만 둔다. 재설정하면 그 계정의 모든 로그인·남은 링크·로그인 잠금을 지운다.
import { createHash, randomBytes } from "node:crypto";
import { and, count, eq, gt, isNull } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { AppError } from "../errors";
import { button, esc, layout, plain } from "../mail/layout";
import { queueMail, sendMail, siteUrl } from "../mail/send";
import { hashPassword } from "../password";
import { audit } from "./auth";
import { clearLoginLocks } from "./login-lock";

const { adminUsers, adminSessions, adminPasswordResetTokens: tokens } = schema;
const TTL_MS = 30 * 60_000;
const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");

export async function requestAdminPasswordReset(emailRaw: string) {
  const email = emailRaw.trim().toLowerCase();
  const [user] = await db
    .select({ id: adminUsers.id, name: adminUsers.name, email: adminUsers.email })
    .from(adminUsers)
    .where(and(eq(adminUsers.email, email), eq(adminUsers.active, true)));
  if (!user) return;

  const now = Date.now();
  const [[{ lastHour }], [recent]] = await Promise.all([
    db
      .select({ lastHour: count() })
      .from(tokens)
      .where(and(eq(tokens.adminId, user.id), gt(tokens.createdAt, new Date(now - 3600_000)))),
    db
      .select({ id: tokens.tokenHash })
      .from(tokens)
      .where(and(eq(tokens.adminId, user.id), gt(tokens.createdAt, new Date(now - 60_000)))),
  ]);
  if (lastHour >= 5 || recent) return;

  const token = randomBytes(32).toString("base64url");
  await db.insert(tokens).values({ tokenHash: sha256(token), adminId: user.id, expiresAt: new Date(now + TTL_MS) });
  await audit(user.id, "auth.password_reset_requested", `admin:${user.id}`);

  const link = `${siteUrl()}/admin/login/reset?token=${token}`;
  queueMail(async () => {
    const html = await layout(
      "관리자 비밀번호 재설정",
      `<p style="margin:0 0 16px">${esc(user.name)}님, 관리자 비밀번호 재설정을 요청하셨습니다. 아래 버튼을 눌러 새 비밀번호를 정해 주세요.</p>
<p style="margin:0 0 20px">${button(link, "비밀번호 재설정하기")}</p>
<p style="margin:0;color:#888;font-size:13px">링크는 30분 동안 한 번만 쓸 수 있습니다. 직접 요청하지 않으셨다면 이 메일을 무시해 주세요. 비밀번호는 바뀌지 않습니다.</p>`,
    );
    const text = plain([`${user.name}님, 관리자 비밀번호 재설정 링크입니다 (30분 유효).`, link, "", "직접 요청하지 않으셨다면 이 메일을 무시해 주세요."]);
    await sendMail({ kind: "password_reset", to: user.email, subject: "[관리자] 비밀번호 재설정 링크를 보내 드립니다", html, text });
  });
}

const invalidLink = () => new AppError(400, "RESET_LINK_INVALID", "링크가 만료되었거나 이미 사용되었습니다. 비밀번호 찾기를 다시 해 주세요.");

/** 링크가 아직 쓸 수 있는지 (화면에서 미리 확인) */
export async function checkAdminResetToken(token: string) {
  const [row] = await db
    .select({ id: tokens.adminId })
    .from(tokens)
    .innerJoin(adminUsers, eq(adminUsers.id, tokens.adminId))
    .where(and(eq(tokens.tokenHash, sha256(token)), isNull(tokens.usedAt), gt(tokens.expiresAt, new Date()), eq(adminUsers.active, true)));
  return !!row;
}

export async function resetAdminPassword(token: string, password: string) {
  const passwordHash = await hashPassword(password);
  const admin = await db.transaction(async (tx) => {
    // 같은 링크로 동시에 두 번 와도 한 번만 성공하도록 '아직 안 쓴 것'만 사용 처리
    const [used] = await tx
      .update(tokens)
      .set({ usedAt: new Date() })
      .where(and(eq(tokens.tokenHash, sha256(token)), isNull(tokens.usedAt), gt(tokens.expiresAt, new Date())))
      .returning({ adminId: tokens.adminId });
    if (!used) throw invalidLink();
    const [updated] = await tx
      .update(adminUsers)
      .set({ passwordHash, failedLogins: 0, lockedUntil: null })
      .where(and(eq(adminUsers.id, used.adminId), eq(adminUsers.active, true)))
      .returning({ id: adminUsers.id, email: adminUsers.email });
    if (!updated) throw invalidLink();
    await tx.delete(adminSessions).where(eq(adminSessions.adminId, updated.id));
    await tx.delete(tokens).where(eq(tokens.adminId, updated.id));
    return updated;
  });
  await clearLoginLocks(admin.email);
  await audit(admin.id, "auth.password_reset", `admin:${admin.id}`);
}
