// 결제 흐름 (공급자와 주문 사이의 규칙은 전부 여기)
//
// 결제창 열기  startPayment     payment_attempts 에 '얼마로 열었는지' 남기고 공급자에 넘길 값을 만든다
// 승인         confirmPayment   요청 금액 = 결제창 금액 = 지금 받을 금액일 때만 공급자에 승인을 요청하고,
//                               승인 결과의 금액·주문번호가 다시 맞을 때만 주문을 입금 처리한다
// 뒤늦은 확인  reconcileOrder   승인 응답을 못 받은 결제(통신 오류)를 공급자 조회로 마무리한다 (결제 화면·cron)
// 환불         refundPayment    payment_cancels 에 한 건씩 남긴다. 진행 중 + 완료 합계가 결제 금액을 넘지 않는다
// 웹훅         handleWebhook    payment_events 로 중복을 거르고, 본문은 믿지 않고 공급자에 다시 조회해 반영한다
// 추가 결제    startExtraPayment 결제한 주문의 미수금을 받는 결제창 (추가 결제 요청, lib/server/payment-requests.ts).
//                               승인·조회·웹훅은 처음 결제와 같은 함수(confirmPayment · finalizeApproved)를 타고, 금액 규칙만 다르다:
//                               결제창 금액 = min(요청 금액, 지금 미수금). 승인되면 결제 기록이 한 줄 더 생기고 받은 금액이 그만큼 는다
//
// 승인은 됐는데 주문에 반영할 수 없으면(그 사이 품절·취소·금액 변경·금액 불일치) 바로 전액 취소한다.
// 그 취소마저 실패하면 주문에 '환불 필요'(결제 전 주문) 또는 '결제 확인 필요'를 남겨 관리자가 보게 한다.
//
// 잠금 순서: 주문 → 결제(payments) 순서로만 잡는다.
import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { db, schema, type Tx } from "@/lib/db";
import { canPayByCard, isCard, type OrderStatus } from "@/lib/shop-types";
import { invalidateCatalog } from "../catalog";
import { AppError, badRequest, conflict, notFound } from "../errors";
import { appendMemo, computeAmounts, depositOrder, lockOrder, recalcOrder } from "../order-flow";
import { isPaidOrder, requestDue, settlePaymentRequest } from "../payment-requests";
import { recordStatus, type Actor } from "../records";
import { getSettings } from "../settings";
import { stockShortage } from "../stock";
import { cardProviderId, methodAvailable } from "./config";
import { getProvider, isCheckoutProvider } from "./index";
import { approvalMismatch, fail, payableAmount, refundableAmount, type CancelDone, type ClientStart, type PgPayment, type ProviderResult } from "./provider";

const { orders, orderItems, payments, paymentAttempts, paymentCancels, paymentEvents, paymentRequests } = schema;
type Order = typeof orders.$inferSelect;
type Attempt = typeof paymentAttempts.$inferSelect;
type Payment = typeof payments.$inferSelect;

const SYSTEM: Actor = { type: "system" };
const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** 결제창을 연 뒤 이 시간이 지나도록 승인되지 않은 시도는 닫는다 (공급자의 인증 유효 시간보다 넉넉하게) */
const ATTEMPT_TTL_MS = 30 * 60_000;

// ---------------------------------------------------------------- 결제창 열기

/**
 * 결제창을 연다: 결제 시도를 남기고 공급자에 넘길 값을 돌려준다.
 * 앞서 열어 둔 결제창(시도)은 닫는다 — 닫힌 시도로 승인 요청이 와도 승인하지 않는다 (한 주문에 결제가 두 번 나가지 않게).
 */
export async function startPayment(orderId: number, opts: { origin: string; fromList: boolean }): Promise<ClientStart> {
  const { pay } = await getSettings();
  // 트랜잭션 밖에서 읽는다 (비밀 키 조회는 다른 연결을 쓴다. 연결이 하나뿐인 개발 DB 에서 서로 기다리지 않게)
  const cardReady = await methodAvailable("card", pay);
  const made = await db.transaction(async (tx) => {
    const order = await lockOrder(tx, { id: orderId });
    if (order.paymentMethod !== "card") throw badRequest("카드결제 주문이 아닙니다.");
    if (!canPayByCard(order)) throw conflict("NOT_PAYABLE", "결제할 수 없는 주문입니다. 주문 내역을 확인해 주세요.");
    if (!cardReady) throw conflict("PAY_NOT_READY", "지금은 카드결제를 받을 수 없습니다. 다른 결제수단을 선택해 주세요.");
    const providerId = cardProviderId(pay);
    const amount = payableAmount(order);
    await tx
      .update(paymentAttempts)
      .set({ status: "cancelled", error: "새 결제창을 열어 닫음", updatedAt: new Date() })
      .where(and(eq(paymentAttempts.orderId, order.id), eq(paymentAttempts.status, "ready")));
    const [{ n }] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(paymentAttempts)
      .where(eq(paymentAttempts.orderId, order.id));
    // 공급자에 넘기는 주문번호는 시도마다 새로 만든다 (같은 번호로 두 번 결제되지 않는다)
    const pgOrderId = `${order.orderNo}-${String(Number(n) + 1).padStart(2, "0")}`;
    const [attempt] = await tx.insert(paymentAttempts).values({ orderId: order.id, provider: providerId, method: order.paymentMethod, pgOrderId, amount }).returning();
    if (order.paymentProvider !== providerId) await tx.update(orders).set({ paymentProvider: providerId }).where(eq(orders.id, order.id));
    const items = await tx
      .select({ name: orderItems.productName })
      .from(orderItems)
      .where(and(eq(orderItems.orderId, order.id), sql`${orderItems.exchangeRole} is distinct from 'old'`))
      .orderBy(asc(orderItems.id));
    const orderName = items.length > 1 ? `${items[0].name} 외 ${items.length - 1}건` : (items[0]?.name ?? order.orderNo);
    return { order, attempt, orderName };
  });
  const provider = getProvider(made.attempt.provider);
  const started = provider.start
    ? await provider
        .start({
          pgOrderId: made.attempt.pgOrderId,
          orderNo: made.order.orderNo,
          amount: made.attempt.amount,
          orderName: made.orderName,
          customerName: made.order.ordererName,
          customerEmail: made.order.ordererEmail,
          customerPhone: made.order.ordererPhone,
          origin: opts.origin,
          fromList: opts.fromList,
        })
        .catch((e) => fail("START_FAILED", errText(e), true))
    : fail("NO_CHECKOUT", "결제창이 없는 결제수단입니다.", true);
  if (!started.ok) {
    await closeAttempt(made.attempt.id, "failed", `결제창 열기 실패: ${started.message}`);
    throw conflict("PAY_START_FAILED", "결제창을 열지 못했습니다. 잠시 뒤 다시 시도해 주세요.");
  }
  return started.client;
}

export type ExtraStart =
  | { state: "start"; client: ClientStart }
  /** 더 받을 금액이 없어 요청이 닫혔다 (결제창을 열지 않는다) */
  | { state: "closed" };

