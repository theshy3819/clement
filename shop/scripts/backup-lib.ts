// 백업·복원이 같이 쓰는 도구: DB 주소 풀기, pg_dump/pg_restore 실행(없으면 docker 로), 지문 계산.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import path from "node:path";
import { Client } from "pg";

export type Target = { env: Record<string, string>; host: string; local: boolean; database: string };

/** DATABASE_URL 을 libpq 환경변수로 바꾼다. 비밀번호를 명령줄 인자에 싣지 않으려고 환경변수로만 넘긴다 */
export function targetFromUrl(url: string | undefined): Target {
  if (!url) throw new Error("DATABASE_URL 이 없습니다. 내장 개발 DB(PGlite)는 백업 대상이 아닙니다. 운영 DB 주소를 넣고 다시 실행하세요.");
  const u = new URL(url);
  const host = u.hostname;
  const local = ["localhost", "127.0.0.1", "::1", "[::1]"].includes(host);
  const env: Record<string, string> = {
    PGHOST: host,
    PGPORT: u.port || "5432",
    PGUSER: decodeURIComponent(u.username),
    PGPASSWORD: decodeURIComponent(u.password),
    PGDATABASE: decodeURIComponent(u.pathname.replace(/^\//, "")),
  };
  const ssl = u.searchParams.get("sslmode");
  if (ssl) env.PGSSLMODE = ssl;
  else if (!local) env.PGSSLMODE = "require";
  return { env, host, local, database: env.PGDATABASE };
}

export async function withClient<T>(url: string, fn: (c: Client) => Promise<T>): Promise<T> {
  const t = targetFromUrl(url);
  const c = new Client({ connectionString: url, ssl: t.local ? undefined : { rejectUnauthorized: false } });
  await c.connect();
  try {
    return await fn(c);
  } finally {
    await c.end();
  }
}

const ok = (cmd: string, args: string[]) => spawnSync(cmd, args, { stdio: "pipe" }).status === 0;

/** 이 PC 의 pg 도구 주 버전 (없으면 null) */
function localMajor(tool: string): number | null {
  const r = spawnSync(tool, ["--version"], { stdio: "pipe", encoding: "utf8" });
  if (r.status !== 0) return null;
  const m = /(\d+)(?:\.\d+)?\s*$/.exec(r.stdout.trim()) ?? /\s(\d+)\./.exec(r.stdout);
  return m ? Number(m[1]) : null;
}

/**
 * pg_dump / pg_restore 를 돌린다. 이 PC 에 서버와 같거나 높은 버전이 있으면 그것을, 없으면 docker 의 postgres 이미지를 쓴다.
 * dir 은 덤프 파일이 있는(생길) 폴더이고, 도구 안에서는 fileArg 로 그 안의 파일 이름을 가리킨다.
 */
export function runPgTool(tool: "pg_dump" | "pg_restore", serverMajor: number, t: Target, dir: string, args: (file: (name: string) => string) => string[]) {
  const have = localMajor(tool);
  if (have !== null && have >= serverMajor) {
    const r = spawnSync(tool, args((n) => path.join(dir, n)), { stdio: ["ignore", "inherit", "inherit"], env: { ...process.env, ...t.env } });
    if (r.status !== 0) throw new Error(`${tool} 가 실패했습니다 (종료 코드 ${r.status}).`);
    return `${tool} ${have}`;
  }
  if (!ok("docker", ["version", "--format", "{{.Server.Version}}"])) {
    throw new Error(
      `${tool} ${serverMajor} 이상이 필요합니다${have !== null ? ` (이 PC 에는 ${have} 버전이 있습니다)` : ""}. PostgreSQL 클라이언트 도구를 설치하거나, Docker 를 켜 두면 자동으로 씁니다.`,
    );
  }
  const env = { ...t.env };
  const extra: string[] = [];
  if (t.local) {
    // 컨테이너 안에서 이 PC 의 DB 에 닿으려면 호스트 이름을 바꿔 줘야 한다
    env.PGHOST = "host.docker.internal";
    extra.push("--add-host=host.docker.internal:host-gateway");
  }
  const image = `postgres:${serverMajor}-alpine`;
  const dockerArgs = ["run", "--rm", ...extra, ...Object.keys(env).flatMap((k) => ["-e", k]), "-v", `${path.resolve(dir)}:/backup`, image, tool, ...args((n) => `/backup/${n}`)];
  const r = spawnSync("docker", dockerArgs, { stdio: ["ignore", "inherit", "inherit"], env: { ...process.env, ...env, MSYS_NO_PATHCONV: "1" } });
  if (r.status !== 0) throw new Error(`${tool} (docker ${image}) 가 실패했습니다 (종료 코드 ${r.status}).`);
  return `docker ${image}`;
}

export function sha256File(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = createHash("sha256");
    createReadStream(file)
      .on("data", (d) => h.update(d))
      .on("error", reject)
      .on("end", () => resolve(h.digest("hex")));
  });
}

/** 복원 뒤 맞춰 볼 표들. 없는 표는 건너뛴다 */
export const COUNT_TABLES = ["products", "product_variants", "categories", "customers", "orders", "order_items", "payments", "points", "coupons", "reviews", "admins"];

export async function tableCounts(c: Client): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const t of COUNT_TABLES) {
    const e = await c.query("select to_regclass($1) as r", [`public.${t}`]);
    if (!e.rows[0].r) continue;
    out[t] = Number((await c.query(`select count(*)::bigint as n from public."${t}"`)).rows[0].n);
  }
  return out;
}

export async function serverMajor(c: Client) {
  return Math.floor(Number((await c.query("show server_version_num")).rows[0].server_version_num) / 10000);
}

export type Manifest = {
  format: 1;
  createdAt: string;
  database: string;
  serverMajor: number;
  tool: string;
  migrations: number;
  dump: { file: string; bytes: number; sha256: string };
  counts: Record<string, number>;
  uploads: { kind: "local" | "bucket" | "none"; files: number; bytes: number; note?: string };
};
