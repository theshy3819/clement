// 백업 되살리기: npm run db:backup 으로 만든 폴더를 **빈 DB** 에 넣는다.
// 사용법: npm run db:restore -- backups/20261218-153000            DATABASE_URL 이 가리키는 빈 DB 에 넣는다
//         npm run db:restore -- backups/20261218-153000 --uploads  이미지도 로컬 폴더(UPLOAD_DIR)로 되돌린다
// 표가 하나라도 있는 DB 에는 넣지 않는다 (운영 DB 를 실수로 덮어쓰지 않도록). 새 DB 를 만들고 그 주소로 실행한 뒤, 상점이 그 DB 를 보게 바꾼다.
// 되살린 뒤에는 npm run db:migrate 를 한 번 돌린다 (권한·RLS 를 다시 맞추고, 백업이 옛 버전이면 새 마이그레이션을 올린다).
import { cpSync, existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { type Manifest, runPgTool, serverMajor, sha256File, tableCounts, targetFromUrl, withClient } from "./backup-lib";

async function main() {
  const dirArg = process.argv.slice(2).find((a) => !a.startsWith("--"));
  if (!dirArg) throw new Error("백업 폴더를 적어 주세요. 예: npm run db:restore -- backups/20261218-153000");
  const dir = path.resolve(dirArg);
  const mf = path.join(dir, "manifest.json");
  if (!existsSync(mf)) throw new Error(`${dir} 에 manifest.json 이 없습니다. 백업 폴더가 맞는지 확인하세요.`);
  const manifest = JSON.parse(readFileSync(mf, "utf8")) as Manifest;
  const dump = path.join(dir, manifest.dump.file);
  if (!existsSync(dump) || statSync(dump).size !== manifest.dump.bytes || (await sha256File(dump)) !== manifest.dump.sha256) {
    throw new Error("백업 파일이 기록과 다릅니다 (손상됐거나 덜 복사됨). 다른 백업을 쓰세요.");
  }
  const url = process.env.DATABASE_URL;
  const t = targetFromUrl(url);
  const major = await withClient(url!, async (c) => {
    const n = Number((await c.query("select count(*)::int as n from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname in ('public','drizzle') and c.relkind in ('r','p')")).rows[0].n);
    if (n > 0) throw new Error(`DB '${t.database}' 에 이미 표가 ${n}개 있습니다. 되살리기는 빈 DB 에만 합니다. 새 DB 를 만들어 그 주소로 실행하세요.`);
    const m = await serverMajor(c);
    if (m < manifest.serverMajor) throw new Error(`이 DB 는 PostgreSQL ${m} 인데 백업은 ${manifest.serverMajor} 에서 만들었습니다. 같거나 높은 버전에 되살리세요.`);
    // 덤프가 public·drizzle 스키마를 직접 만들므로, 비어 있는 것을 확인한 지금 치워 둔다
    await c.query("drop schema if exists public cascade");
    await c.query("drop schema if exists drizzle cascade");
    return m;
  });
  console.log(`${manifest.createdAt} 백업을 DB '${t.database}' (${t.host}) 에 되살립니다…`);
  runPgTool("pg_restore", major, t, dir, (f) => ["--no-owner", "--no-privileges", "--exit-on-error", "--single-transaction", `--dbname=${t.env.PGDATABASE}`, f(manifest.dump.file)]);
  const counts = await withClient(url!, tableCounts);
  const diff = Object.entries(manifest.counts).filter(([k, v]) => counts[k] !== v);
  if (diff.length) throw new Error("되살린 건수가 백업 기록과 다릅니다: " + diff.map(([k, v]) => `${k} ${counts[k] ?? "없음"}/${v}`).join(", "));
  console.log(`✓ restored: 주문 ${counts.orders ?? 0}건 · 회원 ${counts.customers ?? 0}명 · 상품 ${counts.products ?? 0}개 (백업 기록과 일치)`);

  if (process.argv.includes("--uploads")) {
    const src = path.join(dir, "uploads");
    if (!existsSync(src)) console.log("  이 백업에는 이미지가 없습니다.");
    else if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
      console.log(`  이미지는 저장소 버킷을 쓰는 상점이라 자동으로 올리지 않습니다. ${src} 의 파일을 버킷에 같은 경로로 올려 주세요.`);
    } else {
      const dest = path.resolve(process.env.UPLOAD_DIR ?? ".data/uploads");
      cpSync(src, dest, { recursive: true, force: false, errorOnExist: false }); // 이미 있는 파일은 건드리지 않는다
      console.log(`  이미지 ${manifest.uploads.files}개를 ${dest} 로 되돌렸습니다 (이미 있는 파일은 그대로 둠).`);
    }
  } else if (manifest.uploads.files) {
    console.log("  이미지는 되돌리지 않았습니다. 필요하면 --uploads 를 붙여 다시 실행하거나 uploads 폴더를 직접 옮기세요.");
  }
  console.log("  다음: npm run db:migrate (권한을 다시 맞추고 새 마이그레이션을 올립니다). APP_SECRET 은 백업할 때와 같은 값이어야 합니다.");
}

main().catch((e) => {
  console.error("✗ " + (e instanceof Error ? e.message : String(e)));
  process.exit(1);
});
