// 데모(개발용) 데이터를 넣는 스크립트가 운영 DB 에 닿지 않게 막는다.
// - DATABASE_URL 이 없거나(내장 PGlite) 호스트가 내 PC 일 때만 통과한다. .env.local 에 운영 DB 주소가 있어도 막힌다.
// - 실수로 실행하지 않도록 --yes-demo 를 붙여야 한다. 예: npm run db:seed -- --yes-demo
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

export function assertDemoDb(what: string) {
  if (process.env.NODE_ENV === "production") throw new Error(`${what}: production 에서는 실행할 수 없습니다.`);
  const url = process.env.DATABASE_URL?.trim();
  if (url) {
    let host: string;
    try {
      host = new URL(url).hostname;
    } catch {
      throw new Error(`${what}: DATABASE_URL 을 읽을 수 없습니다.`);
    }
    if (!LOCAL_HOSTS.has(host)) throw new Error(`${what}: 내 PC 의 DB 에만 넣을 수 있습니다 (DATABASE_URL 호스트: ${host}).`);
  }
  if (!process.argv.includes("--yes-demo")) {
    throw new Error(`${what}: 데모 데이터를 넣고 기존 데이터를 지울 수 있습니다. 계속하려면 --yes-demo 를 붙여 다시 실행하세요.`);
  }
}
