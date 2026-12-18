// 이미 DB 에 들어 있는 사진을 WebP 여러 크기(src/lib/image.ts 규칙)로 바꾸는 일괄 변환.
//
// 사용법 (먼저 미리보기, 확인 후 --apply):
//   npm run images:optimize                       바꿀 사진 개수만 보여 준다 (DB·저장소 변경 없음)
//   npm run images:optimize -- --apply            변환해서 저장하고 DB 주소를 바꾼다
//   npm run images:optimize -- --apply --external 우리 저장소가 아닌 외부 주소(예: 옮겨 오기 전 쇼핑몰의 사진)도 내려받아 바꾼다.
//                                                 직접 찍었거나 쓸 권리가 있는 사진에만 쓴다
//   --limit=50                                    이번에 처리할 최대 개수 (나눠서 돌릴 때)
//
// - 대상: 변환 전에 올린 사진(이름에 s/a 표시가 없는 업로드 사진). --external 이면 http(s) 외부 주소도.
// - 새 사진은 지금 설정된 저장소(로컬 폴더 또는 Supabase Storage)에 새 이름으로 올린다.
// - 예전 파일은 지우지 않는다. 캐시된 화면이 예전 주소를 잠시 더 써도 깨지지 않게 하기 위함이다.
// - 실패한 사진은 건너뛰고 끝에 목록을 보여 준다. 다시 실행하면 남은 것만 처리한다.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { sql } from "drizzle-orm";
import { isOptimizedImage } from "../src/lib/image";
import { encodeImage } from "../src/lib/server/image-encode";
import { isUploadedImageUrl, newImageId, storeEncoded } from "../src/lib/server/uploads";

/**
 * 사진 주소가 들어 있는 칸.
 *   one   주소 하나 (text)
 *   array 주소 목록 (text[])
 *   json  상세페이지 블록 (jsonb). 블록 속 "src" 값이 사진 주소다
 *   text  서식 글. 사진 줄 ![설명](주소) 의 주소
 */
type Kind = "one" | "array" | "json" | "text";
const COLUMNS: { table: string; column: string; kind: Kind }[] = [
  { table: "products", column: "image_url", kind: "one" },
  { table: "products", column: "images", kind: "array" },
  { table: "products", column: "detail_images", kind: "array" },
  { table: "products", column: "thumb_slides", kind: "array" },
  { table: "products", column: "detail_layout", kind: "json" },
  { table: "reviews", column: "images", kind: "array" },
  { table: "inquiries", column: "images", kind: "array" },
  { table: "banners", column: "image_url", kind: "one" },
  { table: "banners", column: "mobile_image_url", kind: "one" },
  { table: "popups", column: "image_url", kind: "one" },
  { table: "home_sections", column: "banner_image_url", kind: "one" },
  { table: "home_sections", column: "banner_mobile_image_url", kind: "one" },
  { table: "detail_blocks", column: "images", kind: "array" },
  { table: "detail_templates", column: "blocks", kind: "json" },
  { table: "detail_stickers", column: "src", kind: "one" },
  { table: "notices", column: "content", kind: "text" },
];

/** 그 칸에 들어 있는 사진 주소를 한 줄에 하나씩 뽑는 SQL */
function urlsQuery(c: (typeof COLUMNS)[number]) {
  const t = sql.identifier(c.table);
  const col = sql.identifier(c.column);
  if (c.kind === "array") return sql`SELECT DISTINCT u AS url FROM ${t}, unnest(${t}.${col}) AS u`;
  if (c.kind === "json") return sql`SELECT DISTINCT m[1] AS url FROM ${t}, regexp_matches(${t}.${col}::text, '"src"\\s*:\\s*"([^"\\\\]+)"', 'g') AS m`;
  if (c.kind === "text") return sql`SELECT DISTINCT m[1] AS url FROM ${t}, regexp_matches(${t}.${col}, '!\\[[^\\]]*\\]\\(([^()\\s]+)\\)', 'g') AS m`;
  return sql`SELECT DISTINCT ${col} AS url FROM ${t} WHERE ${col} IS NOT NULL`;
}

/** 그 칸의 예전 주소를 새 주소로 바꾸는 SQL */
function replaceQuery(c: (typeof COLUMNS)[number], oldUrl: string, newUrl: string) {
  const t = sql.identifier(c.table);
  const col = sql.identifier(c.column);
  if (c.kind === "array") return sql`UPDATE ${t} SET ${col} = array_replace(${col}, ${oldUrl}, ${newUrl}) WHERE ${oldUrl} = ANY(${col})`;
  if (c.kind === "json") {
    // 따옴표까지 붙여 통째로 같은 값만 바꾼다 (다른 주소의 일부가 바뀌지 않게)
    const from = JSON.stringify(oldUrl);
    return sql`UPDATE ${t} SET ${col} = replace(${col}::text, ${from}, ${JSON.stringify(newUrl)})::jsonb WHERE strpos(${col}::text, ${from}) > 0`;
  }
  if (c.kind === "text") {
    const from = `](${oldUrl})`;
    return sql`UPDATE ${t} SET ${col} = replace(${col}, ${from}, ${`](${newUrl})`}) WHERE strpos(${col}, ${from}) > 0`;
  }
  return sql`UPDATE ${t} SET ${col} = ${newUrl} WHERE ${col} = ${oldUrl}`;
}

