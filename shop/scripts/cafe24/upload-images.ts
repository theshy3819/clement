// 로컬 폴더(.data/uploads)에 변환해 둔 Cafe24 사진을 Supabase Storage 로 올린다 (다시 내려받거나 변환하지 않는다).
// 로컬 DB 로 리허설한 뒤 운영 DB 에 넣기 전에 쓴다. 올린 뒤에는 cafe24:load 에 --storage-urls 를 붙여 실행한다.
//
//   npx tsx --env-file-if-exists=.env.local scripts/cafe24/upload-images.ts                  몇 장·몇 GB 를 올릴지만 보여 준다
//   npx tsx --env-file-if-exists=.env.local scripts/cafe24/upload-images.ts -- --apply       실제로 올린다 (끊겨도 다시 실행하면 이어서)
//   옵션: --limit=100 (앞의 N장만), --static-only (움직이는 사진 제외)
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { parseArgs, readJson, workDir, writeJson } from "./lib/files";

const args = parseArgs();
const apply = args.has("apply");
const limit = Number(args.get("limit") ?? Infinity);
const staticOnly = args.has("static-only");
const CONCURRENCY = 6;
const RETRIES = 4;
const TYPES: Record<string, string> = { webp: "image/webp", jpg: "image/jpeg", png: "image/png", gif: "image/gif" };

const stateFile = () => path.join(workDir(), "uploaded.json");
const localDir = () => path.resolve(process.env.UPLOAD_DIR ?? ".data/uploads");

async function put(base: string, key: string, bucket: string, name: string) {
  const body = readFileSync(path.join(localDir(), name));
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(`${base}/storage/v1/object/${encodeURIComponent(bucket)}/${name}`, {
        method: "POST",
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
          "Content-Type": TYPES[name.split(".").pop()!] ?? "application/octet-stream",
          "Cache-Control": "max-age=31536000",
          "x-upsert": "false",
        },
        body: new Uint8Array(body),
        signal: AbortSignal.timeout(120_000),
      });
      if (res.ok) return;
      const detail = await res.text().catch(() => "");
      // 이미 올라가 있으면 끝난 것으로 본다
      if (res.status === 409 || /Duplicate|already exists/i.test(detail)) return;
      throw Object.assign(new Error(`HTTP ${res.status} ${detail.slice(0, 120)}`), { final: res.status < 500 && res.status !== 429 });
    } catch (e) {
      if ((e as { final?: boolean }).final || attempt >= RETRIES) throw e;
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
}

async function main() {
  const manifest = readJson<Record<string, string>>(path.join(workDir(), "images.json"));
  if (!manifest) throw new Error(".data/cafe24/images.json 이 없습니다. 먼저 cafe24:load --apply 로 사진을 옮기세요.");
  const done = new Set(readJson<string[]>(stateFile()) ?? []);

  // 사진 한 장 = 큰 사진 + 작은 크기들(-w400, -w800, 움직이는 사진은 -m640 도). DB 에는 큰 사진 이름만 들어간다
  const mains = [...new Set(Object.values(manifest))].filter((u) => u.startsWith("/uploads/")).map((u) => u.slice("/uploads/".length));
  const names: string[] = [];
  let skippedAnimated = 0;
  for (const main of mains.slice(0, limit)) {
    const [stem, ext] = [main.slice(0, main.lastIndexOf(".")), main.slice(main.lastIndexOf(".") + 1)];
    if (staticOnly && stem.endsWith("a")) {
      skippedAnimated++;
      continue;
    }
    for (const suffix of ["", "-w400", "-w800", "-m640"]) {
      const name = `${stem}${suffix}.${ext}`;
      if (existsSync(path.join(localDir(), name))) names.push(name);
    }
  }
  const todo = names.filter((n) => !done.has(n));
  const bytes = todo.reduce((sum, n) => sum + statSync(path.join(localDir(), n)).size, 0);
  console.log(`사진 ${mains.length.toLocaleString()}장 (파일 ${names.length.toLocaleString()}개) 중 올릴 파일 ${todo.length.toLocaleString()}개, ${(bytes / 1e9).toFixed(2)} GB`);
  if (skippedAnimated) console.log(`움직이는 사진 ${skippedAnimated.toLocaleString()}장은 제외했습니다 (--static-only).`);
  if (!apply) {
    console.log("확인만 했습니다. 실제로 올리려면 --apply 를 붙이세요.");
    return;
  }

  const base = process.env.SUPABASE_URL?.replace(/\/+$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const bucket = process.env.STORAGE_BUCKET || "products";
  if (!base || !key) throw new Error("SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY 가 필요합니다 (.env.local).");

  const failed: { name: string; message: string }[] = [];
  let next = 0;
  let finished = 0;
  const save = () => writeJson(stateFile(), [...done]);
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (next < todo.length) {
        const name = todo[next++];
        try {
          await put(base, key, bucket, name);
          done.add(name);
        } catch (e) {
          failed.push({ name, message: e instanceof Error ? e.message : String(e) });
        }
        if (++finished % 500 === 0 || finished === todo.length) {
          save();
          console.log(`  ${finished.toLocaleString()}/${todo.length.toLocaleString()}`);
        }
      }
    }),
  );
  save();
  console.log(`✓ 올림 ${(todo.length - failed.length).toLocaleString()}개, 실패 ${failed.length.toLocaleString()}개`);
  for (const f of failed.slice(0, 10)) console.log(`  ! ${f.name}: ${f.message}`);
  if (failed.length) console.log("다시 실행하면 실패한 파일만 이어서 올립니다.");
  else console.log("다음: npx tsx --env-file-if-exists=.env.local scripts/cafe24/load.ts -- --apply --storage-urls …  (DATABASE_URL 을 넣을 DB 로 바꾼 뒤)");
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  },
);
