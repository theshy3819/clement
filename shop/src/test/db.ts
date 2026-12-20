// 테스트용 DB 준비: 메모리 PGlite 에 마이그레이션을 올린다 (src/test/setup.ts 가 PGLITE_DIR 을 memory:// 로 둔다).
import path from "node:path";
import { migrate } from "drizzle-orm/pglite/migrator";
import { db } from "@/lib/db";

let ready: Promise<void> | null = null;

/** 빈 스키마를 한 번만 만든다 (같은 파일 안에서 여러 번 불러도 한 번) */
export function migrateTestDb() {
  if (process.env.DATABASE_URL || process.env.PGLITE_DIR !== "memory://") throw new Error("테스트는 메모리 DB 에서만 돌린다.");
  ready ??= migrate(db as never, { migrationsFolder: path.resolve(__dirname, "../../drizzle") });
  return ready;
}