const MAX_DOWNLOAD = 30 * 1024 * 1024;
const CONCURRENCY = 3;

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const external = args.includes("--external");
const limit = Number(args.find((a) => a.startsWith("--limit="))?.split("=")[1] ?? Infinity);

const isExternal = (u: string) => /^https?:\/\//i.test(u) && !isUploadedImageUrl(u);

async function load(url: string): Promise<Buffer> {
  if (url.startsWith("/uploads/")) {
    return readFile(path.join(path.resolve(process.env.UPLOAD_DIR ?? ".data/uploads"), url.slice("/uploads/".length)));
  }
  const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const len = Number(res.headers.get("content-length") ?? 0);
  if (len > MAX_DOWNLOAD) throw new Error(`너무 큼 (${len} bytes)`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_DOWNLOAD) throw new Error(`너무 큼 (${buf.length} bytes)`);
  return buf;
}

async function main() {
  const { db } = await import("../src/lib/db");

  // 1) 바꿀 주소 모으기
  const targets = new Set<string>();
  for (const c of COLUMNS) {
    const { rows } = await db.execute<{ url: string }>(urlsQuery(c));
    for (const { url } of rows) {
      if (!url || isOptimizedImage(url)) continue;
      if (isUploadedImageUrl(url) || (external && isExternal(url))) targets.add(url);
    }
  }
  const todo = [...targets].slice(0, limit);
  const skippedExternal = external ? 0 : await countExternal(db);
  console.log(`변환할 사진 ${targets.size}개${todo.length < targets.size ? ` (이번에 ${todo.length}개)` : ""}`);
  if (skippedExternal) console.log(`· 외부 주소 사진 ${skippedExternal}개는 건너뜀 (--external 로 포함)`);
  if (!apply) {
    for (const u of todo.slice(0, 10)) console.log(`  ${u}`);
    console.log("미리보기만 했습니다. 실제로 바꾸려면 --apply 를 붙여 실행하세요.");
    return;
  }

  // 2) 변환·저장 (동시에 몇 개씩)
  const map = new Map<string, string>();
  const failed: { url: string; error: string }[] = [];
  let before = 0;
  let after = 0;
  let next = 0;
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (next < todo.length) {
        const url = todo[next++];
        try {
          const input = await load(url);
          const img = await encodeImage(input);
          const newUrl = await storeEncoded(newImageId(), img);
          map.set(url, newUrl);
          before += input.length;
          after += img.files[1]?.body.length ?? 0; // 목록에서 실제로 받는 크기(가로 400)
          console.log(`✓ ${map.size + failed.length}/${todo.length} ${url} → ${newUrl} (${img.flag === "a" ? "움직이는 사진" : img.ext})`);
        } catch (e) {
          failed.push({ url, error: e instanceof Error ? e.message : String(e) });
          console.warn(`✗ ${url}: ${failed.at(-1)!.error}`);
        }
      }
    }),
  );

  // 3) DB 주소 바꾸기 (한 트랜잭션)
  await db.transaction(async (tx) => {
    for (const [oldUrl, newUrl] of map) {
      for (const c of COLUMNS) await tx.execute(replaceQuery(c, oldUrl, newUrl));
    }
  });

  const kb = (n: number) => `${(n / 1024).toFixed(0)}KB`;
  console.log(`\n완료: ${map.size}개 변환, ${failed.length}개 실패`);
  if (map.size) console.log(`원본 합계 ${kb(before)} → 목록 썸네일(가로 400) 합계 ${kb(after)}`);
  for (const f of failed) console.log(`  실패 ${f.url}: ${f.error}`);
  console.log("화면 캐시 때문에 바로 안 바뀌어 보이면 관리자에서 상품을 한 번 저장하거나 잠시 기다리세요. 예전 파일은 지우지 않았습니다.");
}

async function countExternal(db: (typeof import("../src/lib/db"))["db"]) {
  let n = 0;
  for (const c of COLUMNS) {
    const { rows } = await db.execute<{ url: string }>(urlsQuery(c));
    n += rows.filter((r) => r.url && isExternal(r.url)).length;
  }
  return n;
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
