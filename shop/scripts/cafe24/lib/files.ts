// Cafe24 이전 작업 폴더 (.data/cafe24 — .gitignore 에 들어 있어 커밋되지 않는다).
//   token.json   API 토큰
//   raw/*.json   내려받은 원본
//   images.json  옮긴 사진 (Cafe24 주소 → 새 쇼핑몰 주소). 다시 실행할 때 같은 사진을 또 올리지 않는다
//   report-*.json 적재 결과 (건너뛴 항목과 이유)
// 회원 개인정보가 들어 있으므로 이전이 끝나면 폴더째 지울 것.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";

export const workDir = () => path.resolve(process.env.CAFE24_DIR ?? ".data/cafe24");
export const rawDir = () => path.join(workDir(), "raw");

export function readJson<T>(file: string): T | null {
  if (!existsSync(file)) return null;
  return JSON.parse(readFileSync(file, "utf8")) as T;
}

/** 쓰는 도중 끊겨도 파일이 깨지지 않게 임시 파일에 쓴 뒤 바꿔치기한다 */
export function writeJson(file: string, data: unknown) {
  mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 1));
  renameSync(tmp, file);
}

export const readRaw = <T>(name: string) => readJson<T>(path.join(rawDir(), `${name}.json`));
export const writeRaw = (name: string, data: unknown) => writeJson(path.join(rawDir(), `${name}.json`), data);

/** --apply, --only=products,reviews, --limit=10 같은 실행 옵션 */
export function parseArgs(argv = process.argv.slice(2)) {
  const flags = new Set<string>();
  const values = new Map<string, string>();
  for (const a of argv) {
    if (!a.startsWith("--")) continue;
    const eq = a.indexOf("=");
    if (eq < 0) flags.add(a.slice(2));
    else values.set(a.slice(2, eq), a.slice(eq + 1));
  }
  return {
    has: (name: string) => flags.has(name),
    get: (name: string) => values.get(name),
    list: (name: string) => values.get(name)?.split(",").map((v) => v.trim()).filter(Boolean),
  };
}
