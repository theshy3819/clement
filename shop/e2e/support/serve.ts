// e2e 서버 준비 + 실행. playwright.config.ts 의 webServer 가 부른다 (직접 실행: npx tsx e2e/support/serve.ts).
//
// 순서: 전용 DB 를 지우고 새로 만든다 → 마이그레이션 → 기본값 → 데모 상품 → 테스트 관리자 → 결제수단 켜기 → next build → next start
// (Playwright 는 globalSetup 보다 webServer 를 먼저 띄운다. 서버가 뜨기 전에 DB 가 준비돼 있어야 하므로 준비를 여기서 한다)
//
// 격리:
// - DB: 개발용 Postgres 컨테이너 안의 '다른 데이터베이스' shop_e2e 를 쓴다 (개발 데이터 shop 은 건드리지 않는다).
//   내장 PGlite 는 한 번에 한 프로세스만 열 수 있어 준비 스크립트·빌드·서버가 번갈아 여는 이 흐름에 맞지 않는다.
//   주소를 바꾸려면 E2E_DATABASE_URL (내 PC 의 DB, 이름이 _e2e 로 끝나야 한다. 아니면 멈춘다).
// - 포트 3210, 빌드 폴더 .next-e2e (개발 서버의 3100 · .next 와 겹치지 않는다).
// - 환경변수: Next 는 .env.local 을 스스로 읽지만 이미 있는 값은 덮지 않는다. 그래서 필요한 값은 여기서 정하고,
//   .env.local 에만 있는 나머지 키는 빈 값으로 넘겨 개발용 키(메일·결제·소셜 로그인 등)가 e2e 서버에 닿지 않게 한다.
//   준비 스크립트는 --env-file 없이 돌린다.
// - 테스트 관리자 비밀번호는 실행마다 새로 만들어 e2e/.tmp/creds.json 에만 둔다. 화면·로그에 찍지 않는다.
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { CREDS_FILE, E2E_BANK_ACCOUNT, E2E_BASE_URL, E2E_PORT, TMP_DIR, WEB_DIR } from "./env";

// compose.yaml 의 개발용 고정 계정 (운영 값이 아니다)
const DATABASE_URL = process.env.E2E_DATABASE_URL?.trim() || "postgres://shop:shop-dev@127.0.0.1:5435/shop_e2e";
const DIST_DIR = ".next-e2e";

function checkedDbName(): string {
  const url = new URL(DATABASE_URL);
  const name = decodeURIComponent(url.pathname.slice(1));
  if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) throw new Error(`e2e: 내 PC 의 DB 에서만 돌립니다 (호스트: ${url.hostname}).`);
  // 실행마다 지우고 새로 만든다. 개발·운영 DB 를 가리킨 주소가 들어와도 지우지 않게 이름으로 한 번 더 막는다
  if (!/^[a-z0-9_]+_e2e$/.test(name)) throw new Error(`e2e: 데이터베이스 이름은 _e2e 로 끝나야 합니다 (지금: ${name}).`);
  return name;
}

/** e2e 전용 데이터베이스를 지우고 빈 것으로 다시 만든다 */
async function recreateDatabase() {
  const name = checkedDbName();
  const admin = new URL(DATABASE_URL);
  admin.pathname = "/postgres";
  const client = new Client({ connectionString: admin.toString() });
  try {
    await client.connect();
  } catch (e) {
    throw new Error(`e2e: Postgres 에 접속하지 못했습니다. 'npm run db:up' 으로 개발 DB 컨테이너를 먼저 띄우세요. (${e instanceof Error ? e.message : e})`);
  }
  try {
    await client.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await client.query(`CREATE DATABASE "${name}"`);
  } finally {
    await client.end();
  }
}

/** .env* 파일에 적힌 키 이름만 읽는다 (값은 보지 않는다) */
function envFileKeys(): string[] {
  const keys = new Set<string>();
  for (const file of readdirSync(WEB_DIR).filter((f) => /^\.env(\.|$)/.test(f) && f !== ".env.example")) {
    for (const line of readFileSync(path.join(WEB_DIR, file), "utf8").split(/\r?\n/)) {
      const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line);
      if (m) keys.add(m[1]);
    }
  }
  return [...keys];
}

/** 영문·숫자가 모두 든 임의 비밀번호 (가입·관리자 규칙: 10자 이상) */
const randomPassword = () => `${randomBytes(18).toString("base64url")}a1`;

