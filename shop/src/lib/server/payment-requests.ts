// 추가 결제 요청
//
// 결제한 주문에 더 받을 금액(미수금)이 생기면 — 더 비싼 상품으로 교환, 교환 배송비, 옵션 변경 등 — 관리자가 고객에게 추가 결제를 요청한다.
// - 요청 금액은 관리자가 적지 않는다. 요청하는 순간의 미수금이다.
// - 한 주문에 열린 요청은 하나 (payment_requests_open_uq). 관리자가 취소할 수 있다.
// - 고객은 메일의 링크(/order/extra/토큰)나 주문 상세의 버튼으로 결제 화면을 연다. 토큰이 곧 권한이라 로그인하지 않아도 되고,
//   그 화면에는 주문번호·금액·안내만 보인다 (주소·연락처는 보이지 않는다).
// - 실제로 받는 금액은 언제나 서버가 정한다: min(요청 금액, 지금 미수금). 화면이 보낸 금액은 쓰지 않는다.
// - 카드: lib/server/payments/service.ts 의 startExtraPayment → confirmPayment (처음 결제와 같은 승인 길). 승인되면 결제 기록(payments)이 한 줄 더 생긴다.
// - 무통장: 고객이 계좌로 보내고, 관리자가 주문 상세의 결제상세에서 받은 금액을 고친다.
// - 미수금이 0 이하가 되면 요청은 스스로 닫힌다: 요청 뒤 받은 금액이 늘었으면 '결제됨', 아니면(상품 취소 등) '취소'.
//   금액을 바꾸는 길이 여러 곳이라, 요청을 읽을 때마다 맞춰 본다 (syncPaymentRequest).
import { randomBytes } from "node:crypto";
import { and, asc, desc, eq } from "drizzle-orm";
import { db, schema, type Tx } from "@/lib/db";
import { badRequest, conflict, notFound } from "./errors";
import { queuePaymentRequestMail } from "./mail/payment-request-mail";
import { computeAmounts, lockOrder } from "./order-flow";

const { orders, paymentRequests, paymentAttempts, adminUsers } = schema;
type Order = typeof orders.$inferSelect;
export type PaymentRequest = typeof paymentRequests.$inferSelect;

/** 결제를 한 번은 마친 주문 상태 (이 상태의 주문에만 추가 결제를 요청한다) */
const PAID_STATUSES = ["paid", "preparing", "shipped", "delivered"];
export const isPaidOrder = (o: { status: string }) => PAID_STATUSES.includes(o.status);

/** 링크에 넣는 토큰 모양 (무작위 32바이트) */
export const PAYMENT_REQUEST_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const newToken = () => randomBytes(32).toString("base64url");

/** 지금 받을 금액: 요청한 금액과 지금 미수금 중 작은 쪽 (0 이하면 받을 것이 없다) */
export const requestDue = (request: { amount: number }, misu: number) => Math.min(request.amount, misu);

/**
 * 열린 요청을 주문의 지금 금액에 맞춘다 (주문을 잠근 트랜잭션 안에서 부른다).
 * 미수금이 없거나 주문이 취소됐으면 닫고 null, 아직 받을 금액이 있으면 그 요청을 돌려준다.
 */
export async function settlePaymentRequest(tx: Tx, order: Order, misu: number): Promise<PaymentRequest | null> {
  const [open] = await tx
    .select()
    .from(paymentRequests)
    .where(and(eq(paymentRequests.orderId, order.id), eq(paymentRequests.status, "open")));
  if (!open) return null;
  if (misu > 0 && isPaidOrder(order)) return open;
  const now = new Date();
  const received = order.receiptPrice - open.receiptBefore;
  if (misu <= 0 && received > 0 && order.status !== "cancelled") {
    // 요청 뒤에 돈이 들어와 미수금이 없어졌다 (관리자가 받은 금액을 고침 = 무통장 입금 확인)
    await tx
      .update(paymentRequests)
      .set({ status: "paid", paidAt: now, paidAmount: Math.min(open.amount, received) })
      .where(eq(paymentRequests.id, open.id));
  } else {
    await tx
      .update(paymentRequests)
      .set({ status: "cancelled", closedAt: now, closeNote: misu <= 0 ? "더 받을 금액이 없어 자동으로 닫힘" : order.status === "cancelled" ? "주문이 취소되어 자동으로 닫힘" : "주문 상태가 바뀌어 자동으로 닫힘" })
      .where(eq(paymentRequests.id, open.id));
  }
  await closeRequestAttempts(tx, open.id, "추가 결제 요청이 닫힘");
  return null;
}

