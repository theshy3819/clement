// 상점 백업: DB 전체와 올린 이미지를 한 폴더에 담는다.
// 사용법: npm run db:backup                       backups/<날짜-시각>/ 에 만든다
//         npm run db:backup -- --out D:/백업      다른 폴더 아래에 만든다
//         npm run db:backup -- --keep 14          만든 뒤 같은 폴더의 오래된 백업을 14개만 남기고 지운다
//         npm run db:backup -- --no-uploads       이미지는 빼고 DB 만
// 담기는 것: db.dump(pg_dump 사용자 지정 형식, public·drizzle 스키마), uploads/(이미지), manifest.json(건수·지문).
// 담기지 않는 것: APP_SECRET 등 환경변수. 이 값이 없으면 DB 에 저장한 결제 비밀 키를 풀 수 없으니 따로 보관한다.
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { type Manifest, runPgTool, serverMajor, sha256File, tableCounts, targetFromUrl, withClient } from "./backup-lib";

const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const flag = (name: string) => process.argv.includes(name);

function stamp(d: Date) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function dirSize(dir: string): { files: number; bytes: number } {
  let files = 0;
  let bytes = 0;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      const s = dirSize(p);
      files += s.files;
      bytes += s.bytes;
    } else {
      files++;
      bytes += statSync(p).size;
    }
  }
  return { files, bytes };
}

/** 저장소 버킷의 파일을 모두 내려받는다 (폴더를 따라 내려가며 1000개씩) */
async function downloadBucket(base: string, key: string, bucket: string, dest: string) {
  const headers = { Authorization: `Bearer ${key}`, apikey: key, "Content-Type": "application/json" };
  let files = 0;
  let bytes = 0;
  const walk = async (prefix: string) => {
    for (let offset = 0; ; offset += 1000) {
      const res = await fetch(`${base}/storage/v1/object/list/${bucket}`, { method: "POST", headers, body: JSON.stringify({ prefix, limit: 1000, offset, sortBy: { column: "name", order: "asc" } }) });
      if (!res.ok) throw new Error(`저장소 목록을 읽지 못했습니다 (${res.status}).`);
      const rows = (await res.json()) as { name: string; id: string | null }[];
      for (const r of rows) {
        const rel = prefix ? `${prefix}/${r.name}` : r.name;
        if (r.id === null) {
          await walk(rel); // id 가 없으면 폴더다
          continue;
        }
        const f = await fetch(`${base}/storage/v1/object/${bucket}/${rel.split("/").map(encodeURIComponent).join("/")}`, { headers });
        if (!f.ok) throw new Error(`${rel} 을(를) 내려받지 못했습니다 (${f.status}).`);
        const buf = Buffer.from(await f.arrayBuffer());
        const out = path.join(dest, rel);
        mkdirSync(path.dirname(out), { recursive: true });
        writeFileSync(out, buf);
        files++;
        bytes += buf.length;
      }
      if (rows.length < 1000) break;
    }
  };
  await walk("");
  return { files, bytes };
}

async function backupUploads(dest: string): Promise<Manifest["uploads"]> {
  if (flag("--no-uploads")) return { kind: "none", files: 0, bytes: 0, note: "--no-uploads 로 건너뜀" };
  const base = process.env.SUPABASE_URL?.replace(/\/+$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (base && key) {
    const s = await downloadBucket(base, key, process.env.STORAGE_BUCKET || "products", dest);
    return { kind: "bucket", ...s };
  }
  const dir = path.resolve(process.env.UPLOAD_DIR ?? ".data/uploads");
  if (!existsSync(dir)) return { kind: "local", files: 0, bytes: 0, note: "올린 이미지 폴더가 없음" };
  cpSync(dir, dest, { recursive: true });
  return { kind: "local", ...dirSize(dest) };
}

function prune(root: string, keep: number) {
  const all = readdirSync(root, { withFileTypes: true })
    .filter((e) => e.isDirectory() && /^\d{8}-\d{6}$/.test(e.name) && existsSync(path.join(root, e.name, "manifest.json")))
    .map((e) => e.name)
    .sort();
  const old = all.slice(0, Math.max(0, all.length - keep));
  for (const n of old) rmSync(path.join(root, n), { recursive: true, force: true });
  if (old.length) console.log(`오래된 백업 ${old.length}개를 지웠습니다 (${keep}개 남김).`);
}

async function main() {
  const url = process.env.DATABASE_URL;
  const t = targetFromUrl(url);
  const root = path.resolve(arg("--out") ?? "backups");
  const dir = path.join(root, stamp(new Date()));
  mkdirSync(dir, { recursive: true });
  try {
    const { major, counts, migrations } = await withClient(url!, async (c) => ({
      major: await serverMajor(c),
      counts: await tableCounts(c),
      migrations: Number((await c.query("select count(*)::int as n from drizzle.__drizzle_migrations").catch(() => ({ rows: [{ n: 0 }] }))).rows[0].n),
    }));
    if (!Object.keys(counts).length) throw new Error("이 DB 에는 쇼핑몰 표가 없습니다. DATABASE_URL 이 맞는지 확인하세요.");
    console.log(`DB '${t.database}' (${t.host}) 를 백업합니다…`);
    const tool = runPgTool("pg_dump", major, t, dir, (f) => ["--format=custom", "--no-owner", "--no-privileges", "--schema=public", "--schema=drizzle", `--file=${f("db.dump")}`]);
    const dump = path.join(dir, "db.dump");
    const uploads = await backupUploads(path.join(dir, "uploads"));
    const manifest: Manifest = {
      format: 1,
      createdAt: new Date().toISOString(),
      database: t.database,
      serverMajor: major,
      tool,
      migrations,
      dump: { file: "db.dump", bytes: statSync(dump).size, sha256: await sha256File(dump) },
      counts,
      uploads,
    };
    writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
    const mb = (n: number) => (n / 1024 / 1024).toFixed(1) + "MB";
    console.log(`✓ backup written: ${dir}`);
    console.log(`  DB ${mb(manifest.dump.bytes)} · 주문 ${counts.orders ?? 0}건 · 회원 ${counts.customers ?? 0}명 · 상품 ${counts.products ?? 0}개 · 이미지 ${uploads.files}개 (${mb(uploads.bytes)})${uploads.note ? ` — ${uploads.note}` : ""}`);
    console.log("  APP_SECRET 은 백업에 들어 있지 않습니다. 따로 보관하세요.");
    const keep = Number(arg("--keep"));
    if (Number.isInteger(keep) && keep > 0) prune(root, keep);
  } catch (e) {
    rmSync(dir, { recursive: true, force: true }); // 반쯤 만든 백업은 남기지 않는다
    throw e;
  }
}

main().catch((e) => {
  console.error("✗ " + (e instanceof Error ? e.message : String(e)));
  process.exit(1);
});
