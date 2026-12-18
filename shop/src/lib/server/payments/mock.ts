// 데모 결제 (설정 pay.demoMode)
//
// 실제 승인 없이 결제 흐름(결제창 → 승인 → 입금 → 부분 환불)을 끝까지 돌려 볼 수 있는 연습용 공급자다.
// 돈이 움직이지 않으므로 화면에는 언제나 '데모 결제' 띠가 보인다 (CardPayClient, 관리자 주문 상세).
// 바깥 서버가 없어서 '결제 기록'은 우리 payments 표가 곧 원장이다: 승인 요청이 오면 요청한 금액 그대로 승인한다.
// 금액 대조·중복 방지는 진짜 공급자와 똑같이 service.ts 가 한다.
import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import type { PaymentProvider, PgPayment } from "./provider";

const { payments, paymentCancels } = schema;

export const MOCK_METHOD = "데모 결제";
/** 데모 결제의 결제 키 (결제창에 넘긴 주문번호에서 만든다) */
export const mockPaymentKey = (pgOrderId: string) => `demo_${pgOrderId}`;

const short = (v: string) => createHash("sha256").update(v).digest("hex").slice(0, 24);

async function stored(paymentKey: string): Promise<PgPayment | null> {
  const [p] = await db
    .select()
    .from(payments)
    .where(and(eq(payments.provider, "mock"), eq(payments.paymentKey, paymentKey)));
  if (!p) return null;
  const cancels = await db
    .select()
    .from(paymentCancels)
    .where(and(eq(paymentCancels.paymentId, p.id), eq(paymentCancels.status, "done")));
  const cancelled = cancels.reduce((a, c) => a + c.amount, 0);
  return {
    paymentKey,
    pgOrderId: paymentKey.replace(/^demo_/, ""),
    totalAmount: p.amount,
    balanceAmount: p.amount - cancelled,
    status: cancelled === 0 ? "done" : cancelled >= p.amount ? "canceled" : "partial_canceled",
    method: MOCK_METHOD,
    approvedAt: p.approvedAt,
    cancels: cancels.map((c) => ({ transactionKey: c.pgCancelKey ?? `demo_cancel_${c.id}`, amount: c.amount, canceledAt: c.completedAt, reason: c.reason })),
    raw: { demo: true },
  };
}

export const mockProvider: PaymentProvider = {
  id: "mock",
  label: "데모 결제",
  manual: false,
  async start(i) {
    return { ok: true, client: { kind: "mock", pgOrderId: i.pgOrderId, amount: i.amount } };
  },
  async confirm(i) {
    if (i.paymentKey !== mockPaymentKey(i.pgOrderId)) return { ok: false, code: "INVALID_PAYMENT_KEY", message: "데모 결제 정보가 올바르지 않습니다.", definite: true };
    return {
      ok: true,
      payment: {
        paymentKey: i.paymentKey,
        pgOrderId: i.pgOrderId,
        totalAmount: i.amount,
        balanceAmount: i.amount,
        status: "done",
        method: MOCK_METHOD,
        approvedAt: new Date(),
        cancels: [],
        raw: { demo: true },
      },
    };
  },
  async lookup(pgOrderId) {
    return { ok: true, payment: await stored(mockPaymentKey(pgOrderId)) };
  },
  async fetch(paymentKey) {
    return { ok: true, payment: await stored(paymentKey) };
  },
  async cancel(i) {
    // 같은 요청 키에는 언제나 같은 취소 거래 키를 준다 (진짜 공급자의 멱등 처리와 같은 모양)
    return { ok: true, transactionKey: `demo_cancel_${short(i.idempotencyKey)}`, canceledAt: new Date() };
  },
};
