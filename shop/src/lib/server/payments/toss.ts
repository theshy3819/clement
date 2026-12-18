// 토스페이먼츠 어댑터 (결제창 + 코어 API v1)
//
// 공식 문서(docs.tosspayments.com, 2026-12 확인)에서 확인한 것:
// - 인증: Authorization: Basic base64("{시크릿 키}:")
// - 승인: POST /v1/payments/confirm { paymentKey, orderId, amount } → Payment. 결제 인증 뒤 10분 안에 부르지 않으면 만료된다
// - 조회: GET /v1/payments/{paymentKey}, GET /v1/payments/orders/{orderId}
// - 취소: POST /v1/payments/{paymentKey}/cancel { cancelReason, cancelAmount?, taxFreeAmount? } → Payment (cancels[] 에 건별 기록)
// - Payment: status(READY·IN_PROGRESS·WAITING_FOR_DEPOSIT·DONE·CANCELED·PARTIAL_CANCELED·ABORTED·EXPIRED), totalAmount(승인 금액, 취소해도 그대로),
//   balanceAmount(취소 가능 금액), cancels[].{ transactionKey, cancelAmount, cancelStatus, canceledAt, cancelReason }
// - 멱등키: POST 요청의 Idempotency-Key 헤더(300자까지, 15일 유효). 같은 키면 처음 응답을 그대로 준다.
//   앞선 요청이 아직 처리 중이면 409 IDEMPOTENT_REQUEST_PROCESSING
// - 웹훅: 200 을 10초 안에 답해야 하고, 실패하면 7번까지 다시 보낸다. 헤더 tosspayments-webhook-signature 는
//   "{본문}:{tosspayments-webhook-transmission-time}" 을 보안 키로 HMAC-SHA256 한 값이고 'v1:' 뒤 값을 base64 로 풀어 비교한다 (여러 개면 하나만 맞으면 됨).
//   전송 시각이 5분 넘게 차이 나면 처리하지 않기를 권장. 서명이 맞아도 결제 조회 API 로 금액·상태를 다시 확인하라고 안내한다.
// - 결제창(브라우저): https://js.tosspayments.com/v2/standard, tossPayments.payment({ customerKey }).requestPayment({ method: "CARD", amount: { currency, value },
//   orderId(영문·숫자·-·_·= 64자까지), orderName(100자), successUrl, failUrl, customerName, customerEmail, customerMobilePhone(숫자만) })
//   successUrl 에 paymentKey · orderId · amount, failUrl 에 code · message · orderId 가 붙는다. 키는 'API 개별 연동 키'(test_ck_ / test_sk_)
//
// 문서로 확인하지 못해 방어적으로 구현한 것 (운영 전에 테스트 키로 확인할 것):
// - [미확인] 웹훅 보안 키의 형식(문자열 그대로인지 hex 를 푼 바이트인지)과 일반 결제 상점에 보안 키가 발급되는지.
//   → 두 형식을 모두 받아 본다. 보안 키를 넣지 않은 상점은 서명 없이 받되, 어느 경우든 본문은 믿지 않고 결제를 다시 조회한다.
// - [미확인] 오류 응답 본문의 정확한 모양. { code, message } 로 읽고, 없으면 HTTP 상태로 판단한다.
// - [미확인] 없는 주문번호 조회의 오류 코드. 404 또는 NOT_FOUND_PAYMENT 를 '결제 기록 없음'으로 본다.
// - [미확인] PAYMENT_STATUS_CHANGED 본문에는 이벤트 고유 번호가 없다. 본문 해시를 중복 방지 키로 쓴다 (다시 보낸 웹훅은 본문이 같다).
// 가상계좌(DEPOSIT_CALLBACK)·자동결제·브랜드페이·에스크로는 다루지 않는다 (이 제품의 토스 결제수단은 카드·간편결제 결제창 하나다).
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { fail, type PaymentProvider, type PgPayment, type PgStatus, type ProviderResult, type WebhookParse } from "./provider";
import { getSecret } from "./secrets";

const API = "https://api.tosspayments.com";
/** 승인은 카드사 응답을 기다린다. 너무 일찍 끊으면 '결과 모름'이 늘어난다 */
const CONFIRM_TIMEOUT_MS = 30_000;
const TIMEOUT_MS = 15_000;
/** 웹훅 전송 시각 허용 오차 */
const WEBHOOK_SKEW_MS = 5 * 60_000;

/** 토스가 쓰는 결제창 주문번호 형식 */
export const TOSS_ORDER_ID_RE = /^[A-Za-z0-9_=-]{6,64}$/;

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const int = (v: unknown) => (typeof v === "number" && Number.isSafeInteger(v) ? v : NaN);
const date = (v: unknown) => {
  const d = typeof v === "string" ? new Date(v) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
};

