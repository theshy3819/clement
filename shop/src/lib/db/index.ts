import { AsyncLocalStorage } from "node:async_hooks";
import { PGlite } from "@electric-sql/pglite";
import { drizzle as drizzlePg, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { Pool } from "pg";
import * as schema from "./schema";
import { sslOption } from "./ssl";

// DATABASE_URL 이 있으면 실제 Postgres(Supabase/RDS 등),
// 없으면 로컬 개발용 내장 Postgres(PGlite, .data/pglite 폴더)를 쓴다.
// 두 드라이버 모두 같은 PgDatabase API 를 제공하므로 하나의 타입으로 다룬다.
export type Db = NodePgDatabase<typeof schema>;

/**
 * 운영(Vercel + Supabase Transaction pooler, 포트 6543) 기준 설정.
 * - 서버리스 인스턴스가 여러 개 뜨므로 인스턴스당 연결을 적게(기본 3) 두고, 놀고 있는 연결은 빨리 닫는다.
 *   실제 DB 연결 수는 Supabase pooler 가 관리한다.
 * - Transaction pooler 는 '이름 있는' prepared statement 를 못 쓴다. drizzle 은 .prepare("이름") 을 부를 때만
 *   이름을 붙이고 평소에는 이름 없는 문장을 쓰므로 그대로 동작한다. (이 코드베이스에서는 .prepare() 를 쓰지 말 것)
 * - SSL: DATABASE_SSL_CA 에 Supabase CA 인증서(PEM)를 넣으면 인증서까지 검증한다. 이때 DATABASE_URL 에 sslmode 를 붙이지 말 것
 *   (주소의 sslmode 가 이 설정을 덮어쓴다). 없어도 내 PC 가 아닌 DB 에는 암호화해서 접속한다 (./ssl.ts).
 */
function createPool() {
  const serverless = !!process.env.VERCEL;
  return new Pool({
    connectionString: process.env.DATABASE_URL,
    max: Number(process.env.DB_POOL_MAX) || (serverless ? 3 : 10),
    idleTimeoutMillis: serverless ? 5_000 : 30_000,
    connectionTimeoutMillis: 10_000,
    ...sslOption(process.env.DATABASE_URL ?? "", process.env.DATABASE_SSL_CA),
  });
}

/** 트랜잭션과, 그 콜백이 아직 도는 중인지 */
type TxScope = { tx: Tx; open: boolean };

const globalForDb = globalThis as unknown as { __db?: Db; __dbTxScope?: AsyncLocalStorage<TxScope> };

/**
 * 지금 실행 중인 코드가 속한 트랜잭션 (db.transaction 콜백 안에서만 값이 있다).
 * db 와 마찬가지로 전역에 하나만 둔다. 번들러가 이 모듈을 여러 묶음에 따로 넣어도 같은 저장소를 봐야 한다
 */
const txScope = globalForDb.__dbTxScope ?? (globalForDb.__dbTxScope = new AsyncLocalStorage<TxScope>());

/** db.transaction 이 콜백을 돌리는 동안 그 트랜잭션을 txScope 에 적어 둔다 (currentTx 가 읽는다) */
function trackTransactions(d: Db): Db {
  const run = d.transaction.bind(d);
  d.transaction = ((fn, config) =>
    run((tx) => {
      const scope: TxScope = { tx, open: true };
      return txScope.run(scope, async () => {
        try {
          return await fn(tx);
        } finally {
          // 콜백 안에서 예약한 일(응답 뒤에 보내는 메일 등)은 이 문맥을 물고 나중에 돈다. 끝난 트랜잭션으로 읽으러 가지 않게 닫힘을 표시한다
          scope.open = false;
        }
      });
    }, config)) as Db["transaction"];
  return d;
}

function createDb(): Db {
  if (process.env.DATABASE_URL) {
    return trackTransactions(drizzlePg({ client: createPool(), schema }));
  }
  const client = new PGlite(process.env.PGLITE_DIR ?? ".data/pglite");
  // 내장 DB 는 닫지 않고 프로세스가 죽으면 파일이 깨져 다시 열리지 않을 수 있다. 끌 수 있는 신호에서는 닫고 나간다
  // (작업 관리자 등으로 강제 종료하면 신호가 오지 않아 막을 수 없다. 깨지면 폴더를 지우고 다시 만든다)
  for (const sig of ["SIGINT", "SIGTERM", "SIGBREAK"] as const) {
    process.once(sig, () => {
      void client
        .close()
        .catch(() => {})
        .finally(() => process.exit(0));
    });
  }
  return trackTransactions(drizzlePglite({ client, schema }) as unknown as Db);
}

/** 개발 중 HMR 로 모듈이 다시 로드돼도 연결을 하나만 유지한다. */
export const db: Db = globalForDb.__db ?? (globalForDb.__db = createDb());

export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/**
 * 지금 트랜잭션 안이면 그 트랜잭션, 아니면 null.
 * 설정·혜택 규칙처럼 어디서나 부르는 읽기(getSettings, getBenefitRules)가 이것으로 트랜잭션 안인지 알아낸다.
 * 트랜잭션 안에서 db 로 읽으면 연결을 하나 더 쓰는데, 연결이 하나뿐인 PGlite 에서는 서로를 기다리며 멈추고
 * 운영에서도 연결 수(기본 3)만큼 주문이 동시에 들어오면 같은 식으로 멈출 수 있다.
 * 주의: "use cache" 함수 안에서는 늘 null 이다 (Next 가 캐시 함수를 깨끗한 비동기 문맥에서 돌린다). 캐시 함수 밖에서 불러야 한다.
 */
export function currentTx(): Tx | null {
  const scope = txScope.getStore();
  return scope?.open ? scope.tx : null;
}

export { schema };
