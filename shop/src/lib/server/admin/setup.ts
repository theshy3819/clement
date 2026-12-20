// 첫 실행 설치: 관리자 계정이 하나도 없을 때만 대표 계정을 만들 수 있다 (/admin/setup).
// 새로 배포한 사이트에 먼저 들어온 사람이 대표가 되지 않도록 SETUP_TOKEN 으로 보호한다.
// - 운영(NODE_ENV=production): SETUP_TOKEN 환경변수가 있어야 하고, 화면에 같은 값을 넣어야 한다.
// - 개발: SETUP_TOKEN 이 없으면 값 없이 진행한다.
import { timingSafeEqual } from "node:crypto";
import { count, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { AppError, conflict } from "../errors";
import { hashPassword, PASSWORD_MIN_LENGTH } from "../password";

const { adminUsers } = schema;

export async function hasAnyAdmin() {
  const [{ n }] = await db.select({ n: count() }).from(adminUsers);
  return n > 0;
}

export type SetupTokenMode = "required" | "missing" | "open";

/** required: 값을 넣어야 한다 · missing: 운영인데 서버에 값이 없어 설치를 시작할 수 없다 · open: 개발 환경, 값 없이 진행 */
export function setupTokenMode(env: Record<string, string | undefined> = process.env): SetupTokenMode {
  if (env.SETUP_TOKEN?.trim()) return "required";
  return env.NODE_ENV === "production" ? "missing" : "open";
}

export const firstOwnerInput = z.object({
  email: z.email("이메일 형식을 확인해 주세요.").max(200).transform((v) => v.trim().toLowerCase()),
  name: z.string().trim().min(1, "이름을 입력해 주세요.").max(40),
  password: z.string().min(PASSWORD_MIN_LENGTH, `비밀번호는 ${PASSWORD_MIN_LENGTH}자 이상이어야 합니다.`).max(200),
  token: z.string().max(200).optional(),
});

/** 설치 값이 맞는지. 길이가 달라도 걸리는 시간이 같게 비교한다 */
export function setupTokenOk(given: string | undefined, env: Record<string, string | undefined> = process.env) {
  const mode = setupTokenMode(env);
  if (mode === "open") return true;
  if (mode === "missing") return false;
  const want = Buffer.from(env.SETUP_TOKEN!.trim());
  const got = Buffer.from((given ?? "").trim());
  const padded = Buffer.alloc(want.length);
  got.copy(padded);
  return timingSafeEqual(padded, want) && got.length === want.length;
}

export const WRONG_SETUP_TOKEN = "WRONG_SETUP_TOKEN";

/** 첫 대표 계정을 만든다. 관리자가 이미 있으면 409 (동시에 두 번 눌러도 하나만 만들어진다) */
export async function createFirstOwner(input: z.infer<typeof firstOwnerInput>) {
  const mode = setupTokenMode();
  if (mode === "missing") {
    throw new AppError(503, "SETUP_TOKEN_MISSING", "서버에 SETUP_TOKEN 환경변수가 없어 설치를 시작할 수 없습니다. 호스팅 설정에 값을 넣고 다시 배포해 주세요.");
  }
  if (!setupTokenOk(input.token)) throw new AppError(403, WRONG_SETUP_TOKEN, "설치 확인 값이 맞지 않습니다. 서버의 SETUP_TOKEN 값을 확인해 주세요.");
  const passwordHash = await hashPassword(input.password);
  return db.transaction(async (tx) => {
    // 같은 순간에 들어온 두 요청이 둘 다 '관리자 없음'을 보지 않게 줄을 세운다
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('admin-setup'))`);
    const [{ n }] = await tx.select({ n: count() }).from(adminUsers);
    if (n > 0) throw conflict("SETUP_DONE", "이미 관리자 계정이 있습니다. 로그인 화면에서 로그인해 주세요.");
    const [row] = await tx
      .insert(adminUsers)
      .values({ email: input.email, name: input.name, role: "owner", passwordHash })
      .returning({ id: adminUsers.id });
    return row.id;
  });
}
