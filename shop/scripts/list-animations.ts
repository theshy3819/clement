// 이미 올린 움직이는 대표 사진에 목록용 작은 움직이는 사진(<id>a-m640.webp, src/lib/image.ts)을 만들어 준다.
// 새로 올리는 사진은 업로드 때 같이 만들어지므로(image-encode.ts), 이 기능 전에 올린 사진에만 필요하다.
//
//   npm run images:list-animations              만들 개수만 보여 준다 (저장소 변경 없음)
//   npm run images:list-animations -- --apply   만들어서 저장한다
//   --limit=50                                  이번에 처리할 최대 개수
//   --local-only                                로컬 폴더(/uploads/)에 있는 사진만 (Supabase Storage 는 건드리지 않는다)
//
// - 대상: 상품 대표 사진(products.image_url) 중 움직이는 사진. 목록 카드가 쓰는 건 대표 사진뿐이다.
// - 큰 움직이는 사진(<id>a.webp, 원본 그대로 둔 경우 <id>a.gif)을 줄여서 만든다. 큰 사진이 있는 곳(로컬 폴더 또는 Supabase Storage)에 같이 저장한다.
// - DB 는 바꾸지 않는다. 이미 있는 파일은 건너뛰므로 여러 번 실행해도 된다.
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { sql } from "drizzle-orm";
import { LIST_ANIMATION_SUFFIX, listAnimationSrc } from "../src/lib/image";
import { encodeListAnimation } from "../src/lib/server/image-encode";
import { isUploadedImageUrl, storeEncoded } from "../src/lib/server/uploads";

const CONCURRENCY = 3;
const args = process.argv.slice(2);
const apply = args.includes("--apply");
const localOnly = args.includes("--local-only");
const limit = Number(args.find((a) => a.startsWith("--limit="))?.split("=")[1] ?? Infinity);

const localDir = () => path.resolve(process.env.UPLOAD_DIR ?? ".data/uploads");
const localPath = (url: string) => path.join(localDir(), url.slice("/uploads/".length));
const isLocal = (url: string) => url.startsWith("/uploads/");

async function exists(target: string) {
  if (isLocal(target)) return existsSync(localPath(target));
  const res = await fetch(target, { method: "HEAD", signal: AbortSignal.timeout(30_000) });
  return res.ok;
}

async function load(url: string): Promise<Buffer> {
  if (isLocal(url)) return readFile(localPath(url));
  const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

async function save(url: string, body: Buffer) {
  if (isLocal(url)) return void (await writeFile(localPath(listAnimationSrc(url)!), body, { flag: "wx" }));
  // 우리 Storage 버킷: 업로드와 같은 방식으로 올린다 (같은 이름이 있으면 덮어쓰지 않는다)
  const id = /([a-z0-9]+-[a-f0-9]{16})a\.(?:webp|gif)$/.exec(url)![1];
  await storeEncoded(id, { flag: "a", ext: "webp", files: [{ suffix: LIST_ANIMATION_SUFFIX, ext: "webp", body, type: "image/webp" }] });
}

/** 동시에 몇 개씩 처리 */
async function pool<T>(items: T[], work: (item: T) => Promise<void>) {
  let next = 0;
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (next < items.length) await work(items[next++]);
    }),
  );
}

async function main() {
  const { db } = await import("../src/lib/db");
  const { rows } = await db.execute<{ url: string }>(sql`SELECT DISTINCT image_url AS url FROM products WHERE image_url IS NOT NULL`);
  const animated = rows.map((r) => r.url).filter((u) => listAnimationSrc(u) && (isLocal(u) || (!localOnly && isUploadedImageUrl(u))));

  const missing: string[] = [];
  await pool(animated, async (url) => {
    if (!(await exists(listAnimationSrc(url)!))) missing.push(url);
  });
  const todo = missing.slice(0, limit);
  const local = todo.filter(isLocal).length;
  console.log(`움직이는 대표 사진 ${animated.length}개 중 만들 것 ${missing.length}개${todo.length < missing.length ? ` (이번에 ${todo.length}개)` : ""}`);
  console.log(`· 로컬 폴더 ${local}개, Supabase Storage ${todo.length - local}개`);
  if (!apply) {
    for (const u of todo.slice(0, 10)) console.log(`  ${u}`);
    console.log("미리보기만 했습니다. 실제로 만들려면 --apply 를 붙여 실행하세요.");
    return;
  }

  const failed: { url: string; error: string }[] = [];
  let done = 0;
  let before = 0;
  let after = 0;
  await pool(todo, async (url) => {
    try {
      const input = await load(url);
      const body = await encodeListAnimation(input);
      await save(url, body);
      before += input.length;
      after += body.length;
      done++;
      if (done % 50 === 0 || done + failed.length === todo.length) console.log(`  ${done + failed.length}/${todo.length}`);
    } catch (e) {
      failed.push({ url, error: e instanceof Error ? e.message : String(e) });
    }
  });

  const kb = (n: number) => `${(n / 1024).toFixed(0)}KB`;
  console.log(`\n완료: ${done}개 만듦, ${failed.length}개 실패`);
  if (done) console.log(`큰 움직이는 사진 평균 ${kb(before / done)} → 목록용 평균 ${kb(after / done)}`);
  for (const f of failed.slice(0, 20)) console.log(`  실패 ${f.url}: ${f.error}`);
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
