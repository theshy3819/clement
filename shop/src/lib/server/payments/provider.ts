// 결제 공급자 인터페이스
//
// 결제수단(orders.payment_method)과 공급자는 다르다: 'card' 수단은 설정에 따라 toss 또는 mock(데모 결제)이 맡는다.
// 공급자마다 이 파일의 PaymentProvider 를 구현하고 index.ts 에 등록한다. 주문·금액 규칙은 service.ts 한 곳에만 둔다
// (공급자 어댑터는 '바깥과 주고받는 일'만 한다: 결제창에 넘길 값, 승인·조회·취소 요청, 웹훅 해석).
//
// 금액 규칙 (service.ts 가 지킨다):
// - 결제창을 열 때 payment_attempts 에 금액을 남기고, 승인 요청·승인 결과가 그 금액과 한 푼이라도 다르면 승인하지 않는다.
// - 환불은 payment_cancels 에 한 건씩 남기고, 진행 중·완료 건의 합이 결제 금액을 넘지 않는다.
// - 웹훅 본문은 믿지 않는다. 공급자에게 다시 조회한 값으로만 처리한다.

/** bank 무통장입금 · mock 데모 결제 · toss 토스페이먼츠 · paygate 선택 어댑터 */
export type ProviderId = "bank" | "mock" | "toss" | "paygate";

export type PgStatus =
  /** 승인됨 (환불 없음) */
  | "done"
  /** 일부 환불됨 */
  | "partial_canceled"
  /** 전액 환불됨 */
  | "canceled"
  /** 결제 진행 중 (인증 전·승인 전) */
  | "pending"
  /** 실패·만료 */
  | "failed";

/** 공급자 쪽 환불 한 건 */
export type PgCancel = { transactionKey: string; amount: number; canceledAt: Date | null; reason: string };

/** 공급자가 알려 준 결제 한 건 (공급자마다 다른 모양을 이 모양으로 맞춘다) */
export type PgPayment = {
  paymentKey: string;
  /** 결제창에 넘긴 주문번호 (payment_attempts.pg_order_id) */
  pgOrderId: string;
  /** 승인 금액. 환불해도 바뀌지 않는다 */
  totalAmount: number;
  /** 아직 환불할 수 있는 금액 */
  balanceAmount: number;
  status: PgStatus;
  method: string | null;
  approvedAt: Date | null;
  cancels: PgCancel[];
  /** 공급자 응답 원문 (payments.raw 에 남긴다) */
  raw: unknown;
};

/**
 * 공급자 호출 실패.
 * definite: true = 공급자가 분명히 거절했다 (돈이 움직이지 않았다) · false = 결과를 모른다 (통신 오류·시간 초과. 처리됐을 수도 있다)
 */
export type ProviderFailure = { ok: false; code: string; message: string; definite: boolean };
export type ProviderResult<T> = ({ ok: true } & T) | ProviderFailure;

export const fail = (code: string, message: string, definite: boolean): ProviderFailure => ({ ok: false, code, message, definite });

/** 결제창을 여는 데 필요한 값 (브라우저로 내려간다. 비밀 값은 넣지 않는다) */
export type ClientStart =
  | {
      kind: "toss";
      clientKey: string;
      pgOrderId: string;
      amount: number;
      orderName: string;
      successUrl: string;
      failUrl: string;
      customerName: string;
      customerEmail: string | null;
      customerPhone: string | null;
    }
  /** 데모 결제: 화면 안의 연습용 결제창 */
  | { kind: "mock"; pgOrderId: string; amount: number };

export type StartInput = {
  pgOrderId: string;
  orderNo: string;
  amount: number;
  orderName: string;
  customerName: string;
  customerEmail: string | null;
  customerPhone: string | null;
  /** 우리 사이트 주소 (https://도메인) */
  origin: string;
  /** 주문 내역에서 결제하러 온 주문 (돌아올 주소에 표시를 남긴다) */
  fromList: boolean;
};

