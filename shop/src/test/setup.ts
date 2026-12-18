// 모든 테스트 파일이 먼저 읽는다.
// - DB: 파일(작업자)마다 메모리 안의 PGlite. 실제 Postgres 주소가 환경에 있어도 쓰지 않는다 (테스트가 운영 DB 를 건드리지 않게).
// - next/cache: 요청 밖에서는 cacheTag·cacheLife 가 오류를 내므로 빈 함수로 바꾼다.
import { vi } from "vitest";

delete process.env.DATABASE_URL;
process.env.PGLITE_DIR = "memory://";

vi.mock("next/cache", () => ({
  cacheTag: () => {},
  cacheLife: () => {},
  revalidateTag: () => {},
  revalidatePath: () => {},
  updateTag: () => {},
  unstable_cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
}));