/** 이 요청으로 열어 둔 결제창(시도)을 닫는다 — 닫힌 시도로는 승인하지 않는다 */
async function closeRequestAttempts(tx: Tx, requestId: number, error: string) {
  await tx
    .update(paymentAttempts)
    .set({ status: "cancelled", error, updatedAt: new Date() })
    .where(and(eq(paymentAttempts.paymentRequestId, requestId), eq(paymentAttempts.status, "ready")));
}

/** 주문의 열린 요청을 지금 금액에 맞춘 뒤 돌려준다 (없거나 닫혔으면 null). due = 지금 받을 금액 */
export async function syncPaymentRequest(orderId: number): Promise<{ request: PaymentRequest; due: number } | null> {
  const [open] = await db
    .select({ id: paymentRequests.id })
    .from(paymentRequests)
    .where(and(eq(paymentRequests.orderId, orderId), eq(paymentRequests.status, "open")));
  if (!open) return null;
  return db.transaction(async (tx) => {
    const order = await lockOrder(tx, { id: orderId });
    const { misu } = await computeAmounts(tx, order);
    const request = await settlePaymentRequest(tx, order, misu);
    return request ? { request, due: requestDue(request, misu) } : null;
  });
}

/**
 * 추가 결제 요청을 만든다. 금액은 지금 미수금 (관리자가 적지 않는다).
 * 결제를 마친 주문이고 미수금이 있어야 하며, 열린 요청이 이미 있으면 만들지 않는다.
 * mailed: 주문자 이메일이 있어 안내 메일을 보냈는지 (없으면 관리자가 링크를 직접 전한다)
 */
export async function createPaymentRequest(adminId: number, orderNo: string, message: string) {
  const text = message.trim();
  if (text.length > 500) throw badRequest("안내 문구는 500자까지 적을 수 있습니다.");
  const made = await db.transaction(async (tx) => {
    const order = await lockOrder(tx, { orderNo });
    if (!isPaidOrder(order)) {
      throw conflict("NOT_PAID", order.status === "pending_payment" ? "아직 결제(입금) 전인 주문입니다. 처음 결제가 끝난 뒤에 추가 결제를 요청할 수 있습니다." : "취소된 주문에는 추가 결제를 요청할 수 없습니다.");
    }
    if (order.refundNeeded || order.payIssue) throw conflict("PAY_ISSUE", "결제 확인이 필요한 주문입니다. 먼저 위의 안내에 따라 결제를 정리해 주세요.");
    const { misu } = await computeAmounts(tx, order);
    if (misu <= 0) throw conflict("NO_OUTSTANDING", "더 받을 금액(미수금)이 없습니다.");
    if (await settlePaymentRequest(tx, order, misu)) throw conflict("REQUEST_OPEN", "이미 보낸 추가 결제 요청이 있습니다. 먼저 그 요청을 취소한 뒤 다시 보내 주세요.");
    const [row] = await tx
      .insert(paymentRequests)
      .values({ orderId: order.id, amount: misu, message: text, token: newToken(), adminId, receiptBefore: order.receiptPrice })
      .returning();
    return { request: row, hasEmail: !!order.ordererEmail && !order.ordererEmail.endsWith("@invalid") };
  });
  if (made.hasEmail) queuePaymentRequestMail(made.request.id);
  return { request: made.request, mailed: made.hasEmail };
}

/** 열린 요청을 관리자가 취소한다. 열어 둔 결제창도 닫는다 */
export async function cancelPaymentRequest(orderNo: string, requestId: number) {
  return db.transaction(async (tx) => {
    const order = await lockOrder(tx, { orderNo });
    const [row] = await tx
      .select()
      .from(paymentRequests)
      .where(and(eq(paymentRequests.id, requestId), eq(paymentRequests.orderId, order.id)));
    if (!row) throw notFound("추가 결제 요청");
    if (row.status !== "open") throw conflict("REQUEST_CLOSED", row.status === "paid" ? "이미 결제된 요청입니다." : "이미 닫힌 요청입니다.");
    await tx
      .update(paymentRequests)
      .set({ status: "cancelled", closedAt: new Date(), closeNote: "관리자가 취소함" })
      .where(eq(paymentRequests.id, row.id));
    await closeRequestAttempts(tx, row.id, "추가 결제 요청을 취소함");
    return row;
  });
}

export type PaymentRequestRow = {
  id: number;
  amount: number;
  message: string;
  status: "open" | "paid" | "cancelled";
  /** 결제 화면 경로 (열린 요청만. 메일을 못 보냈을 때 관리자가 고객에게 직접 전한다) */
  path: string | null;
  paidAmount: number | null;
  closeNote: string | null;
  createdAt: string;
  paidAt: string | null;
  closedAt: string | null;
  adminName: string | null;
};