/**
 * 추가 결제 요청의 결제창을 연다. 금액은 서버가 정한다: min(요청 금액, 지금 미수금).
 * 미수금이 그 사이 없어졌으면 요청을 닫고 closed 를 돌려준다. 앞서 열어 둔 결제창은 닫는다 (startPayment 와 같다).
 */
export async function startExtraPayment(requestId: number, opts: { origin: string }): Promise<ExtraStart> {
  const { pay } = await getSettings();
  const cardReady = await methodAvailable("card", pay);
  const [req0] = await db.select({ orderId: paymentRequests.orderId }).from(paymentRequests).where(eq(paymentRequests.id, requestId));
  if (!req0) throw notFound("추가 결제 요청");
  const made = await db.transaction(async (tx) => {
    const order = await lockOrder(tx, { id: req0.orderId });
    const { misu } = await computeAmounts(tx, order);
    const request = await settlePaymentRequest(tx, order, misu);
    if (!request || request.id !== requestId) return null;
    if (order.refundNeeded || order.payIssue) throw conflict("NOT_PAYABLE", "지금은 결제할 수 없는 주문입니다. 고객센터로 문의해 주세요.");
    if (!cardReady) throw conflict("PAY_NOT_READY", "지금은 카드결제를 받을 수 없습니다. 다른 방법으로 결제해 주세요.");
    const providerId = cardProviderId(pay);
    const amount = requestDue(request, misu);
    await tx
      .update(paymentAttempts)
      .set({ status: "cancelled", error: "새 결제창을 열어 닫음", updatedAt: new Date() })
      .where(and(eq(paymentAttempts.orderId, order.id), eq(paymentAttempts.status, "ready")));
    const [{ n }] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(paymentAttempts)
      .where(eq(paymentAttempts.orderId, order.id));
    const pgOrderId = `${order.orderNo}-${String(Number(n) + 1).padStart(2, "0")}`;
    const [attempt] = await tx.insert(paymentAttempts).values({ orderId: order.id, provider: providerId, method: "card", pgOrderId, amount, paymentRequestId: request.id }).returning();
    return { order, attempt };
  });
  if (!made) return { state: "closed" };
  const provider = getProvider(made.attempt.provider);
  const started = provider.start
    ? await provider
        .start({
          pgOrderId: made.attempt.pgOrderId,
          orderNo: made.order.orderNo,
          amount: made.attempt.amount,
          orderName: `추가 결제 (주문 ${made.order.orderNo})`,
          customerName: made.order.ordererName,
          customerEmail: made.order.ordererEmail,
          customerPhone: made.order.ordererPhone,
          origin: opts.origin,
          fromList: true,
        })
        .catch((e) => fail("START_FAILED", errText(e), true))
    : fail("NO_CHECKOUT", "결제창이 없는 결제수단입니다.", true);
  if (!started.ok) {
    await closeAttempt(made.attempt.id, "failed", `결제창 열기 실패: ${started.message}`);
    throw conflict("PAY_START_FAILED", "결제창을 열지 못했습니다. 잠시 뒤 다시 시도해 주세요.");
  }
  return { state: "start", client: started.client };
}

/** 아직 열려 있는(ready) 시도만 닫는다 */
async function closeAttempt(id: number, status: "failed" | "expired" | "cancelled", error: string) {
  await db
    .update(paymentAttempts)
    .set({ status, error: error.slice(0, 500), updatedAt: new Date() })
    .where(and(eq(paymentAttempts.id, id), eq(paymentAttempts.status, "ready")));
}

// ---------------------------------------------------------------- 승인

export type ConfirmOutcome =
  /** 승인되어 주문을 입금 처리했다 (이미 처리된 요청을 다시 보낸 경우 포함) */
  | { state: "paid"; orderNo: string }
  /** 승인하지 않았다. 돈은 나가지 않았다 */
  | { state: "rejected"; orderNo: string | null; code: string; message: string }
  /** 승인됐지만 주문에 반영할 수 없어 바로 전액 취소했다 */
  | { state: "voided"; orderNo: string; message: string }
  /** 승인됐고 주문에 반영하지 못했는데 취소도 하지 못했다. 관리자가 확인한다 */
  | { state: "review"; orderNo: string; message: string }
  /** 승인 여부를 모른다 (통신 오류). 조회·웹훅으로 마무리된다 */
  | { state: "unknown"; orderNo: string; message: string };

const MSG = {
  noAttempt: "결제 요청을 찾을 수 없습니다. 결제를 다시 시도해 주세요.",
  closed: "이미 닫힌 결제 요청입니다. 결제를 다시 시도해 주세요.",
  amount: "결제 금액이 주문 금액과 달라 결제를 진행하지 않았습니다. 결제를 다시 시도해 주세요.",
  changed: "주문 내용이 바뀌어 결제를 진행하지 않았습니다. 주문 내역을 확인해 주세요.",
  stock: "그 사이 품절된 상품이 있어 결제를 진행하지 않았습니다. 결제 금액은 청구되지 않습니다.",
  voided: "결제를 주문에 반영할 수 없어 승인된 결제를 바로 취소했습니다. 결제 금액은 청구되지 않습니다. 주문 내역을 확인해 주세요.",
  review: "결제는 승인됐지만 주문에 반영하지 못했습니다. 다시 결제하지 마시고 잠시 기다려 주세요. 고객센터에서 확인 후 연락드리겠습니다.",
  unknown: "결제 결과를 아직 확인하지 못했습니다. 다시 결제하지 마시고 잠시 뒤 다시 확인해 주세요.",
};

/** 이 주문에 이 금액의 결제를 지금 반영할 수 없는 까닭 (없으면 null) */
function orderBlocker(order: Order, amount: number): string | null {
  if (order.status !== "pending_payment") return `주문이 결제 대기 상태가 아님 (${order.status})`;
  if (!isCard(order.paymentMethod)) return "카드결제 주문이 아님 (결제수단이 바뀜)";
  if (order.receiptPrice > 0 || order.cancelPrice > 0) return "이미 받은 금액 또는 취소 금액이 있는 주문";
  if (order.refundNeeded) return "'환불 필요' 표시가 있는 주문";
  if (order.payIssue) return "'결제 확인 필요' 표시가 있는 주문";
  if (payableAmount(order) !== amount) return `받을 금액이 바뀜 (결제창 ${won(amount)} / 지금 ${won(payableAmount(order))})`;
  return null;
}

/**
 * 추가 결제(추가 결제 요청으로 연 결제창)를 지금 반영할 수 없는 까닭 (없으면 null).
 * 요청이 열려 있고, 결제를 마친 주문이며, 결제창 금액 = min(요청 금액, 지금 미수금) 이어야 한다
 */