const STATUS: Record<string, PgStatus> = {
  DONE: "done",
  CANCELED: "canceled",
  PARTIAL_CANCELED: "partial_canceled",
  READY: "pending",
  IN_PROGRESS: "pending",
  WAITING_FOR_DEPOSIT: "pending",
  ABORTED: "failed",
  EXPIRED: "failed",
};

/** 토스 Payment 객체 → 공통 모양. 꼭 있어야 할 값이 없으면 null */
export function toPgPayment(raw: unknown): PgPayment | null {
  if (!isObj(raw)) return null;
  const paymentKey = str(raw.paymentKey);
  const pgOrderId = str(raw.orderId);
  const status = STATUS[str(raw.status)];
  const totalAmount = int(raw.totalAmount);
  if (!paymentKey || !pgOrderId || !status || Number.isNaN(totalAmount)) return null;
  const balance = int(raw.balanceAmount);
  const cancels = (Array.isArray(raw.cancels) ? raw.cancels : [])
    .filter(isObj)
    // 끝난 취소만 센다 (해외 간편결제의 비동기 취소는 IN_PROGRESS 로 먼저 온다)
    .filter((c) => str(c.cancelStatus) === "DONE" || c.cancelStatus === undefined)
    .map((c) => ({ transactionKey: str(c.transactionKey), amount: int(c.cancelAmount), canceledAt: date(c.canceledAt), reason: str(c.cancelReason) }))
    .filter((c) => c.transactionKey && !Number.isNaN(c.amount) && c.amount > 0);
  return {
    paymentKey,
    pgOrderId,
    totalAmount,
    balanceAmount: Number.isNaN(balance) ? totalAmount - cancels.reduce((a, c) => a + c.amount, 0) : balance,
    status,
    method: str(raw.method) || null,
    approvedAt: date(raw.approvedAt),
    cancels,
    raw,
  };
}

type Call = { kind: "ok"; body: unknown } | { kind: "error"; status: number; code: string; message: string } | { kind: "unknown"; message: string };

async function call(method: "GET" | "POST", path: string, opts: { body?: Json; idempotencyKey?: string; timeoutMs?: number } = {}): Promise<Call> {
  const secretKey = await getSecret("pay.toss.secretKey");
  if (!secretKey) return { kind: "error", status: 0, code: "NO_SECRET_KEY", message: "결제 연동 키가 설정되지 않았습니다." };
  const headers: Record<string, string> = { Authorization: `Basic ${Buffer.from(`${secretKey}:`, "utf8").toString("base64")}` };
  if (opts.body) headers["Content-Type"] = "application/json";
  if (opts.idempotencyKey) headers["Idempotency-Key"] = opts.idempotencyKey.slice(0, 300);
  let res: Response;
  try {
    res = await fetch(`${API}${path}`, {
      method,
      headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(opts.timeoutMs ?? TIMEOUT_MS),
    });
  } catch (e) {
    return { kind: "unknown", message: e instanceof Error ? e.message : String(e) };
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    // 본문이 JSON 이 아니면 아래에서 상태 코드로 판단한다
  }
  if (res.ok) return body === null ? { kind: "unknown", message: `HTTP ${res.status} 응답 본문을 읽지 못함` } : { kind: "ok", body };
  const code = isObj(body) ? str(body.code) : "";
  const message = isObj(body) ? str(body.message) : "";
  // 5xx 와 '앞선 요청 처리 중'은 결과를 모른다 (처리됐을 수 있다)
  if (res.status >= 500 || code === "IDEMPOTENT_REQUEST_PROCESSING") return { kind: "unknown", message: `${res.status} ${code} ${message}`.trim() };
  return { kind: "error", status: res.status, code: code || `HTTP_${res.status}`, message: message || "결제 요청이 거절되었습니다." };
}

function paymentResult(c: Call): ProviderResult<{ payment: PgPayment }> {
  if (c.kind === "unknown") return fail("UNKNOWN", c.message, false);
  if (c.kind === "error") return fail(c.code, c.message, true);
  const payment = toPgPayment(c.body);
  // 성공 응답인데 읽을 수 없으면 '모름'으로 둔다 (승인됐을 수 있다)
  return payment ? { ok: true, payment } : fail("BAD_RESPONSE", "결제 응답을 해석하지 못했습니다.", false);
}

function lookupResult(c: Call): ProviderResult<{ payment: PgPayment | null }> {
  if (c.kind === "error" && (c.status === 404 || c.code === "NOT_FOUND_PAYMENT" || c.code === "NOT_FOUND_PAYMENT_SESSION")) return { ok: true, payment: null };
  return paymentResult(c);
}

const safeEqual = (a: Buffer, b: Buffer) => a.length === b.length && timingSafeEqual(a, b);

/**
 * 웹훅 서명 확인. header = tosspayments-webhook-signature 값 ("v1:…,v1:…").
 * 보안 키는 문자열 그대로와 hex 를 푼 바이트 두 가지로 해 본다 ([미확인] 위 설명 참고)
 */