export const paymentRequestPath = (token: string) => `/order/extra/${token}`;

/** 주문의 추가 결제 요청 내역 (관리자 주문 상세. 최근 것부터). 열린 요청은 먼저 지금 금액에 맞춘다 */
export async function listPaymentRequests(orderId: number): Promise<PaymentRequestRow[]> {
  await syncPaymentRequest(orderId);
  const rows = await db
    .select({ r: paymentRequests, adminName: adminUsers.name })
    .from(paymentRequests)
    .leftJoin(adminUsers, eq(adminUsers.id, paymentRequests.adminId))
    .where(eq(paymentRequests.orderId, orderId))
    .orderBy(desc(paymentRequests.id));
  return rows.map(({ r, adminName }) => ({
    id: r.id,
    amount: r.amount,
    message: r.message,
    status: r.status as PaymentRequestRow["status"],
    path: r.status === "open" ? paymentRequestPath(r.token) : null,
    paidAmount: r.paidAmount,
    closeNote: r.closeNote,
    createdAt: r.createdAt.toISOString(),
    paidAt: r.paidAt?.toISOString() ?? null,
    closedAt: r.closedAt?.toISOString() ?? null,
    adminName,
  }));
}

/** 고객 주문 상세에 보일 추가 결제 안내 (열린 요청이 없으면 null) */
export async function openPaymentRequestOf(orderId: number): Promise<{ amount: number; message: string; href: string } | null> {
  const open = await syncPaymentRequest(orderId);
  if (!open || open.due <= 0) return null;
  return { amount: open.due, message: open.request.message, href: paymentRequestPath(open.request.token) };
}

export type PaymentRequestView = {
  requestId: number;
  orderId: number;
  orderNo: string;
  /** open 결제 대기 · paid 결제됨 · closed 더 필요하지 않음 */
  state: "open" | "paid" | "closed";
  /** 지금 받을 금액 (open). paid 면 받은 금액, closed 면 0 */
  amount: number;
  message: string;
  /** 주문 때 안내한 무통장 계좌 (무통장 주문만) */
  orderBankAccount: string | null;
};

/**
 * 토큰으로 결제 화면에 보일 값을 읽는다 (토큰이 곧 권한). 주문번호·금액·안내만 내보낸다 — 이름·주소·연락처는 넣지 않는다.
 * 모르는 토큰이면 null
 */
export async function paymentRequestByToken(token: string): Promise<PaymentRequestView | null> {
  if (!PAYMENT_REQUEST_TOKEN_RE.test(token)) return null;
  const [found] = await db
    .select({ id: paymentRequests.id, orderId: paymentRequests.orderId })
    .from(paymentRequests)
    .where(eq(paymentRequests.token, token));
  if (!found) return null;
  const open = await syncPaymentRequest(found.orderId);
  const [row] = await db
    .select({ r: paymentRequests, orderNo: orders.orderNo, bankAccount: orders.bankAccount })
    .from(paymentRequests)
    .innerJoin(orders, eq(orders.id, paymentRequests.orderId))
    .where(eq(paymentRequests.id, found.id));
  if (!row) return null;
  const { r } = row;
  const mine = open && open.request.id === r.id ? open : null;
  const account = ((row.bankAccount ?? {}) as { account?: string }).account;
  return {
    requestId: r.id,
    orderId: r.orderId,
    orderNo: row.orderNo,
    state: mine ? "open" : r.status === "paid" ? "paid" : "closed",
    amount: mine ? mine.due : r.status === "paid" ? (r.paidAmount ?? r.amount) : 0,
    message: r.message,
    orderBankAccount: typeof account === "string" && account ? account : null,
  };
}

/** 이 요청으로 연 결제 시도인지 (데모 결제 승인 요청을 받을 때 확인한다) */
export async function attemptOfRequest(requestId: number, pgOrderId: string) {
  const [a] = await db
    .select({ id: paymentAttempts.id, provider: paymentAttempts.provider, status: paymentAttempts.status })
    .from(paymentAttempts)
    .where(and(eq(paymentAttempts.paymentRequestId, requestId), eq(paymentAttempts.pgOrderId, pgOrderId)))
    .orderBy(asc(paymentAttempts.id));
  return a ?? null;
}

/** 이 요청으로 열어 둔 결제창이 있는지 (결제 화면이 들어오자마자 결제됐는지 물을지 정한다) */
export async function hasOpenRequestAttempt(requestId: number) {
  const [a] = await db
    .select({ id: paymentAttempts.id })
    .from(paymentAttempts)
    .where(and(eq(paymentAttempts.paymentRequestId, requestId), eq(paymentAttempts.status, "ready")))
    .limit(1);
  return !!a;
}