async function extraBlocker(conn: Tx | typeof db, order: Order, attempt: Attempt): Promise<Blocker | null> {
  const [request] = await conn.select().from(paymentRequests).where(eq(paymentRequests.id, attempt.paymentRequestId!));
  if (!request || request.orderId !== order.id) return { reason: "추가 결제 요청을 찾을 수 없음", amountChanged: false };
  if (request.status !== "open") return { reason: `추가 결제 요청이 닫힘 (${request.status})`, amountChanged: false };
  if (!isPaidOrder(order)) return { reason: `추가 결제를 받을 수 없는 주문 상태 (${order.status})`, amountChanged: false };
  if (order.refundNeeded) return { reason: "'환불 필요' 표시가 있는 주문", amountChanged: false };
  if (order.payIssue) return { reason: "'결제 확인 필요' 표시가 있는 주문", amountChanged: false };
  const { misu } = await computeAmounts(conn, order);
  const due = requestDue(request, misu);
  if (due !== attempt.amount) return { reason: `받을 금액이 바뀜 (결제창 ${won(attempt.amount)} / 지금 ${won(Math.max(0, due))})`, amountChanged: true };
  return null;
}

type Blocker = { reason: string; amountChanged: boolean };

/** 이 결제 시도를 지금 주문에 반영할 수 없는 까닭: 처음 결제는 orderBlocker, 추가 결제는 extraBlocker */
async function attemptBlocker(conn: Tx | typeof db, order: Order, attempt: Attempt): Promise<Blocker | null> {
  if (attempt.paymentRequestId != null) return extraBlocker(conn, order, attempt);
  const reason = orderBlocker(order, attempt.amount);
  return reason ? { reason, amountChanged: order.status === "pending_payment" && payableAmount(order) !== attempt.amount } : null;
}

/**
 * 승인된 추가 결제를 주문에 반영한다 (주문을 잠근 트랜잭션 안. 반영할 수 있는지는 부르는 쪽이 extraBlocker 로 먼저 본다).
 * 받은 금액을 승인 금액만큼 늘리고, 결제 기록을 한 줄 더 남기고(환불은 이 줄을 대상으로 한다), 요청을 '결제됨'으로 닫는다
 */
async function applyExtraPayment(tx: Tx, order: Order, attempt: Attempt, pg: PgPayment) {
  await tx
    .update(orders)
    .set({ receiptPrice: order.receiptPrice + pg.totalAmount })
    .where(eq(orders.id, order.id));
  await tx.insert(payments).values({
    orderId: order.id,
    provider: attempt.provider,
    paymentKey: pg.paymentKey,
    paymentAttemptId: attempt.id,
    method: pg.method ?? attempt.method,
    amount: pg.totalAmount,
    status: "DONE",
    approvedAt: pg.approvedAt ?? new Date(),
    raw: pg.raw ?? null,
  });
  await tx
    .update(paymentRequests)
    .set({ status: "paid", paidAt: new Date(), paidAmount: pg.totalAmount })
    .where(and(eq(paymentRequests.id, attempt.paymentRequestId!), eq(paymentRequests.status, "open")));
  await recalcOrder(tx, order.id);
  await recordStatus(tx, [{ orderId: order.id, from: order.status as OrderStatus }], order.status as OrderStatus, SYSTEM, `추가 결제 ${won(pg.totalAmount)} 승인 (${getProvider(attempt.provider).label})`);
}

/**
 * 승인 요청 (결제창에서 돌아왔을 때). 금액이 하나라도 맞지 않으면 승인하지 않는다:
 * 요청 금액 ≠ 결제창을 연 금액, 결제창 금액 ≠ 지금 받을 금액, 승인 결과 금액 ≠ 결제창 금액.
 */
export async function confirmPayment(input: { provider: string; pgOrderId: string; paymentKey: string; amount: number }): Promise<ConfirmOutcome> {
  const [attempt] = await db
    .select()
    .from(paymentAttempts)
    .where(and(eq(paymentAttempts.pgOrderId, input.pgOrderId), eq(paymentAttempts.provider, input.provider)));
  if (!attempt || !isCheckoutProvider(attempt.provider)) return { state: "rejected", orderNo: null, code: "NO_ATTEMPT", message: MSG.noAttempt };
  const [order] = await db.select().from(orders).where(eq(orders.id, attempt.orderId));
  if (!order) return { state: "rejected", orderNo: null, code: "NO_ATTEMPT", message: MSG.noAttempt };
  const orderNo = order.orderNo;
  if (attempt.status === "approved") return { state: "paid", orderNo };
  if (attempt.status !== "ready") return { state: "rejected", orderNo, code: "ATTEMPT_CLOSED", message: MSG.closed };
  if (!input.paymentKey || input.paymentKey.length > 200) return { state: "rejected", orderNo, code: "BAD_REQUEST", message: MSG.noAttempt };
  // 데모 결제는 설정이 켜져 있는 동안에만 승인한다 (끈 뒤에 남은 연습용 결제창으로 주문이 결제 완료가 되지 않게)
  if (attempt.provider === "mock" && !(await getSettings()).pay.demoMode) {
    await closeAttempt(attempt.id, "failed", "데모 결제가 꺼짐");
    return { state: "rejected", orderNo, code: "DEMO_OFF", message: "데모 결제가 꺼져 있습니다. 결제를 다시 시도해 주세요." };
  }

  // 1) 요청 금액 = 결제창을 연 금액 (주소의 amount 를 고쳐 보낸 요청은 여기서 끝난다)
  if (!Number.isSafeInteger(input.amount) || input.amount !== attempt.amount) {
    await closeAttempt(attempt.id, "failed", `금액 불일치: 요청 ${input.amount} / 결제창 ${attempt.amount}`);
    return { state: "rejected", orderNo, code: "AMOUNT_MISMATCH", message: MSG.amount };
  }
  // 2) 결제창 금액 = 지금 받을 금액, 주문이 아직 결제를 기다리는 중
  const blocker = await attemptBlocker(db, order, attempt);
  if (blocker) {
    await closeAttempt(attempt.id, "failed", blocker.reason);
    const mismatch = blocker.amountChanged;
    return { state: "rejected", orderNo, code: mismatch ? "AMOUNT_MISMATCH" : "ORDER_CHANGED", message: mismatch ? MSG.amount : MSG.changed };
  }
  // 3) 승인 전에 재고를 본다 (승인 뒤에 알면 취소해야 한다). 추가 결제는 이미 결제를 마친 주문이라 재고를 다시 따지지 않는다
  if (attempt.paymentRequestId == null && (await stockShortage(db, order.id)).length) {
    await closeAttempt(attempt.id, "failed", "승인 전 재고 부족");
    return { state: "rejected", orderNo, code: "STOCK_SHORT", message: MSG.stock };
  }

  const provider = getProvider(attempt.provider);
  if (!provider.confirm) return { state: "rejected", orderNo, code: "NO_CHECKOUT", message: MSG.noAttempt };
  let res: ProviderResult<{ payment: PgPayment }> = await provider
    .confirm({ paymentKey: input.paymentKey, pgOrderId: attempt.pgOrderId, amount: attempt.amount, idempotencyKey: `confirm:${attempt.pgOrderId}` })
    .catch((e) => fail("UNKNOWN", errText(e), false));
  if (!res.ok) {
    const failure = res;
    // 분명한 거절(카드 한도 등)은 여기서 끝. '이미 처리됨'과 결과를 모르는 경우는 조회로 확인한다
    if (failure.definite && failure.code !== "ALREADY_PROCESSED_PAYMENT") {
      await closeAttempt(attempt.id, "failed", `${failure.code}: ${failure.message}`);
      return { state: "rejected", orderNo, code: failure.code, message: failure.message || "결제가 승인되지 않았습니다." };
    }
    const seen = provider.lookup ? await provider.lookup(attempt.pgOrderId).catch(() => null) : null;
    if (seen?.ok && seen.payment && seen.payment.status !== "pending" && seen.payment.status !== "failed") res = { ok: true, payment: seen.payment };
    else return { state: "unknown", orderNo, message: MSG.unknown };
  }
  try {
    return await finalizeApproved(attempt.id, res.payment);
  } catch (e) {
    // 승인은 됐는데 반영 중 오류: 시도는 열어 둔다. 조회(reconcileOrder)·웹훅이 다시 마무리한다
    console.error(`[payments] 승인 반영 실패 ${attempt.pgOrderId}: ${errText(e)}`);
    return { state: "unknown", orderNo, message: MSG.unknown };
  }
}