export type ConfirmInput = { paymentKey: string; pgOrderId: string; amount: number; idempotencyKey: string };
export type CancelInput = { paymentKey: string; amount: number; taxFreeAmount: number; reason: string; idempotencyKey: string };
export type CancelDone = {
  /** 공급자의 취소 거래 키. 공급자를 거치지 않은 환불(무통장 등)은 null */
  transactionKey: string | null;
  canceledAt: Date;
};

/** 웹훅 해석 결과 */
export type WebhookParse =
  /** 받아들이지 않는다 (서명 불일치 등). status 로 답한다 */
  | { ok: false; status: number; reason: string }
  | {
      ok: true;
      /** 중복 방지 키 (payment_events.event_key) */
      eventKey: string;
      eventType: string;
      /** 다시 조회할 결제 (둘 다 없으면 처리할 것이 없는 이벤트) */
      paymentKey: string | null;
      pgOrderId: string | null;
      payload: unknown;
    };

export interface PaymentProvider {
  id: ProviderId;
  /** 관리자 화면에 보이는 이름 */
  label: string;
  /** true = 결제창·환불 API 가 없다. 관리자가 직접 확인하고 직접 돌려준 뒤 기록만 남긴다 */
  manual: boolean;
  /** 결제창에 넘길 값 */
  start?(input: StartInput): Promise<ProviderResult<{ client: ClientStart }>>;
  /** 승인 요청. 같은 idempotencyKey 로 다시 보내도 한 번만 승인돼야 한다 */
  confirm?(input: ConfirmInput): Promise<ProviderResult<{ payment: PgPayment }>>;
  /** 결제창에 넘긴 주문번호로 조회. 결제 기록이 없으면 payment: null */
  lookup?(pgOrderId: string): Promise<ProviderResult<{ payment: PgPayment | null }>>;
  /** 결제 키로 조회 */
  fetch?(paymentKey: string): Promise<ProviderResult<{ payment: PgPayment | null }>>;
  /** 환불 (전액·부분). 같은 idempotencyKey 로 다시 보내도 한 번만 환불돼야 한다 */
  cancel(input: CancelInput): Promise<ProviderResult<CancelDone>>;
  /** 웹훅 서명 확인과 해석 */
  parseWebhook?(raw: string, headers: Headers): Promise<WebhookParse>;
}

/**
 * 승인 결과가 결제창을 연 기록과 맞는지. 맞으면 null, 아니면 까닭.
 * 하나라도 다르면 주문을 입금 처리하지 않는다 (service.ts 가 승인된 결제를 바로 취소한다).
 */
export function approvalMismatch(attempt: { pgOrderId: string; amount: number }, p: PgPayment): string | null {
  if (p.status !== "done") return `승인 상태가 아님 (${p.status})`;
  if (p.pgOrderId !== attempt.pgOrderId) return `주문번호 불일치 (결제창 ${attempt.pgOrderId} / 승인 ${p.pgOrderId})`;
  if (!Number.isSafeInteger(p.totalAmount) || p.totalAmount !== attempt.amount) return `승인 금액 불일치 (결제창 ${attempt.amount}원 / 승인 ${p.totalAmount}원)`;
  if (p.balanceAmount !== p.totalAmount) return `승인 직후인데 환불된 금액이 있음 (남은 금액 ${p.balanceAmount}원)`;
  return null;
}

/** 아직 환불할 수 있는 금액 = 결제 금액 − (진행 중 + 완료 환불). 실패한 환불은 세지 않는다 */
export function refundableAmount(paymentAmount: number, cancels: { amount: number; status: string }[]): number {
  const used = cancels.filter((c) => c.status === "pending" || c.status === "done").reduce((a, c) => a + c.amount, 0);
  return Math.max(0, paymentAmount - used);
}

/** 지금 결제창에 넣을 금액 (미수금. 없으면 주문 금액) */
export const payableAmount = (o: { misu: number; total: number }) => (o.misu > 0 ? o.misu : o.total);
