import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, lt } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection, type NextRequest } from "next/server";
import { can, normalizePermissions, type AdminMenu, type PermissionLevel, type Permissions } from "@/lib/admin-permissions";
import { db, schema } from "@/lib/db";
import { ADMIN_MARK_COOKIE } from "@/lib/meta-events";
import { AppError } from "../errors";
import { assertSameOrigin } from "../http";
import { burnPasswordCheck, verifyPassword } from "../password";
import { clearLoginLocks, LOGIN_LOCK_MS, loginLocked, loginLockKeys, recordLoginFailure } from "./login-lock";
import { COOKIES } from "@/lib/app-keys";

const { adminUsers, adminSessions, adminLogs } = schema;

export { assertSameOrigin };

export const ADMIN_COOKIE = COOKIES.admin;
const SESSION_TTL_MS = 12 * 3600_000; // 12시간

export type Admin = { id: number; email: string; name: string; role: "owner" | "staff"; permissions: Permissions };

const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");

/**
 * 이메일·비밀번호 확인 후 세션 쿠키를 발급한다.
 * 잠금은 계정이 있든 없든 같은 규칙이다 (login-lock.ts): 같은 이메일·같은 IP 로 5번 틀리면 15분,
 * 같은 이메일로 여러 IP 합계 30번 틀리면 이메일 전체가 15분 잠긴다.
 */