/**
 * 공급자가 승인했다고 알려 준 결제를 주문에 반영한다 (승인 응답·조회·웹훅 어느 경로로 와도 같은 함수).
 * 주문 잠금 아래에서 금액·주문 상태·재고를 다시 보고, 반영할 수 없으면 승인된 결제를 취소한다.
 * 여러 번 불러도 한 번만 반영된다.
 */
async function finalizeApproved(attemptId: number, pg: PgPayment): Promise<ConfirmOutcome> {
  const [a0] = await db.select().from(paymentAttempts).where(eq(paymentAttempts.id, attemptId));
  if (!a0) throw notFound("결제 요청");
  type Step = { kind: "paid" } | { kind: "recorded" } | { kind: "void"; reason: string; stock?: boolean };
  let orderNo = "";
  let step: Step;
  try {
    step = await db.transaction(async (tx): Promise<Step> => {
      const order = await lockOrder(tx, { id: a0.orderId });
      orderNo = order.orderNo;
      const [attempt] = await tx.select().from(paymentAttempts).where(eq(paymentAttempts.id, attemptId));
      if (attempt.status === "approved") return { kind: "paid" };
      const [dup] = await tx
        .select({ id: payments.id })
        .from(payments)
        .where(and(eq(payments.provider, attempt.provider), eq(payments.paymentKey, pg.paymentKey)));
      if (dup) return { kind: "recorded" };
      const reason = approvalMismatch(attempt, pg) ?? (await attemptBlocker(tx, order, attempt))?.reason;
      if (reason) return { kind: "void", reason };
      if (attempt.paymentRequestId != null) {
        // 추가 결제: 받은 금액을 늘리고 결제 기록을 한 줄 더 남긴다 (주문 상태는 그대로)
        await applyExtraPayment(tx, order, attempt, pg);
        await tx.update(paymentAttempts).set({ status: "approved", error: null, updatedAt: new Date() }).where(eq(paymentAttempts.id, attempt.id));
        return { kind: "paid" };
      }
      // 재고는 depositOrder 가 재고 잠금 아래에서 다시 따진다 (부족하면 STOCK_SHORT 를 던진다)
      await depositOrder(tx, order, SYSTEM, `카드 결제 승인 (${getProvider(attempt.provider).label})`, undefined, {
        provider: attempt.provider,
        paymentKey: pg.paymentKey,
        attemptId: attempt.id,
        amount: pg.totalAmount,
        method: pg.method,
        approvedAt: pg.approvedAt,
        raw: pg.raw,
      });
      await tx.update(paymentAttempts).set({ status: "approved", error: null, updatedAt: new Date() }).where(eq(paymentAttempts.id, attempt.id));
      return { kind: "paid" };
    });
  } catch (e) {
    // 주문 규칙이 막은 경우만 '반영 불가'로 본다. 그 밖의 오류(DB 등)는 위로 올려 다시 시도하게 한다
    if (!(e instanceof AppError)) throw e;
    step = { kind: "void", reason: e.message, stock: e.code === "STOCK_SHORT" };
  }
  if (step.kind === "paid") {
    invalidateCatalog();
    return { state: "paid", orderNo };
  }
  if (step.kind === "recorded") {
    // 다른 요청이 이미 이 결제를 기록했다 (같은 승인이 리다이렉트와 웹훅으로 겹쳐 옴)
    const [a] = await db.select({ status: paymentAttempts.status }).from(paymentAttempts).where(eq(paymentAttempts.id, attemptId));
    if (a?.status === "approved") return { state: "paid", orderNo };
    const [p] = await db
      .select({ amount: payments.amount, cancelled: payments.cancelledAmount })
      .from(payments)
      .where(and(eq(payments.provider, a0.provider), eq(payments.paymentKey, pg.paymentKey)));
    return p && p.cancelled >= p.amount ? { state: "voided", orderNo, message: MSG.voided } : { state: "review", orderNo, message: MSG.review };
  }
  return voidApproved(a0, orderNo, pg, step.reason, step.stock === true);
}

/** 주문에 반영할 수 없는 승인 결제를 전액 취소한다. 취소하지 못하면 주문에 표시를 남긴다 */
async function voidApproved(attempt: Attempt, orderNo: string, pg: PgPayment, reason: string, stock: boolean): Promise<ConfirmOutcome> {
  if (pg.status !== "done" && pg.status !== "partial_canceled") {
    await closeAttempt(attempt.id, "failed", reason);
    return { state: "rejected", orderNo, code: "NOT_APPROVED", message: MSG.changed };
  }
  // 결제 기록을 남긴다 (환불 기록의 부모). 시도를 failed 로 두어 '주문에 반영하지 않은 결제'임을 표시한다
  await db.transaction(async (tx) => {
    await tx
      .insert(payments)
      .values({
        orderId: attempt.orderId,
        provider: attempt.provider,
        paymentKey: pg.paymentKey,
        paymentAttemptId: attempt.id,
        method: pg.method ?? attempt.method,
        amount: pg.totalAmount,
        status: "DONE",
        approvedAt: pg.approvedAt ?? new Date(),
        raw: pg.raw ?? null,
      })
      .onConflictDoNothing();
    await tx
      .update(paymentAttempts)
      .set({ status: "failed", error: `주문에 반영하지 않음: ${reason}`.slice(0, 500), updatedAt: new Date() })
      .where(and(eq(paymentAttempts.id, attempt.id), ne(paymentAttempts.status, "approved")));
  });
  const [payment] = await db
    .select()
    .from(payments)
    .where(and(eq(payments.provider, attempt.provider), eq(payments.paymentKey, pg.paymentKey)));
  let cancelled = false;
  let cancelError = "";
  try {
    const left = payment.amount - payment.cancelledAmount;
    if (left > 0) {
      const out = await refundPayment({ paymentId: payment.id, amount: left, reason: `자동 취소: ${reason}`.slice(0, 200), idempotencyKey: `void:${attempt.pgOrderId}`, adminId: null });
      cancelled = out.state === "done";
      if (!cancelled) cancelError = "결제사 응답을 받지 못함";
    } else cancelled = true;
  } catch (e) {
    cancelError = errText(e);
  }
  await db.transaction(async (tx) => {
    const order = await lockOrder(tx, { id: attempt.orderId });
    if (cancelled) {
      await tx
        .update(orders)
        .set({ adminMemo: appendMemo(order.adminMemo, `[결제 자동 취소] 승인된 결제 ${won(pg.totalAmount)}을 주문에 반영하지 못해 바로 취소함 — ${reason}`) })
        .where(eq(orders.id, order.id));
      return;
    }
    const note = `승인된 결제 ${won(pg.totalAmount)}을 주문에 반영하지 못했고 자동 취소도 하지 못함 (${cancelError}) — ${reason}. 주문 상세의 '환불'에서 결제를 취소하세요`;
    // 결제 전 주문은 '환불 필요'(환불 뒤 주문 취소까지 이어진다), 그 밖의 주문은 '결제 확인 필요'
    await tx
      .update(orders)
      .set(
        order.status === "pending_payment"
          ? { refundNeeded: true, adminMemo: appendMemo(order.adminMemo, `[환불 필요] ${note}`) }
          : { payIssue: order.payIssue ?? note, adminMemo: appendMemo(order.adminMemo, `[결제 확인 필요] ${note}`) },
      )
      .where(eq(orders.id, order.id));
  });
  return cancelled ? { state: "voided", orderNo, message: stock ? MSG.stock.replace("진행하지 않았습니다", "취소했습니다") : MSG.voided } : { state: "review", orderNo, message: MSG.review };
}

