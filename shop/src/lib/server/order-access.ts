// [카드 재결제] 비회원 주문조회(주문번호 + 휴대폰) 인증을 통과한 브라우저가 그 주문의 결제·옵션 변경 화면에 들어갈 수 있게 한다.
// 주문한 브라우저가 아니어도(다른 기기, 쿠키 삭제) 미결제 카드 주문을 결제할 수 있다.
// - 주문조회에 성공하면 무작위 토큰을 httpOnly 쿠키('주문번호.토큰')로 심고, 토큰 해시만 서버에 30분 동안 남긴다.
//   따로 표(table)를 만들지 않고 시도 횟수 표(rate_limits)를 '기한이 있는 키' 저장소로 빌려 쓴다.
// - 쿠키 값만으로는 통하지 않고, 서버에 남은 기록과 주문번호가 모두 맞아야 한다.
// - 회원 주문에는 쓰지 않는다 (회원 주문은 로그인한 본인만. findOwnOrder 가 가른다).
import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { COOKIES } from "@/lib/app-keys";
import { readCartId } from "./cart";
import { getCustomer } from "./customer/auth";
import { hit, peekHits } from "./rate-limit";

const ORDER_ACCESS_COOKIE = COOKIES.orderAccess;
/** 인증이 유지되는 시간. 결제·옵션 변경까지 여는 권한이라 짧게 둔다 */
const ACCESS_MS = 30 * 60_000;
/** 주문번호 모양 (예: 20261208-7K3Q9XAB) */
export const ORDER_NO_RE = /^[0-9A-Z-]{1,40}$/;

const keyOf = (orderNo: string, token: string) => `order-access:${orderNo}:${createHash("sha256").update(token).digest("hex")}`;

/** 주문조회에 성공한 비회원 주문을 이 브라우저에 기억시킨다 (Route Handler 에서만 호출) */
export async function grantOrderAccess(orderNo: string) {
  const token = randomBytes(32).toString("base64url");
  await hit(keyOf(orderNo, token), ACCESS_MS);
  (await cookies()).set(ORDER_ACCESS_COOKIE, `${orderNo}.${token}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: ACCESS_MS / 1000,
  });
}

/** 이 브라우저가 주문조회로 인증한 주문번호. 없거나 기한이 지났으면 null */
export async function readOrderAccess(): Promise<string | null> {
  const raw = (await cookies()).get(ORDER_ACCESS_COOKIE)?.value;
  if (!raw || raw.length > 200) return null;
  const at = raw.lastIndexOf(".");
  if (at < 1) return null;
  const orderNo = raw.slice(0, at);
  const token = raw.slice(at + 1);
  if (!ORDER_NO_RE.test(orderNo) || !/^[A-Za-z0-9_-]{20,}$/.test(token)) return null;
  return (await peekHits(keyOf(orderNo, token))) > 0 ? orderNo : null;
}

/** 지금 요청한 고객이 누구인지: 로그인한 회원, 장바구니, 주문조회 인증. who 는 findOwnOrder 에 그대로 넘긴다 */
export async function orderViewer() {
  const [customer, cartId, lookupOrderNo] = await Promise.all([getCustomer(), readCartId(), readOrderAccess()]);
  return { customer, who: { customerId: customer?.id ?? null, cartId, lookupOrderNo } };
}
