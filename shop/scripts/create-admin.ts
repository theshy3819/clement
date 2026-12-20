// 사용법: ADMIN_EMAIL=... ADMIN_PASSWORD=... [ADMIN_NAME=...] [ADMIN_ROLE=owner|staff] npm run admin:create
// .env.local 에 적어 두어도 된다. 같은 이메일이 있으면 비밀번호·이름·권한을 갱신하고 잠금을 푼다.
// 직원(staff)은 메뉴 권한 없이 만들어진다. 대표가 관리자 화면의 직원 관리에서 권한을 준다.
export {};
async function main() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  const name = process.env.ADMIN_NAME?.trim() || "관리자";
  const role = process.env.ADMIN_ROLE === "staff" ? "staff" : "owner";

  const { PASSWORD_MIN_LENGTH, hashPassword } = await import("../src/lib/server/password");
  if (!email || !/^[^@\s]+@[^@\s]+$/.test(email)) throw new Error("ADMIN_EMAIL 을 설정하세요.");
  if (!password || password.length < PASSWORD_MIN_LENGTH) {
    throw new Error(`ADMIN_PASSWORD 는 ${PASSWORD_MIN_LENGTH}자 이상이어야 합니다.`);
  }

  const { db, schema } = await import("../src/lib/db");
  const passwordHash = await hashPassword(password);
  await db
    .insert(schema.adminUsers)
    .values({ email, name, role, passwordHash })
    .onConflictDoUpdate({
      target: schema.adminUsers.email,
      set: { name, role, passwordHash, active: true, failedLogins: 0, lockedUntil: null },
    });
  console.log(`✓ admin account ready: ${email} (${role})`);
  process.exit(0);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