// ---------------------------------------------------------------- 뒤늦은 확인

/**
 * 열려 있는 결제 시도를 공급자에 조회해 마무리한다 (승인 응답을 받지 못한 결제, 브라우저가 돌아오지 못한 결제).
 * 반환: paid 입금 처리됨 · unpaid 결제된 것 없음 · unknown 조회하지 못함 · review 승인됐지만 반영·취소 모두 실패
 */
export async function reconcileOrder(orderId: number): Promise<"paid" | "unpaid" | "unknown" | "review"> {
  const open = await db
    .select()
    .from(paymentAttempts)
    .where(and(eq(paymentAttempts.orderId, orderId), eq(paymentAttempts.status, "ready")))
    .orderBy(desc(paymentAttempts.id))
    .limit(3);
  let unknown = false;
  for (const a of open) {
    const provider = getProvider(a.provider);
    if (!provider.lookup) continue;
    const seen = await provider.lookup(a.pgOrderId).catch((e) => fail("UNKNOWN", errText(e), false));
    if (!seen.ok) {
      unknown = true;
      continue;
    }
    const p = seen.payment;
    if (p && p.status !== "pending" && p.status !== "failed") {
      const out = await finalizeApproved(a.id, p);
      if (out.state === "paid") return "paid";
      if (out.state === "review") return "review";
      continue;
    }
    if (p?.status === "failed") await closeAttempt(a.id, "failed", "결제사에서 실패·만료된 결제");
    else if (Date.now() - a.createdAt.getTime() > ATTEMPT_TTL_MS) await closeAttempt(a.id, "expired", "결제창을 연 뒤 승인되지 않음");
  }
  return unknown ? "unknown" : "unpaid";
}

/** 결제창에 넘긴 주문번호 → 우리 주문번호 (결제창에서 돌아온 고객을 결제 화면으로 보낼 때) */
export async function orderNoOfAttempt(provider: string, pgOrderId: string): Promise<string | null> {
  const [row] = await db
    .select({ orderNo: orders.orderNo })
    .from(paymentAttempts)
    .innerJoin(orders, eq(orders.id, paymentAttempts.orderId))
    .where(and(eq(paymentAttempts.pgOrderId, pgOrderId), eq(paymentAttempts.provider, provider)));
  return row?.orderNo ?? null;
}

/** 추가 결제 요청으로 연 결제창이면 그 요청의 토큰 (결제창에서 돌아온 고객을 추가 결제 화면으로 보낼 때). 처음 결제면 null */
export async function extraTokenOfAttempt(provider: string, pgOrderId: string): Promise<string | null> {
  const [row] = await db
    .select({ token: paymentRequests.token })
    .from(paymentAttempts)
    .innerJoin(paymentRequests, eq(paymentRequests.id, paymentAttempts.paymentRequestId))
    .where(and(eq(paymentAttempts.pgOrderId, pgOrderId), eq(paymentAttempts.provider, provider)));
  return row?.token ?? null;
}

/** 결제창을 연 적이 있는 주문인지 (결제 화면이 들어오자마자 결제 여부를 물을지 정한다) */
export async function hasOpenAttempt(orderId: number) {
  const [a] = await db
    .select({ id: paymentAttempts.id })
    .from(paymentAttempts)
    .where(and(eq(paymentAttempts.orderId, orderId), eq(paymentAttempts.status, "ready")))
    .limit(1);
  return !!a;
}

// ---------------------------------------------------------------- 환불

export type RefundInput = {
  paymentId: number;
  amount: number;
  taxFreeAmount?: number;
  reason: string;
  /** 같은 환불을 두 번 처리하지 않게 하는 키 (요청한 쪽이 만든다). 같은 키로 다시 보내면 처음 결과를 돌려준다 */
  idempotencyKey: string;
  adminId: number | null;
};
export type RefundOutcome =
  | { state: "done"; cancelId: number; amount: number }
  /** 결제사에 요청했지만 결과를 모른다. 같은 키로 다시 요청하면 이어서 확인한다 */
  | { state: "pending"; cancelId: number; message: string };

/** 주문에 반영된 결제인지 (승인은 됐지만 주문에 반영하지 못한 결제의 환불은 주문 금액을 건드리지 않는다) */
async function isApplied(tx: Tx, payment: Payment) {
  if (payment.paymentAttemptId == null) return true;
  const [a] = await tx.select({ status: paymentAttempts.status }).from(paymentAttempts).where(eq(paymentAttempts.id, payment.paymentAttemptId));
  return a?.status === "approved";
}

/** 환불 한 건을 결제·주문 금액에 반영한다 (결제 줄은 잠근 채로 들어온다) */
async function applyCancel(tx: Tx, order: Order, payment: Payment, amount: number, at: Date, actor: Actor, note: string) {
  const next = payment.cancelledAmount + amount;
  if (next > payment.amount) throw conflict("REFUND_TOO_MUCH", `환불 합계(${won(next)})가 결제 금액(${won(payment.amount)})을 넘습니다.`);
  await tx
    .update(payments)
    .set({ cancelledAmount: next, cancelledAt: at, status: next === payment.amount ? "CANCELED" : "PARTIAL_CANCELED" })
    .where(eq(payments.id, payment.id));
  if (!(await isApplied(tx, payment))) return;
  await tx
    .update(orders)
    .set({ refundPrice: order.refundPrice + amount })
    .where(eq(orders.id, order.id));
  await recalcOrder(tx, order.id);
  await recordStatus(tx, [{ orderId: order.id, from: order.status as OrderStatus }], order.status as OrderStatus, actor, note);
}

