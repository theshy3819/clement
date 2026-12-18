// 사용법: npm run db:migrate   (개발 서버가 PGlite 를 쓰는 중이면 먼저 서버를 끌 것)
import { migrate as migratePg } from "drizzle-orm/node-postgres/migrator";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import { sql } from "drizzle-orm";
import { mkdirSync, readFileSync } from "node:fs";
import { lockProblems } from "./migration-lock";

type Entry = { idx: number; tag: string; when: number };

/** 이 DB 에 아직 안 올라간 마이그레이션 이름들. DB 가 코드보다 새것이면(코드에 없는 기록이 있으면) 멈춘다 */
async function pendingTags(db: { execute: (q: ReturnType<typeof sql>) => Promise<unknown> }) {
  const entries = (JSON.parse(readFileSync("./drizzle/meta/_journal.json", "utf8")) as { entries: Entry[] }).entries;
  let applied: number[] = [];
  try {
    const r = (await db.execute(sql`select created_at from drizzle.__drizzle_migrations`)) as unknown as { rows?: { created_at: string | number }[] };
    applied = (r.rows ?? []).map((x) => Number(x.created_at));
  } catch {
    // 기록 표가 없으면 처음 만드는 DB 다
  }
  const known = new Set(entries.map((e) => e.when));
  if (applied.some((a) => !known.has(a))) {
    throw new Error(
      "이 DB 에는 지금 코드에 없는 마이그레이션 기록이 있습니다. 더 새 버전으로 만든 DB 이거나, 마이그레이션을 고정하기 전(개발 중)에 만든 DB 입니다. 운영 DB 라면 코드를 최신으로 올리고, 개발 DB 라면 새로 만드세요.",
    );
  }
  const last = applied.length ? Math.max(...applied) : -1;
  return { fresh: applied.length === 0, pending: entries.filter((e) => e.when > last).map((e) => e.tag) };
}

async function main() {
  if (!process.env.DATABASE_URL) mkdirSync(process.env.PGLITE_DIR ?? ".data/pglite", { recursive: true });
  const { db } = await import("../src/lib/db");
  const opts = { migrationsFolder: "./drizzle" };
  const problems = lockProblems();
  if (problems.length) throw new Error("마이그레이션 잠금이 맞지 않아 멈춥니다.\n" + problems.map((p) => "  - " + p).join("\n"));
  const { fresh, pending } = await pendingTags(db as never);
  if (fresh) console.log(`새 DB: 마이그레이션 ${pending.length}개를 올립니다.`);
  else if (pending.length) console.log(`올릴 마이그레이션 ${pending.length}개: ${pending.join(", ")}`);
  else console.log("올릴 마이그레이션이 없습니다 (이미 최신).");
  if (process.env.DATABASE_URL) await migratePg(db, opts);
  else await migratePglite(db as never, opts);
  // 새로 만든 테이블에 RLS 를 빠뜨리지 않도록 매번 public 테이블 전부에 켠다 (이미 켜져 있으면 아무 일도 없다).
  // Supabase 는 public 스키마를 REST API 로 열어 주므로, RLS 가 꺼진 테이블은 anon 키로 닿을 수 있다
  await db.execute(sql`
    DO $$
    DECLARE t text;
    BEGIN
      FOR t IN SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
               WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
      END LOOP;
    END $$`);
  // Supabase 의 공개 역할(anon·authenticated)이 public 스키마에 닿지 못하게 권한을 걷는다. 이 앱은 서버에서 DB 주소로만 접속한다.
  // 역할이 없는 DB(PGlite·일반 Postgres)에서는 아무 일도 하지 않는다. 앞으로 만들 테이블의 기본 권한도 같이 걷는다
  await db.execute(sql`
    DO $$
    DECLARE r text;
    BEGIN
      FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
          EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', r);
          EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM %I', r);
          EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM %I', r);
          EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM %I', r);
          EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %I', r);
          EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM %I', r);
        END IF;
      END LOOP;
    END $$`);
  console.log("✓ migrations applied");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