export async function login(emailRaw: string, password: string, ip: string): Promise<Admin> {
  const email = emailRaw.trim().toLowerCase();
  const invalid = new AppError(401, "INVALID_CREDENTIALS", "이메일 또는 비밀번호가 올바르지 않습니다.");
  const locked = new AppError(423, "LOCKED", "로그인 시도가 너무 많아 잠시 잠겼습니다. 15분 뒤 다시 시도하거나 비밀번호 찾기를 이용해 주세요.");
  const keys = loginLockKeys(email, ip);
  if (await loginLocked(keys)) throw locked;

  const [found] = await db.select().from(adminUsers).where(eq(adminUsers.email, email));
  const user = found?.active ? found : null;
  // 없는 계정도 같은 시간이 걸리게 가짜 해시를 한 번 확인한다
  const ok = user ? await verifyPassword(password, user.passwordHash) : (await burnPasswordCheck(password), false);
  if (!user || !ok) {
    const { allLocked } = await recordLoginFailure(keys);
    if (user) {
      // 직원 관리 화면에 잠금 상태를 보여 주려고 계정에도 적어 둔다 (판정은 위의 횟수 기록으로 한다)
      await db
        .update(adminUsers)
        .set(allLocked ? { failedLogins: 0, lockedUntil: new Date(Date.now() + LOGIN_LOCK_MS) } : { failedLogins: user.failedLogins + 1 })
        .where(eq(adminUsers.id, user.id));
      await audit(user.id, "auth.login_failed", `admin:${user.id}`, { ip });
    }
    throw invalid;
  }
  await clearLoginLocks(email);

  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await db.transaction(async (tx) => {
    await tx
      .update(adminUsers)
      .set({ failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() })
      .where(eq(adminUsers.id, user.id));
    // 만료된 세션 정리
    await tx.delete(adminSessions).where(lt(adminSessions.expiresAt, new Date()));
    await tx.insert(adminSessions).values({ tokenHash: sha256(token), adminId: user.id, expiresAt });
  });
  (await cookies()).set(ADMIN_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    // 관리자 화면은 외부 링크로 들어올 일이 없으므로 다른 사이트에서 시작된 요청에는 쿠키를 아예 보내지 않는다.
    sameSite: "strict",
    path: "/",
    expires: expiresAt,
  });
  // 쇼핑몰 화면의 메타 픽셀이 읽는 표시 (세션 쿠키는 스크립트가 못 읽으므로 따로 둔다)
  (await cookies()).set(ADMIN_MARK_COOKIE, "1", { secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", expires: expiresAt });
  await audit(user.id, "auth.login", `admin:${user.id}`, { ip });
  return { id: user.id, email: user.email, name: user.name, role: user.role, permissions: normalizePermissions(user.permissions) };
}

export async function logout() {
  const jar = await cookies();
  const token = jar.get(ADMIN_COOKIE)?.value;
  if (token) await db.delete(adminSessions).where(eq(adminSessions.tokenHash, sha256(token)));
  jar.delete(ADMIN_COOKIE);
  jar.delete(ADMIN_MARK_COOKIE);
}

/** 지금 요청의 세션 토큰 해시 (비밀번호를 바꿀 때 이 기기 로그인은 남기려고) */
export async function currentSessionHash() {
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  return token ? sha256(token) : null;
}

/** 현재 요청의 관리자. 로그인하지 않았거나 세션이 만료됐으면 null */
export async function getAdmin(): Promise<Admin | null> {
  // 세션 만료 비교에 현재 시각을 쓰므로 요청 시점에 실행되게 한다 (Cache Components 규칙)
  await connection();
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  if (!token) return null;
  const [row] = await db
    .select({ id: adminUsers.id, email: adminUsers.email, name: adminUsers.name, role: adminUsers.role, permissions: adminUsers.permissions })
    .from(adminSessions)
    .innerJoin(adminUsers, eq(adminUsers.id, adminSessions.adminId))
    .where(
      and(eq(adminSessions.tokenHash, sha256(token)), gt(adminSessions.expiresAt, new Date()), eq(adminUsers.active, true)),
    );
  return row ? { ...row, permissions: normalizePermissions(row.permissions) } : null;
}

/**
 * 관리자 화면용: 로그인하지 않았으면 로그인 페이지로, 메뉴 권한이 없으면 대시보드로 보낸다.
 * menu 를 주지 않으면 로그인만 확인한다 (대시보드·내 계정).
 */
export async function requireAdmin(menu?: AdminMenu | "owner", level: PermissionLevel = "read"): Promise<Admin> {
  const admin = await getAdmin();
  if (!admin) redirect("/admin/login");
  if (menu === "owner" ? admin.role !== "owner" : menu && !can(admin, menu, level)) redirect(`/admin?denied=${menu}`);
  return admin;
}

export const noPermission = () => new AppError(403, "NO_PERMISSION", "이 메뉴를 쓸 권한이 없습니다. 대표 관리자에게 요청해 주세요.");

/**
 * 관리자 API 용 인증 + 메뉴 권한.
 * 변경 요청(POST/PATCH/PUT/DELETE)은 Origin 이 우리 사이트인지도 확인해 다른 사이트에서 보낸 요청(CSRF)을 막는다.
 * menu: 이 API 가 속한 메뉴 (여러 개면 하나라도 있으면 된다), null 이면 로그인만, "owner" 면 대표만.
 * level 을 주지 않으면 GET 은 보기, 그 밖의 요청은 관리 권한이 필요하다.
 */
export async function requireAdminApi(req: NextRequest, menu: AdminMenu | AdminMenu[] | "owner" | null, level?: PermissionLevel): Promise<Admin> {
  assertSameOrigin(req);
  const admin = await getAdmin();
  if (!admin) throw new AppError(401, "UNAUTHORIZED", "로그인이 필요합니다.");
  if (menu === "owner") {
    if (admin.role !== "owner") throw new AppError(403, "OWNER_ONLY", "대표 관리자(owner)만 할 수 있습니다.");
  } else if (menu) {
    const need = level ?? (req.method === "GET" || req.method === "HEAD" ? "read" : "write");
    if (!(Array.isArray(menu) ? menu : [menu]).some((m) => can(admin, m, need))) throw noPermission();
  }
  return admin;
}

/** 관리자 작업 기록. 기록 실패가 본 작업을 막지 않도록 에러는 로그만 남긴다. */
export async function audit(adminId: number | null, action: string, target: string, detail?: unknown) {
  try {
    await db.insert(adminLogs).values({ adminId, action, target, detail: detail ?? null });
  } catch (e) {
    console.error("[admin] audit log failed", e);
  }
}