/**
 * 환불 (전액·부분). 한 번에 한 줄을 payment_cancels 에 남긴다.
 * 1) 결제 줄을 잠그고 '진행 중 + 완료' 합계가 결제 금액을 넘지 않는지 본 뒤 pending 줄을 넣는다
 * 2) 공급자에 같은 키로 취소를 요청한다 (다시 보내도 한 번만 취소된다)
 * 3) 결과를 반영한다: 성공 → done + 결제·주문 금액, 거절 → failed, 모름 → pending 으로 남겨 합계에 계속 잡아 둔다
 */
export async function refundPayment(input: RefundInput): Promise<RefundOutcome> {
  const amount = input.amount;
  const taxFree = input.taxFreeAmount ?? 0;
  const key = input.idempotencyKey.trim();
  if (!Number.isSafeInteger(amount) || amount <= 0) throw badRequest("환불 금액을 확인해 주세요.");
  if (!Number.isSafeInteger(taxFree) || taxFree < 0 || taxFree > amount) throw badRequest("비과세 금액을 확인해 주세요.");
  if (key.length < 8 || key.length > 200) throw badRequest("환불 요청 키가 올바르지 않습니다.");

  const { payment, cancel } = await db.transaction(async (tx) => {
    const [p] = await tx.select().from(payments).where(eq(payments.id, input.paymentId)).for("update");
    if (!p) throw notFound("결제 기록");
    const [same] = await tx.select().from(paymentCancels).where(eq(paymentCancels.idempotencyKey, key));
    if (same) {
      if (same.paymentId !== p.id || same.amount !== amount) {
        throw conflict("IDEMPOTENCY_MISMATCH", "같은 요청 키로 다른 환불을 요청했습니다. 화면을 새로고침한 뒤 다시 시도해 주세요.");
      }
      return { payment: p, cancel: same };
    }
    if (p.status !== "DONE" && p.status !== "PARTIAL_CANCELED") throw conflict("NOT_REFUNDABLE", "환불할 수 없는 결제입니다.");
    const rows = await tx.select({ amount: paymentCancels.amount, status: paymentCancels.status }).from(paymentCancels).where(eq(paymentCancels.paymentId, p.id));
    const left = refundableAmount(p.amount, rows);
    if (amount > left) {
      const waiting = rows.some((r) => r.status === "pending");
      throw conflict(
        "REFUND_TOO_MUCH",
        left > 0
          ? `환불할 수 있는 금액은 ${won(left)}까지입니다.${waiting ? " (결과를 확인 중인 환불이 있습니다)" : ""}`
          : waiting
            ? "결과를 확인 중인 환불이 있어 더 환불할 수 없습니다. 먼저 그 환불을 다시 확인해 주세요."
            : "이미 전액 환불된 결제입니다.",
        { refundable: left },
      );
    }
    const [made] = await tx
      .insert(paymentCancels)
      .values({ paymentId: p.id, amount, taxFreeAmount: taxFree, reason: input.reason.trim().slice(0, 200), idempotencyKey: key, status: "pending", adminId: input.adminId })
      .returning();
    return { payment: p, cancel: made };
  });
  if (cancel.status === "done") return { state: "done", cancelId: cancel.id, amount: cancel.amount };
  if (cancel.status === "failed") throw conflict("REFUND_REJECTED", `이 환불 요청은 실패로 끝났습니다${cancel.error ? `: ${cancel.error}` : ""}. 새로 요청해 주세요.`);

  const provider = getProvider(payment.provider);
  const res: ProviderResult<CancelDone> = await provider
    .cancel({ paymentKey: payment.paymentKey, amount, taxFreeAmount: cancel.taxFreeAmount, reason: cancel.reason, idempotencyKey: key })
    .catch((e) => fail("UNKNOWN", errText(e), false));
  if (!res.ok) {
    if (!res.definite) {
      return { state: "pending", cancelId: cancel.id, message: "결제사 응답을 받지 못해 환불 결과를 아직 모릅니다. 잠시 뒤 '다시 확인'을 눌러 주세요." };
    }
    await db
      .update(paymentCancels)
      .set({ status: "failed", error: `${res.code}: ${res.message}`.slice(0, 500), completedAt: new Date() })
      .where(and(eq(paymentCancels.id, cancel.id), eq(paymentCancels.status, "pending")));
    throw conflict("REFUND_REJECTED", `결제사가 환불을 거절했습니다: ${res.message || res.code}`);
  }

  const actor: Actor = input.adminId != null ? { type: "admin", adminId: input.adminId } : SYSTEM;
  const dupeOf = await db.transaction(async (tx): Promise<number | null> => {
    const order = await lockOrder(tx, { id: payment.orderId });
    const [p] = await tx.select().from(payments).where(eq(payments.id, payment.id)).for("update");
    const [c] = await tx.select().from(paymentCancels).where(eq(paymentCancels.id, cancel.id));
    // 웹훅이 먼저 이 취소를 반영했으면 끝
    if (!p || !c || c.status === "done") return null;
    if (res.transactionKey) {
      const [dupe] = await tx
        .select({ id: paymentCancels.id })
        .from(paymentCancels)
        .where(and(eq(paymentCancels.pgCancelKey, res.transactionKey), ne(paymentCancels.id, c.id)));
      if (dupe) {
        await tx
          .update(paymentCancels)
          .set({ status: "failed", error: `같은 취소가 이미 기록됨 (#${dupe.id})`, completedAt: new Date() })
          .where(eq(paymentCancels.id, c.id));
        return dupe.id;
      }
    }
    await tx
      .update(paymentCancels)
      .set({ status: "done", pgCancelKey: res.transactionKey, error: null, completedAt: res.canceledAt })
      .where(eq(paymentCancels.id, c.id));
    await applyCancel(tx, order, p, c.amount, res.canceledAt, actor, `환불 ${won(c.amount)} (${provider.label}${provider.manual ? " · 직접 환불 기록" : ""})${c.reason ? ` — ${c.reason}` : ""}`);
    return null;
  });
  // 결제사가 돌려준 취소 거래가 이미 다른 환불로 기록돼 있다 (결제사 통보가 먼저 반영된 같은 취소). 두 번 반영하지 않는다
  if (dupeOf != null) throw conflict("REFUND_ALREADY_RECORDED", "이 환불은 이미 반영돼 있습니다. 화면을 새로고침해 환불 내역을 확인해 주세요.");
  invalidateCatalog();
  return { state: "done", cancelId: cancel.id, amount };
}

/**
 * 공급자 쪽 환불 내역을 우리 기록에 맞춘다 (결제사 관리 화면에서 직접 취소한 건, 응답을 못 받은 우리 환불).
 * 우리 기록에 없는 취소 거래는: 같은 금액의 pending 줄이 있으면 그 줄을 완료로, 없으면 새 줄로 남긴다.
 */
