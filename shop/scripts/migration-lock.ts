// 마이그레이션 잠금: 이미 나간 마이그레이션 파일을 고치지 못하게 지문(sha256)을 drizzle/lock.json 에 적어 둔다.
// 사용법: npm run db:lock            새 마이그레이션의 지문을 추가한다 (이미 적힌 것은 건드리지 않는다)
//         npm run db:lock -- --check 파일과 지문이 맞는지만 본다 (CI·테스트용, 틀리면 종료 코드 1)
// 운영 중인 상점의 DB 는 번호 순서대로 한 번씩만 적용하므로, 적용된 파일을 고치면 상점마다 스키마가 달라진다.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";

const DIR = path.resolve(__dirname, "../drizzle");
const LOCK = path.join(DIR, "lock.json");

type Journal = { entries: { idx: number; tag: string }[] };

/** 줄바꿈 차이(CRLF/LF)로 지문이 달라지지 않게 LF 로 맞춘 뒤 계산한다 */
export function fingerprint(sql: string) {
  return createHash("sha256").update(sql.replace(/\r\n/g, "\n")).digest("hex");
}

export function readState(dir = DIR) {
  const journal = JSON.parse(readFileSync(path.join(dir, "meta/_journal.json"), "utf8")) as Journal;
  const lockPath = path.join(dir, "lock.json");
  const lock = (existsSync(lockPath) ? JSON.parse(readFileSync(lockPath, "utf8")) : {}) as Record<string, string>;
  const tags = journal.entries.slice().sort((a, b) => a.idx - b.idx).map((e) => e.tag);
  const actual = Object.fromEntries(tags.map((t) => [t, fingerprint(readFileSync(path.join(dir, `${t}.sql`), "utf8"))]));
  return { tags, lock, actual };
}

/** 잠금과 어긋난 점을 사람이 읽을 문장으로 돌려준다 (없으면 빈 배열) */
export function lockProblems(dir = DIR) {
  const { tags, lock, actual } = readState(dir);
  const out: string[] = [];
  for (const t of tags) {
    if (!lock[t]) out.push(`${t}: 잠금에 없습니다. 'npm run db:lock' 으로 추가하세요.`);
    else if (lock[t] !== actual[t]) out.push(`${t}: 이미 잠근 마이그레이션이 바뀌었습니다. 되돌리고, 바꿀 내용은 새 번호로 만드세요 (npm run db:generate).`);
  }
  for (const t of Object.keys(lock)) if (!tags.includes(t)) out.push(`${t}: 잠금에는 있는데 마이그레이션 목록에 없습니다. 지운 마이그레이션을 되살리세요.`);
  tags.forEach((t, i) => {
    if (!t.startsWith(String(i).padStart(4, "0") + "_")) out.push(`${t}: 번호가 순서(${i})와 맞지 않습니다.`);
  });
  return out;
}

function main() {
  if (process.argv.includes("--check")) {
    const problems = lockProblems();
    if (problems.length) {
      console.error("✗ 마이그레이션 잠금이 맞지 않습니다\n" + problems.map((p) => "  - " + p).join("\n"));
      process.exit(1);
    }
    console.log("✓ migrations match the lock");
    return;
  }
  const { tags, lock, actual } = readState();
  const added = tags.filter((t) => !lock[t]);
  const next = { ...lock, ...Object.fromEntries(added.map((t) => [t, actual[t]])) };
  writeFileSync(LOCK, JSON.stringify(next, null, 2) + "\n");
  console.log(added.length ? `✓ locked ${added.join(", ")}` : "✓ nothing new to lock");
  const problems = lockProblems();
  if (problems.length) {
    console.error(problems.map((p) => "  - " + p).join("\n"));
    process.exit(1);
  }
}

if (require.main === module) main();