function buildEnv(admin: { email: string; password: string }): NodeJS.ProcessEnv {
  const set: Record<string, string> = {
    DATABASE_URL,
    SITE_URL: E2E_BASE_URL,
    PORT: String(E2E_PORT),
    NEXT_DIST_DIR: DIST_DIR,
    APP_SECRET: randomBytes(32).toString("hex"),
    CRON_SECRET: randomBytes(24).toString("hex"),
    SETUP_TOKEN: randomBytes(24).toString("hex"),
    ADMIN_EMAIL: admin.email,
    ADMIN_PASSWORD: admin.password,
    ADMIN_NAME: "테스트 관리자",
    ADMIN_ROLE: "owner",
    UPLOAD_DIR: path.join(TMP_DIR, "uploads"),
    MAIL_DEV_DIR: path.join(TMP_DIR, "mails"),
    NEXT_TELEMETRY_DISABLED: "1",
    // 가입 이메일 도메인의 DNS 확인을 끈다 (테스트 주소는 .test 도메인이고, 바깥 DNS 에 기대지 않는다)
    E2E_SKIP_MAIL_DNS: "1",
  };
  const blank = Object.fromEntries(envFileKeys().filter((k) => !(k in set)).map((k) => [k, ""]));
  return { ...process.env, ...blank, ...set };
}

/** node 로 스크립트 하나를 끝까지 돌린다. 실패하면 멈춘다 */
function run(label: string, args: string[], env: NodeJS.ProcessEnv) {
  console.log(`[e2e] ${label}`);
  const r = spawnSync(process.execPath, args, { cwd: WEB_DIR, env, stdio: "inherit" });
  if (r.status !== 0) throw new Error(`e2e: '${label}' 단계가 실패했습니다.`);
}

/** 주문서에 결제수단이 보이도록 켠다: 무통장입금(가짜 계좌) + 데모 카드결제. 설치 마법사·설정 화면이 저장하는 것과 같은 자리(shop_settings.data.pay) */
async function enablePayments() {
  const pay = { bank: true, bankAccounts: [E2E_BANK_ACCOUNT], demoMode: true };
  const client = new Client({ connectionString: DATABASE_URL });
  await client.connect();
  try {
    await client.query(
      `INSERT INTO shop_settings (id, data) VALUES (1, jsonb_build_object('pay', $1::jsonb))
       ON CONFLICT (id) DO UPDATE SET data = jsonb_set(shop_settings.data, '{pay}', coalesce(shop_settings.data->'pay', '{}'::jsonb) || $1::jsonb)`,
      [JSON.stringify(pay)],
    );
  } finally {
    await client.end();
  }
}

async function main() {
  rmSync(TMP_DIR, { recursive: true, force: true });
  mkdirSync(TMP_DIR, { recursive: true });

  const admin = { email: "admin@shop-e2e.test", password: randomPassword() };
  writeFileSync(CREDS_FILE, JSON.stringify({ admin }), { mode: 0o600 });
  const env = buildEnv(admin);

  await recreateDatabase();

  const tsx = path.join(WEB_DIR, "node_modules", "tsx", "dist", "cli.mjs");
  // 데모 상품 스크립트는 production 에서 돌지 않는다 (scripts/lib/demo-guard.ts)
  const scriptEnv: NodeJS.ProcessEnv = { ...env, NODE_ENV: "development" };
  run("migrate", [tsx, "scripts/migrate.ts"], scriptEnv);
  run("seed defaults", [tsx, "scripts/seed-defaults.ts"], scriptEnv);
  run("seed demo catalogue", [tsx, "scripts/seed.ts", "--yes-demo"], scriptEnv);
  run("create admin", [tsx, "scripts/create-admin.ts"], scriptEnv);
  await enablePayments();

  // 운영과 같은 빌드로 돌린다: 화면마다 컴파일을 기다리지 않아 빠르고 흔들림이 적으며, 개발 서버(.next/dev)와 한 폴더에서 동시에 뜰 수 있다
  const next = path.join(WEB_DIR, "node_modules", "next", "dist", "bin", "next");
  const nextEnv: NodeJS.ProcessEnv = { ...env, NODE_ENV: "production" };
  if (existsSync(path.join(WEB_DIR, DIST_DIR))) rmSync(path.join(WEB_DIR, DIST_DIR), { recursive: true, force: true });
  run("next build", [next, "build"], nextEnv);
  // 빌드가 만든 라우트 타입은 서버를 띄우는 데 쓰이지 않는다. 남겨 두면 나중에 화면을 지우거나 옮겼을 때 tsc 가 이 낡은 파일에서 걸린다
  // (tsconfig.json 의 .next-e2e 줄은 지우지 말 것: 없으면 빌드할 때마다 Next 가 tsconfig 를 고쳐 쓴다)
  rmSync(path.join(WEB_DIR, DIST_DIR, "types"), { recursive: true, force: true });

  console.log(`[e2e] next start (${E2E_BASE_URL})`);
  const server = spawn(process.execPath, [next, "start", "-p", String(E2E_PORT)], { cwd: WEB_DIR, env: nextEnv, stdio: "inherit" });
  const stop = () => server.kill();
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  server.on("exit", (code) => process.exit(code ?? 0));
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