async function syncCancels(paymentId: number, pg: PgPayment): Promise<number> {
  const [p0] = await db.select({ orderId: payments.orderId }).from(payments).where(eq(payments.id, paymentId));
  if (!p0 || !pg.cancels.length) return 0;
  const added = await db.transaction(async (tx) => {
    let order = await lockOrder(tx, { id: p0.orderId });
    let n = 0;
    for (const pc of pg.cancels) {
      const [p] = await tx.select().from(payments).where(eq(payments.id, paymentId)).for("update");
      const rows = await tx.select().from(paymentCancels).where(eq(paymentCancels.paymentId, paymentId)).orderBy(asc(paymentCancels.id));
      if (rows.some((r) => r.pgCancelKey === pc.transactionKey)) continue;
      const at = pc.canceledAt ?? new Date();
      const waiting = rows.find((r) => r.status === "pending" && r.amount === pc.amount && !r.pgCancelKey);
      if (waiting) {
        await tx.update(paymentCancels).set({ status: "done", pgCancelKey: pc.transactionKey, error: null, completedAt: at }).where(eq(paymentCancels.id, waiting.id));
      } else {
        await tx.insert(paymentCancels).values({
          paymentId,
          amount: pc.amount,
          reason: (pc.reason || "결제사에서 취소").slice(0, 200),
          idempotencyKey: `pg:${p.provider}:${pc.transactionKey}`,
          status: "done",
          pgCancelKey: pc.transactionKey,
          completedAt: at,
        });
      }
      await applyCancel(tx, order, p, pc.amount, at, SYSTEM, `환불 ${won(pc.amount)} (${getProvider(p.provider).label} 통보)`);
      order = await lockOrder(tx, { id: p0.orderId });
      n++;
    }
    return n;
  });
  if (added) invalidateCatalog();
  return added;
}

// ---------------------------------------------------------------- 관리자 화면

/** 결제 공급자의 결제창으로 받은 결제(환불을 공급자 API 로 하는 결제)가 이 주문에 있는지 */
export async function hasProviderPayment(conn: Tx | typeof db, orderId: number) {
  const [row] = await conn
    .select({ id: payments.id })
    .from(payments)
    .where(and(eq(payments.orderId, orderId), inArray(payments.provider, ["toss", "mock"])))
    .limit(1);
  return !!row;
}

/**
 * 결제사로 받아 주문에 반영된 결제의 합계. 직접 받은 돈(무통장 입금·관리자가 적은 받은 금액)은 들어가지 않는다.
 * 카드와 무통장이 섞인 주문(추가 결제 등)에서 '직접 받은 금액 안에서만 환불액을 손으로 적는다'를 가를 때 쓴다
 */
export async function providerPaymentTotals(conn: Tx | typeof db, orderId: number): Promise<{ count: number; received: number; refunded: number }> {
  const rows = await conn
    .select({ amount: payments.amount, cancelled: payments.cancelledAmount })
    .from(payments)
    .innerJoin(paymentAttempts, eq(paymentAttempts.id, payments.paymentAttemptId))
    .where(and(eq(payments.orderId, orderId), inArray(payments.provider, ["toss", "mock"]), eq(paymentAttempts.status, "approved")));
  return { count: rows.length, received: rows.reduce((a, r) => a + r.amount, 0), refunded: rows.reduce((a, r) => a + r.cancelled, 0) };
}

/**
 * 승인은 됐지만 주문에 반영하지 못했고 아직 돌려주지 않은 금액 ('환불 필요' 주문의 남은 결제).
 * 0 보다 크면 관리자가 '환불 완료'로 표시하기 전에 먼저 결제를 취소해야 한다
 */
export async function unrefundedOrphanAmount(conn: Tx | typeof db, orderId: number): Promise<number> {
  const rows = await conn
    .select({ amount: payments.amount, cancelled: payments.cancelledAmount })
    .from(payments)
    .innerJoin(paymentAttempts, eq(paymentAttempts.id, payments.paymentAttemptId))
    .where(and(eq(payments.orderId, orderId), inArray(payments.provider, ["toss", "mock"]), ne(paymentAttempts.status, "approved"), inArray(payments.status, ["DONE", "PARTIAL_CANCELED"])));
  return rows.reduce((a, r) => a + (r.amount - r.cancelled), 0);
}

export type OrderPaymentView = {
  id: number;
  provider: string;
  label: string;
  /** 환불 API 가 없는 결제 (직접 돌려주고 기록만 남긴다) */
  manual: boolean;
  /** 데모 결제 (돈이 움직이지 않은 결제) */
  demo: boolean;
  /** 주문에 반영된 결제인지. false = 승인됐지만 주문에 반영하지 못한 결제 (환불해야 함) */
  applied: boolean;
  amount: number;
  status: string;
  approvedAt: string | null;
  cancelledAmount: number;
  refundable: number;
  cancels: { id: number; amount: number; reason: string; status: string; error: string | null; idempotencyKey: string; createdAt: string; adminName: string | null }[];
};

/** 주문의 결제와 환불 내역 (관리자 주문 상세의 환불 창) */
export async function listOrderPayments(orderId: number): Promise<OrderPaymentView[]> {
  const pays = await db.select().from(payments).where(eq(payments.orderId, orderId)).orderBy(asc(payments.id));
  if (!pays.length) return [];
  const ids = pays.map((p) => p.id);
  const [cancels, attempts] = await Promise.all([
    db
      .select({
        id: paymentCancels.id,
        paymentId: paymentCancels.paymentId,
        amount: paymentCancels.amount,
        reason: paymentCancels.reason,
        status: paymentCancels.status,
        error: paymentCancels.error,
        idempotencyKey: paymentCancels.idempotencyKey,
        createdAt: paymentCancels.createdAt,
        adminName: schema.adminUsers.name,
      })
      .from(paymentCancels)
      .leftJoin(schema.adminUsers, eq(schema.adminUsers.id, paymentCancels.adminId))
      .where(inArray(paymentCancels.paymentId, ids))
      .orderBy(asc(paymentCancels.id)),
    db
      .select({ id: paymentAttempts.id, status: paymentAttempts.status })
      .from(paymentAttempts)
      .where(eq(paymentAttempts.orderId, orderId)),
  ]);
  return pays.map((p) => {
    const mine = cancels.filter((c) => c.paymentId === p.id);
    const provider = getProvider(p.provider);
    const refundable = p.status === "DONE" || p.status === "PARTIAL_CANCELED" ? refundableAmount(p.amount, mine) : 0;
    return {
      id: p.id,
      provider: p.provider,
      label: provider.label,
      manual: provider.manual,
      demo: p.provider === "mock",
      applied: p.paymentAttemptId == null || attempts.find((a) => a.id === p.paymentAttemptId)?.status === "approved",
      amount: p.amount,
      status: p.status,
      approvedAt: p.approvedAt?.toISOString() ?? null,
      cancelledAmount: p.cancelledAmount,
      refundable,
      cancels: mine.map((c) => ({ id: c.id, amount: c.amount, reason: c.reason, status: c.status, error: c.error, idempotencyKey: c.idempotencyKey, createdAt: c.createdAt.toISOString(), adminName: c.adminName })),
    };
  });
}

