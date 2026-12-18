import { and, asc, desc, eq, ne } from "drizzle-orm";
import { z } from "zod";
import { MENU_KEYS, normalizePermissions, type Permissions } from "@/lib/admin-permissions";
import { db, schema } from "@/lib/db";
import { AppError, conflict, notFound } from "../errors";
import { hashPassword, PASSWORD_MIN_LENGTH, verifyPassword } from "../password";
import { limitFailures } from "../rate-limit";
import type { Admin } from "./auth";
import { clearLoginLocks } from "./login-lock";

const { adminUsers, adminSessions } = schema;

const password = z.string().min(PASSWORD_MIN_LENGTH, `비밀번호는 ${PASSWORD_MIN_LENGTH}자 이상이어야 합니다.`).max(200);
const permissions = z
  .record(z.string(), z.enum(["read", "write"]).nullable())
  .refine((p) => Object.keys(p).every((k) => (MENU_KEYS as string[]).includes(k)), "알 수 없는 메뉴가 있습니다.")
  .transform((p) => normalizePermissions(p));

export const staffCreateInput = z.object({
  email: z.string().trim().toLowerCase().email("이메일 형식이 올바르지 않습니다.").max(200),
  name: z.string().trim().min(1, "이름을 입력해 주세요.").max(40),
  password,
  permissions: permissions.default({}),
});

export const staffUpdateInput = z
  .object({
    name: z.string().trim().min(1).max(40).optional(),
    permissions: permissions.optional(),
    active: z.boolean().optional(),
    password: password.optional(),
    unlock: z.literal(true).optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), "바꿀 내용이 없습니다.");

export const accountInput = z
  .object({
    name: z.string().trim().min(1).max(40).optional(),
    currentPassword: z.string().max(200).optional(),
    newPassword: password.optional(),
  })
  .refine((v) => !v.newPassword || v.currentPassword, { message: "지금 비밀번호를 입력해 주세요.", path: ["currentPassword"] });

export async function listAdmins() {
  const rows = await db
    .select({
      id: adminUsers.id,
      email: adminUsers.email,
      name: adminUsers.name,
      role: adminUsers.role,
      permissions: adminUsers.permissions,
      active: adminUsers.active,
      lockedUntil: adminUsers.lockedUntil,
      lastLoginAt: adminUsers.lastLoginAt,
      createdAt: adminUsers.createdAt,
    })
    .from(adminUsers)
    .orderBy(asc(adminUsers.role), desc(adminUsers.active), asc(adminUsers.createdAt));
  return rows.map((r) => ({ ...r, permissions: normalizePermissions(r.permissions) }));
}

export async function createStaff(input: z.infer<typeof staffCreateInput>) {
  const [dup] = await db.select({ id: adminUsers.id }).from(adminUsers).where(eq(adminUsers.email, input.email));
  if (dup) throw conflict("EMAIL_TAKEN", "이미 등록된 이메일입니다.");
  const [row] = await db
    .insert(adminUsers)
    .values({ email: input.email, name: input.name, role: "staff", passwordHash: await hashPassword(input.password), permissions: input.permissions })
    .returning({ id: adminUsers.id });
  return row.id;
}

/** 직원 계정만 바꿀 수 있다 (대표 계정은 '내 계정'과 비밀번호 찾기로) */
export async function updateStaff(id: number, input: z.infer<typeof staffUpdateInput>) {
  const [target] = await db.select({ role: adminUsers.role, email: adminUsers.email }).from(adminUsers).where(eq(adminUsers.id, id));
  if (!target) throw notFound("직원");
  if (target.role !== "staff") throw new AppError(403, "OWNER_ACCOUNT", "대표 계정은 여기서 바꿀 수 없습니다. '내 계정'에서 이름·비밀번호를 바꿔 주세요.");
  const set: Partial<typeof adminUsers.$inferInsert> = {};
  if (input.name !== undefined) set.name = input.name;
  if (input.permissions !== undefined) set.permissions = input.permissions as Permissions;
  if (input.active !== undefined) set.active = input.active;
  if (input.password !== undefined) Object.assign(set, { passwordHash: await hashPassword(input.password), failedLogins: 0, lockedUntil: null });
  if (input.unlock) Object.assign(set, { failedLogins: 0, lockedUntil: null });
  await db.transaction(async (tx) => {
    await tx.update(adminUsers).set(set).where(eq(adminUsers.id, id));
    // 사용 중지·비밀번호 재설정이면 로그인해 있던 기기에서도 바로 끊는다
    if (input.active === false || input.password !== undefined) await tx.delete(adminSessions).where(eq(adminSessions.adminId, id));
  });
  // 잠금 풀기·비밀번호 재설정이면 로그인 실패 기록도 지운다 (실제 잠금 판정은 그 기록으로 한다)
  if (input.unlock || input.password !== undefined) await clearLoginLocks(target.email);
}

/** 내 이름·비밀번호 바꾸기. 비밀번호를 바꾸면 지금 쓰는 세션 말고 다른 기기의 로그인은 끊는다 */
export async function updateMyAccount(admin: Admin, currentTokenHash: string | null, input: z.infer<typeof accountInput>) {
  const set: Partial<typeof adminUsers.$inferInsert> = {};
  if (input.name !== undefined) set.name = input.name;
  if (input.newPassword) {
    // 로그인된 화면에서 하는 확인이라 로그인 잠금이 걸리지 않으므로 따로 센다: 15분에 5번 틀리면 잠깐 막는다
    await limitFailures(
      `pw-check:admin:${admin.id}`,
      5,
      15 * 60_000,
      "비밀번호를 여러 번 틀렸습니다. 15분 뒤에 다시 시도해 주세요.",
      (e) => e instanceof AppError && e.code === "WRONG_PASSWORD",
      async () => {
        const [me] = await db.select({ hash: adminUsers.passwordHash }).from(adminUsers).where(eq(adminUsers.id, admin.id));
        if (!me || !(await verifyPassword(input.currentPassword ?? "", me.hash))) {
          throw new AppError(400, "WRONG_PASSWORD", "지금 비밀번호가 맞지 않습니다.");
        }
      },
    );
    if (input.newPassword === input.currentPassword) throw new AppError(400, "SAME_PASSWORD", "새 비밀번호가 지금 비밀번호와 같습니다.");
    set.passwordHash = await hashPassword(input.newPassword);
  }
  if (!Object.keys(set).length) return;
  await db.transaction(async (tx) => {
    await tx.update(adminUsers).set(set).where(eq(adminUsers.id, admin.id));
    if (set.passwordHash) {
      await tx
        .delete(adminSessions)
        .where(currentTokenHash ? and(eq(adminSessions.adminId, admin.id), ne(adminSessions.tokenHash, currentTokenHash)) : eq(adminSessions.adminId, admin.id));
    }
  });
}