export function verifyTossSignature(raw: string, transmissionTime: string, header: string, secret: string): boolean {
  if (!raw || !transmissionTime || !header || !secret) return false;
  const keys: Buffer[] = [Buffer.from(secret, "utf8")];
  if (/^([0-9a-fA-F]{2})+$/.test(secret)) keys.push(Buffer.from(secret, "hex"));
  const digests = keys.map((k) => createHmac("sha256", k).update(`${raw}:${transmissionTime}`, "utf8").digest());
  const given = header
    .split(",")
    .map((p) => p.trim())
    .filter((p) => p.startsWith("v1:"))
    .map((p) => Buffer.from(p.slice(3), "base64"))
    .filter((b) => b.length > 0);
  return given.some((g) => digests.some((d) => safeEqual(g, d) || safeEqual(g, Buffer.from(d.toString("hex"), "utf8"))));
}

/** 웹훅 본문 해석 (서명 확인은 parseWebhook 이 먼저 한다) */
export function readTossEvent(raw: string): { eventType: string; paymentKey: string | null; pgOrderId: string | null; payload: unknown } | null {
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isObj(payload)) return null;
  const data = isObj(payload.data) ? payload.data : {};
  // 가상계좌 입금 통보는 eventType 없이 orderId·secret 만 온다
  const eventType = str(payload.eventType) || (payload.secret !== undefined && payload.orderId !== undefined ? "DEPOSIT_CALLBACK" : "");
  if (!eventType) return null;
  const orderId = str(data.orderId) || str(payload.orderId);
  return { eventType, paymentKey: str(data.paymentKey) || null, pgOrderId: TOSS_ORDER_ID_RE.test(orderId) ? orderId : null, payload };
}

export const tossProvider: PaymentProvider = {
  id: "toss",
  label: "토스페이먼츠",
  manual: false,
  // start 는 config.ts 의 tossClientKey 가 필요해 index.ts 에서 붙인다 (설정을 읽는 쪽과 어댑터를 나눈다)
  async confirm(i) {
    return paymentResult(
      await call("POST", "/v1/payments/confirm", {
        body: { paymentKey: i.paymentKey, orderId: i.pgOrderId, amount: i.amount },
        idempotencyKey: i.idempotencyKey,
        timeoutMs: CONFIRM_TIMEOUT_MS,
      }),
    );
  },
  async lookup(pgOrderId) {
    if (!TOSS_ORDER_ID_RE.test(pgOrderId)) return { ok: true, payment: null };
    return lookupResult(await call("GET", `/v1/payments/orders/${encodeURIComponent(pgOrderId)}`));
  },
  async fetch(paymentKey) {
    return lookupResult(await call("GET", `/v1/payments/${encodeURIComponent(paymentKey)}`));
  },
  async cancel(i) {
    const body: Json = { cancelReason: (i.reason || "환불").slice(0, 200), cancelAmount: i.amount };
    if (i.taxFreeAmount > 0) body.taxFreeAmount = i.taxFreeAmount;
    const c = await call("POST", `/v1/payments/${encodeURIComponent(i.paymentKey)}/cancel`, { body, idempotencyKey: i.idempotencyKey, timeoutMs: CONFIRM_TIMEOUT_MS });
    const r = paymentResult(c);
    if (!r.ok) return r;
    // 방금 한 취소는 cancels 의 마지막 줄이다. 금액이 같은 줄을 뒤에서부터 찾는다
    const mine = [...r.payment.cancels].reverse().find((x) => x.amount === i.amount);
    if (!mine) return fail("BAD_RESPONSE", "취소 응답에서 취소 내역을 찾지 못했습니다.", false);
    return { ok: true, transactionKey: mine.transactionKey, canceledAt: mine.canceledAt ?? new Date() };
  },
  async parseWebhook(raw, headers): Promise<WebhookParse> {
    const secret = await getSecret("pay.toss.webhookSecret");
    if (secret) {
      const time = headers.get("tosspayments-webhook-transmission-time") ?? "";
      const signature = headers.get("tosspayments-webhook-signature") ?? "";
      if (!verifyTossSignature(raw, time, signature, secret)) return { ok: false, status: 401, reason: "서명 불일치" };
      const sent = new Date(time).getTime();
      if (!Number.isNaN(sent) && Math.abs(Date.now() - sent) > WEBHOOK_SKEW_MS) return { ok: false, status: 401, reason: "전송 시각이 5분 넘게 차이 남" };
    }
    const ev = readTossEvent(raw);
    if (!ev) return { ok: false, status: 400, reason: "본문을 해석하지 못함" };
    const p = isObj(ev.payload) ? ev.payload : {};
    // 고유 번호가 있는 이벤트는 그 값, 없으면 본문 해시 (다시 보낸 웹훅은 본문이 같다)
    const eventKey = str(p.eventId) || createHash("sha256").update(raw, "utf8").digest("hex");
    return { ok: true, eventKey, eventType: ev.eventType, paymentKey: ev.paymentKey, pgOrderId: ev.pgOrderId, payload: ev.payload };
  },
};
