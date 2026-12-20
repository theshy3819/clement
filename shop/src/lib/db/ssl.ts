const isLocalHost = (h: string) => h === "localhost" || h.endsWith(".localhost") || /^127\./.test(h) || h === "::1" || h === "[::1]";

/**
 * DB 연결의 SSL 설정 (lib/db/index.ts 와 scripts/check-integrity.ts 가 쓴다).
 * - DATABASE_SSL_CA 가 있으면: 암호화 + 서버 인증서 검증.
 * - 없고, 내 PC 가 아닌 DB 인데 주소에 sslmode·ssl 이 없으면: 암호화만 한다 (인증서는 검증하지 않음).
 *   pg 는 따로 말하지 않으면 암호화 없이 접속하므로, 주소에 sslmode 를 빠뜨려도 비밀번호·회원 정보가 평문으로 오가지 않게 한다.
 *   SSL 을 안 쓰는 사설망 DB 라면 주소에 ?sslmode=disable 을 붙인다.
 * - 그 밖(내 PC 의 DB, 주소에 sslmode 가 있음)에는 건드리지 않는다.
 */
export function sslOption(url: string, caEnv: string | undefined): { ssl?: { ca?: string; rejectUnauthorized: boolean } } {
  // 환경변수에 줄바꿈을 '\n' 글자로 넣은 경우도 받아 준다
  const ca = caEnv?.replace(/\\n/g, "\n");
  if (ca) return { ssl: { ca, rejectUnauthorized: true } };
  try {
    const u = new URL(url);
    // 호스트가 비어 있으면 유닉스 소켓(?host=/경로)
    if (!u.hostname || isLocalHost(u.hostname)) return {};
    if (u.searchParams.has("sslmode") || u.searchParams.has("ssl")) return {};
    return { ssl: { rejectUnauthorized: false } };
  } catch {
    return {};
  }
}
