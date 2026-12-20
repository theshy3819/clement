// 봇 가입 막기. 새로 가입할 때만 본다 (이메일 가입·카카오 가입 모두).
// 1. 쓸 수 없는 이메일 도메인 (example.*, test.com/net, localhost, invalid, none.com).
//    운영에서는 메일을 받을 수 있는 도메인인지(MX 또는 A 레코드) DNS 로도 확인한다.
// 2. 이름이 '유저' + 숫자 3자리 이상 (봇이 만드는 이름)
// 3. 같은 IP 에서 오늘(한국 날짜) 5명 이상 가입
import { resolve4, resolve6, resolveMx } from "node:dns/promises";
import { AppError } from "../errors";
import { clientIp, hit, peekHits } from "../rate-limit";

const MAX_JOINS_PER_IP_PER_DAY = 5;
const DNS_TIMEOUT_MS = 3000;

const blockedDomain = (domain: string) =>
  /^example\.[a-z.]+$/.test(domain) ||
  ["test.com", "test.net", "localhost", "invalid", "none.com"].includes(domain) ||
  domain.endsWith(".invalid") ||
  domain.endsWith(".localhost");

/** 메일을 받을 수 없는 도메인이면 true. DNS 가 응답하지 않는 등 확실하지 않으면 false (막지 않는다) */
export async function domainHasNoMail(domain: string): Promise<boolean> {
  const missing = (e: unknown) => {
    const code = (e as { code?: string }).code;
    return code === "ENOTFOUND" || code === "ENODATA" ? "missing" : "unknown";
  };
  const ask = async (fn: () => Promise<unknown[]>) => {
    try {
      return (await fn()).length > 0 ? "found" : "missing";
    } catch (e) {
      return missing(e);
    }
  };
  const timeout = new Promise<"unknown">((r) => setTimeout(() => r("unknown"), DNS_TIMEOUT_MS));
  const check = (async () => {
    const results = [await ask(() => resolveMx(domain)), await ask(() => resolve4(domain)), await ask(() => resolve6(domain))];
    if (results.includes("found")) return "found";
    return results.every((r) => r === "missing") ? "missing" : "unknown";
  })();
  return (await Promise.race([check, timeout])) === "missing";
}

/** 오늘(한국 날짜) 이 IP 의 가입 수를 세는 키와 남은 시간 */
function ipKey(headers: Headers) {
  const kst = new Date(Date.now() + 9 * 3600_000);
  const day = kst.toISOString().slice(0, 10);
  const untilMidnight = 24 * 3600_000 - (kst.getTime() % (24 * 3600_000));
  return { key: `join-ip:${clientIp(headers)}:${day}`, windowMs: untilMidnight };
}

/** 가입 전에 부른다. 막히면 AppError */
// 이메일 가입은 email 을 넘긴다. 카카오 가입은 이메일을 받지 않으므로 넘기지 않는다 (이메일 검사를 건너뜀)
export async function assertJoinAllowed(input: { email?: string; name: string }, headers: Headers) {
  if (input.email !== undefined) {
    const domain = input.email.trim().toLowerCase().split("@")[1] ?? "";
    const badEmail = new AppError(400, "EMAIL_NOT_ALLOWED", "사용할 수 없는 이메일입니다. 실제로 메일을 받을 수 있는 주소를 입력해 주세요.");
    if (!domain || blockedDomain(domain)) throw badEmail;
    // 개발 환경은 테스트용 도메인(.test 등)을 쓰므로 DNS 확인을 하지 않는다
    // 브라우저 테스트(e2e/support/serve.ts)는 운영 빌드로 돌면서 바깥 DNS 에 기대지 않도록 이 확인만 끈다 (도메인 차단 목록·이름·IP 제한은 그대로)
    if (process.env.NODE_ENV === "production" && process.env.E2E_SKIP_MAIL_DNS !== "1" && (await domainHasNoMail(domain))) throw badEmail;
  }

  if (/^유저\d{3,}$/.test(input.name.trim())) throw new AppError(400, "NAME_NOT_ALLOWED", "이름을 다시 확인해 주세요.");

  if ((await peekHits(ipKey(headers).key)) >= MAX_JOINS_PER_IP_PER_DAY)
    throw new AppError(429, "TOO_MANY_JOINS", "오늘 이 네트워크에서 가입이 너무 많아 잠시 막혔습니다. 내일 다시 시도하거나 고객센터로 문의해 주세요.");
}

/** 가입에 성공한 뒤 부른다 */
export async function recordJoin(headers: Headers) {
  const { key, windowMs } = ipKey(headers);
  await hit(key, windowMs);
}