/** 관리자의 환불 요청: 이 주문의 결제가 맞는지 확인하고 환불한다 */
export async function refundOrderPayment(orderNo: string, input: RefundInput): Promise<RefundOutcome> {
  const [row] = await db
    .select({ id: payments.id })
    .from(payments)
    .innerJoin(orders, eq(orders.id, payments.orderId))
    .where(and(eq(orders.orderNo, orderNo), eq(payments.id, input.paymentId)));
  if (!row) throw notFound("결제 기록");
  return refundPayment(input);
}

// ---------------------------------------------------------------- 웹훅

export type WebhookOutcome = { status: number; result: "processed" | "ignored" | "duplicate" | "rejected" | "failed"; detail?: string };

/**
 * 웹훅 한 건 처리. 같은 이벤트(event_key)는 한 번만 처리한다. 실패한 이벤트는 다시 오면 다시 처리한다.
 * 200 이 아니면 공급자가 다시 보낸다 → 처리 실패는 500 으로 답한다.
 */
export async function handleWebhook(providerId: string, raw: string, headers: Headers): Promise<WebhookOutcome> {
  const provider = getProvider(providerId);
  if (!provider.parseWebhook || provider.id !== providerId) return { status: 404, result: "rejected", detail: "웹훅을 받지 않는 공급자" };
  const parsed = await provider.parseWebhook(raw, headers);
  if (!parsed.ok) return { status: parsed.status, result: "rejected", detail: parsed.reason };

  const [fresh] = await db
    .insert(paymentEvents)
    .values({ provider: provider.id, eventKey: parsed.eventKey, eventType: parsed.eventType, payload: parsed.payload ?? null })
    .onConflictDoNothing()
    .returning({ id: paymentEvents.id });
  let eventId = fresh?.id;
  if (!eventId) {
    const [seen] = await db
      .select({ id: paymentEvents.id, status: paymentEvents.status })
      .from(paymentEvents)
      .where(and(eq(paymentEvents.provider, provider.id), eq(paymentEvents.eventKey, parsed.eventKey)));
    if (!seen || seen.status === "processed" || seen.status === "ignored") return { status: 200, result: "duplicate" };
    // 실패했던 이벤트의 재전송: 한 요청만 이어받는다 (동시에 온 재전송은 중복으로 답한다)
    const [taken] = await db
      .update(paymentEvents)
      .set({ status: "received", error: null })
      .where(and(eq(paymentEvents.id, seen.id), eq(paymentEvents.status, "failed")))
      .returning({ id: paymentEvents.id });
    if (!taken) return { status: 200, result: "duplicate" };
    eventId = taken.id;
  }

  try {
    const done = await processEvent(provider.id, parsed.paymentKey, parsed.pgOrderId);
    await db
      .update(paymentEvents)
      .set({ status: done.handled ? "processed" : "ignored", orderId: done.orderId, paymentId: done.paymentId, attemptId: done.attemptId, error: done.note ?? null, processedAt: new Date() })
      .where(eq(paymentEvents.id, eventId));
    return { status: 200, result: done.handled ? "processed" : "ignored", detail: done.note };
  } catch (e) {
    const message = errText(e);
    console.error(`[payments] 웹훅 처리 실패 ${provider.id} ${parsed.eventType}: ${message}`);
    await db
      .update(paymentEvents)
      .set({ status: "failed", error: message.slice(0, 500), processedAt: new Date() })
      .where(eq(paymentEvents.id, eventId))
      .catch(() => {});
    return { status: 500, result: "failed" };
  }
}

type Processed = { handled: boolean; orderId: number | null; paymentId: number | null; attemptId: number | null; note?: string };

/** 웹훅이 가리키는 결제를 공급자에 다시 조회해 반영한다 (본문에 적힌 금액·상태는 쓰지 않는다) */
async function processEvent(providerId: string, paymentKey: string | null, pgOrderId: string | null): Promise<Processed> {
  const none: Processed = { handled: false, orderId: null, paymentId: null, attemptId: null };
  if (!paymentKey && !pgOrderId) return { ...none, note: "결제를 가리키지 않는 이벤트" };
  // 우리 결제창에서 나온 결제만 다룬다 (모르는 주문번호는 조회하지도 않는다)
  let attempt: Attempt | undefined;
  if (pgOrderId) {
    [attempt] = await db
      .select()
      .from(paymentAttempts)
      .where(and(eq(paymentAttempts.pgOrderId, pgOrderId), eq(paymentAttempts.provider, providerId)));
  }
  let [payment] = paymentKey
    ? await db
        .select()
        .from(payments)
        .where(and(eq(payments.provider, providerId), eq(payments.paymentKey, paymentKey)))
    : [];
  if (!attempt && !payment) return { ...none, note: "이 상점의 결제 요청이 아님" };
  if (!attempt && payment?.paymentAttemptId) [attempt] = await db.select().from(paymentAttempts).where(eq(paymentAttempts.id, payment.paymentAttemptId));

  const provider = getProvider(providerId);
  const seen = paymentKey && provider.fetch ? await provider.fetch(paymentKey) : attempt && provider.lookup ? await provider.lookup(attempt.pgOrderId) : null;
  if (!seen) return { ...none, note: "조회할 수 없는 공급자" };
  if (!seen.ok) throw new Error(`결제 조회 실패: ${seen.code} ${seen.message}`);
  const pg = seen.payment;
  const base: Processed = { handled: false, orderId: attempt?.orderId ?? payment?.orderId ?? null, paymentId: payment?.id ?? null, attemptId: attempt?.id ?? null };
  if (!pg) return { ...base, note: "결제사에 결제 기록이 없음" };
  if (attempt && pg.pgOrderId !== attempt.pgOrderId) return { ...base, note: "결제 요청과 주문번호가 다른 결제" };

  if (pg.status === "pending") return { ...base, note: "아직 승인 전" };
  if (pg.status === "failed") {
    if (attempt) await closeAttempt(attempt.id, "failed", "결제사에서 실패·만료된 결제");
    return { ...base, handled: true };
  }
  if (!payment && attempt) {
    // 승인 응답을 받지 못했던 결제: 지금 주문에 반영한다 (반영할 수 없으면 취소된다)
    const out = await finalizeApproved(attempt.id, pg);
    [payment] = await db
      .select()
      .from(payments)
      .where(and(eq(payments.provider, providerId), eq(payments.paymentKey, pg.paymentKey)));
    if (payment && pg.cancels.length) await syncCancels(payment.id, pg);
    return { ...base, handled: true, paymentId: payment?.id ?? null, note: out.state };
  }
  if (!payment) return { ...base, note: "결제 기록 없음" };
  const added = await syncCancels(payment.id, pg);
  return { ...base, handled: true, note: added ? `환불 ${added}건 반영` : undefined };
}
