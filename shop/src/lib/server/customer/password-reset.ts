// 비밀번호 찾기: 가입 이메일로 재설정 링크(30분 유효, 한 번만 사용)를 보낸다.
// - 가입 여부를 알 수 없도록 이메일이 없어도 같은 응답을 준다.
// - 같은 회원에게는 1분에 한 번, 1시간에 5번까지만 보낸다.
// - 토큰 원문은 메일에만 있고 DB 에는 해시만 둔다. 재설정하면 그 회원의 모든 로그인과 남은 링크를 지운다.
import { createHash, randomBytes } from "node:crypto";
import { and, count, eq, gt, isNull } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { AppError } from "../errors";
import { hashPassword } from "../password";
import { button, esc, layout, plain } from "../mail/layout";
import { queueMail, sendMail, siteUrl } from "../mail/send";

const { customers, customerSessions, passwordResetTokens } = schema;
const TTL_MS = 30 * 60_000;
const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");

export async function requestPasswordReset(emailRaw: string) {
  const email = emailRaw.trim().toLowerCase();
  const [user] = await db
    .select({ id: customers.id, name: customers.name, email: customers.email })
    .from(customers)
    .where(and(eq(customers.email, email), isNull(customers.withdrawnAt)));
  if (!user?.email) return;
  const to = user.email;

  const now = Date.now();
  const [{ lastHour }] = await db
    .select({ lastHour: count() })
    .from(passwordResetTokens)
    .where(and(eq(passwordResetTokens.customerId, user.id), gt(passwordResetTokens.createdAt, new Date(now - 3600_000))));
  const [recent] = await db
    .select({ id: passwordResetTokens.tokenHash })
    .from(passwordResetTokens)
    .where(and(eq(passwordResetTokens.customerId, user.id), gt(passwordResetTokens.createdAt, new Date(now - 60_000))));
  if (lastHour >= 5 || recent) return;

  const token = randomBytes(32).toString("base64url");
  await db.insert(passwordResetTokens).values({ tokenHash: sha256(token), customerId: user.id, expiresAt: new Date(now + TTL_MS) });

  const link = `${siteUrl()}/login/reset?token=${token}`;
  queueMail(async () => {
    const html = await layout(
      "비밀번호 재설정",
      `<p style="margin:0 0 16px">${esc(user.name)}님, 비밀번호 재설정을 요청하셨습니다. 아래 버튼을 눌러 새 비밀번호를 정해 주세요.</p>
<p style="margin:0 0 20px">${button(link, "비밀번호 재설정하기")}</p>
<p style="margin:0;color:#888;font-size:13px">링크는 30분 동안 한 번만 쓸 수 있습니다. 직접 요청하지 않으셨다면 이 메일을 무시해 주세요. 비밀번호는 바뀌지 않습니다.</p>`,
    );
    const text = plain([`${user.name}님, 비밀번호 재설정 링크입니다 (30분 유효).`, link, "", "직접 요청하지 않으셨다면 이 메일을 무시해 주세요."]);
    await sendMail({ kind: "password_reset", to, subject: "[비밀번호 재설정] 링크를 보내 드립니다", html, text });
  });
}

const invalidLink = () => new AppError(400, "RESET_LINK_INVALID", "링크가 만료되었거나 이미 사용되었습니다. 비밀번호 찾기를 다시 해 주세요.");

/** 링크가 아직 쓸 수 있는지 (화면에서 미리 확인) */
export async function checkResetToken(token: string) {
  const [row] = await db
    .select({ id: passwordResetTokens.customerId })
    .from(passwordResetTokens)
    .innerJoin(customers, eq(customers.id, passwordResetTokens.customerId))
    .where(
      and(
        eq(passwordResetTokens.tokenHash, sha256(token)),
        isNull(passwordResetTokens.usedAt),
        gt(passwordResetTokens.expiresAt, new Date()),
        isNull(customers.withdrawnAt),
      ),
    );
  return !!row;
}

export async function resetPassword(token: string, password: string) {
  const passwordHash = await hashPassword(password);
  await db.transaction(async (tx) => {
    // 같은 링크로 동시에 두 번 와도 한 번만 성공하도록 '아직 안 쓴 것'만 사용 처리
    const [used] = await tx
      .update(passwordResetTokens)
      .set({ usedAt: new Date() })
      .where(and(eq(passwordResetTokens.tokenHash, sha256(token)), isNull(passwordResetTokens.usedAt), gt(passwordResetTokens.expiresAt, new Date())))
      .returning({ customerId: passwordResetTokens.customerId });
    if (!used) throw invalidLink();
    const updated = await tx
      .update(customers)
      .set({ passwordHash, failedLogins: 0, lockedUntil: null })
      .where(and(eq(customers.id, used.customerId), isNull(customers.withdrawnAt)))
      .returning({ id: customers.id });
    if (!updated.length) throw invalidLink();
    await tx.delete(customerSessions).where(eq(customerSessions.customerId, used.customerId));
    await tx.delete(passwordResetTokens).where(eq(passwordResetTokens.customerId, used.customerId));
  });
}
