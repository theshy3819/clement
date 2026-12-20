// 스키마(src/lib/db/schema.ts)와 마이그레이션이 어긋났는지 본다. 사용법: npm run db:drift
// drizzle-kit 에게 마이그레이션을 만들어 보라고 시켜서, 새 파일이 생기면 "스키마를 고치고 마이그레이션을 안 만든 것"이다.
// 생긴 파일은 지우고 종료 코드 1 로 끝낸다 (CI 용). 실제로 만들려면 npm run db:generate -- --name <이름>.
import { execSync } from "node:child_process";
import { cpSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const DIR = path.resolve(__dirname, "../drizzle");
const backup = mkdtempSync(path.join(os.tmpdir(), "mig-drift-"));
cpSync(DIR, backup, { recursive: true });
const before = new Set(readdirSync(DIR));
let created: string[] = [];
try {
  execSync("npx drizzle-kit generate --name drift_check", { cwd: path.resolve(__dirname, ".."), stdio: "pipe" });
  created = readdirSync(DIR).filter((f) => !before.has(f));
} finally {
  // 만들어 본 것은 흔적 없이 되돌린다
  rmSync(DIR, { recursive: true, force: true });
  cpSync(backup, DIR, { recursive: true });
  rmSync(backup, { recursive: true, force: true });
}
if (created.length) {
  console.error("✗ 스키마가 마이그레이션보다 앞서 있습니다. 'npm run db:generate -- --name <이름>' 으로 새 마이그레이션을 만드세요.");
  process.exit(1);
}
console.log("✓ schema and migrations are in sync");
