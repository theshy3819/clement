// 주문 상태·금액 처리 (관리자 주문 처리의 공통 규칙)
//
// 주문 상태: pending_payment 주문 → paid 입금 → preparing 준비 → shipped 배송 → delivered 완료, cancelled 취소
// 주문상품 상태: 위 + returned 반품 · soldout 품절 · exchanged 교환
//
// 금액·재고 규칙:
// - 교환은 교환 처리 창(admin/exchange.ts)으로만: 교환 전 줄은 금액에서 빼고 교환 상품을 새 줄로 넣어 차액만큼만 미수금이 바뀐다
//   (상태만 '교환'으로 바꾼 줄은 교환 상품 줄이 따로 없으므로 정상 금액으로 센다)
// - 카드 주문의 입금 처리는 어느 경로든 재고를 다시 따진다
// - 전체 취소로 돌려준 적립금은 미수금에서 뺀다
// - 배송 전환 때 취소된 상품의 재고는 빼지 않는다
//
// 상품별 부분 출고: 상품이 따로 나가면 그 상품만 '배송', 주문은 '준비'로 남는다.
// - 어느 경로(목록·결제상세·엑셀)로 출고해도 상품마다 운송장을 적는다
// - 부분 출고 뒤 남은 상품을 취소하면 주문을 '배송'(또는 '완료')으로 넘긴다
// - 부분 출고 주문의 결제상세를 운송장 그대로 저장해도 남은 상품을 출고하지 않는다
import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema, type Tx } from "@/lib/db";
import { CANCEL_STATUSES, NORMAL_STATUSES, orderAmounts, type Amounts } from "@/lib/exchange-calc";
import { shippingCouponOf } from "@/lib/shipping-calc";
import { adminStatusLabel, isCard, type CardGate, type ItemStatus, type OrderStatus } from "@/lib/shop-types";
import { invalidateCatalog } from "./catalog";
import { queueOrderMail } from "./mail/order-mails";
import { queuePurchaseEvent } from "./meta-purchase";
import { releaseOrderCoupons } from "./coupons";
import { badRequest, conflict, notFound } from "./errors";
import { syncOrderBenefits } from "./grades";
import { restoreUsedPoints } from "./points";
import { recordStatus, type Actor } from "./records";
import { policyOf } from "./settings";
import { deductStock, lockStock, restoreStock, RESTOCK_STATUSES, SHIPPED_STATUSES, stockShortage } from "./stock";

const { orders, orderItems, payments, paymentAttempts, pointLedger, customerCoupons } = schema;
type Order = typeof orders.$inferSelect;

/** 정상 금액으로 치는 상품 상태 (교환 전 줄 exchange_role old 는 금액에서 빠진다 — lib/exchange-calc.ts) */
export const NORMAL_ITEM: ItemStatus[] = NORMAL_STATUSES;
/** 취소 금액으로 치는 상품 상태 */
export const CANCEL_ITEM: ItemStatus[] = CANCEL_STATUSES;
/** 아직 안 나간(출고 전) 상품 상태 */
export const WAITING_ITEM: ItemStatus[] = ["paid", "preparing"];
/** 주문 상태로 쓰는 정상 단계 */
export const ORDER_STEPS: OrderStatus[] = ["pending_payment", "paid", "preparing", "shipped", "delivered"];

/** 주문 행 잠금 */
export async function lockOrder(tx: Tx, where: { id?: number; orderNo?: string }) {
  const [o] = await tx
    .select()
    .from(orders)
    .where(where.id ? eq(orders.id, where.id) : eq(orders.orderNo, where.orderNo!))
    .for("update");
  if (!o) throw notFound("주문");
  return o;
}

const nowText = () => new Date().toLocaleString("ko-KR", { timeZone: "Asia/Seoul", hour12: false });

/** 상점메모(관리자 전용)에 한 줄 덧붙인다 */
export const appendMemo = (memo: string, line: string) => (memo ? `${memo}\n` : "") + `${line} - ${nowText()}`;

export type { Amounts };

/** 적립금 원장에서 이 주문으로 돌려준 합계 (사용 적립금 반환·환불) */
export async function returnedPoints(conn: Tx | typeof db, orderId: number) {
  const [p] = await conn
    .select({ n: sql<number>`coalesce(sum(${pointLedger.delta}), 0)::int` })
    .from(pointLedger)
    .where(and(eq(pointLedger.orderId, orderId), sql`${pointLedger.kind} in ('order_use_cancel', 'refund')`));
  return Number(p.n);
}

/**
 * 금액 다시 계산. 계산식은 lib/exchange-calc.ts orderAmounts (교환 처리 창과 같은 함수).
 * 미수금 = (정상 상품 + 배송비 + 추가 배송비) − 쿠폰 − (받은 금액 + 쓴 적립금 − 돌려준 적립금 − 환불액). 음수면 돌려줘야 할 금액.
 */
export async function computeAmounts(conn: Tx | typeof db, order: Order): Promise<Amounts> {
  // 한 연결에서 차례로 읽는다 (트랜잭션 안에서도 부른다)
  const items = await conn
    .select({
      unitPrice: orderItems.unitPrice,
      quantity: orderItems.quantity,
      status: orderItems.status,
      exchangeRole: orderItems.exchangeRole,
      gradeDiscount: orderItems.gradeDiscount,
      shippingType: orderItems.shippingType,
      shippingExtra: orderItems.shippingExtra,
    })
    .from(orderItems)
    .where(eq(orderItems.orderId, order.id));
  const returned = await returnedPoints(conn, order.id);
  const policy = await policyOf(order);
  // 배송비 무료 쿠폰으로 면제한 기본 배송비는 주문에 남긴 정책에 같이 적혀 있다 (orders.ts createOrder)
  return orderAmounts(items, order, { ...policy, shippingCoupon: shippingCouponOf(order) }, returned);
}

/**
 * 계산한 금액을 주문에 저장.
 * 회원 주문이면 구매 적립(완료 때 지급, 취소·반품 때 회수)과 회원 등급도 여기서 맞춘다 (lib/server/grades.ts syncOrderBenefits)
 */
export async function recalcOrder(tx: Tx, orderId: number) {
  const order = await lockOrder(tx, { id: orderId });
  const a = await computeAmounts(tx, order);
  await tx.update(orders).set({ cancelPrice: a.cancelPrice, misu: a.misu }).where(eq(orders.id, orderId));
  if (order.customerId) await syncOrderBenefits(tx, orderId);
  return { ...order, cancelPrice: a.cancelPrice, misu: a.misu };
}

async function setItems(tx: Tx, orderId: number, from: ItemStatus[], to: ItemStatus) {
  return tx
    .update(orderItems)
    .set({ status: to })
    .where(and(eq(orderItems.orderId, orderId), inArray(orderItems.status, from)))
    .returning({ id: orderItems.id });
}

export async function setOrderStatus(
  tx: Tx,
  order: Order,
  to: OrderStatus,
  actor: Actor,
  note?: string,
  extra: Partial<Order> = {},
  /** 배송 시작 메일: 이번에 나간 상품(번호)만 안내. false 면 보내지 않는다 */
  shippedMail?: number[] | false,
) {
  const updated = await tx
    .update(orders)
    .set({ status: to, ...extra })
    .where(and(eq(orders.id, order.id), eq(orders.status, order.status)))
    .returning({ id: orders.id });
  if (!updated.length) throw conflict("ORDER_CHANGED", "다른 곳에서 주문 상태가 바뀌었습니다. 새로고침 후 다시 시도해 주세요.");
  await recordStatus(tx, [{ orderId: order.id, from: order.status }], to, actor, note);
  // 고객 안내 메일: 카드 결제가 끝났을 때(무통장은 주문할 때 입금 안내를 보낸다), 처음 배송이 시작될 때
  if (order.status === "pending_payment" && to !== "cancelled") {
    if (isCard(order.paymentMethod)) queueOrderMail("order_received", order.id);
    // 구매 전환: 카드든 무통장이든 돈이 들어온 이 시점에 서버에서 보낸다 (입금 전에 취소된 주문은 세지 않는다)
    queuePurchaseEvent(order.id);
  }
  if (to === "shipped" && order.status !== "delivered" && shippedMail !== false) queueOrderMail("shipped", order.id, shippedMail);
  // 완료가 되거나 완료에서 벗어나면 구매 적립·회원 등급을 맞춘다 (금액을 다시 계산하지 않는 경로: 배송완료 처리·자동 배송완료)
  if (order.customerId && (to === "delivered" || order.status === "delivered")) await syncOrderBenefits(tx, order.id);
}

/** 카드 주문을 입금 처리하기 전 재고 확인. 부족하면 오류 */
async function assertCardStock(tx: Tx, order: Order) {
  if (!isCard(order.paymentMethod)) return;
  await lockStock(tx);
  const short = await stockShortage(tx, order.id);
  if (short.length) {
    throw conflict(
      "STOCK_SHORT",
      `재고가 부족해 입금 처리할 수 없습니다: ${short.map((s) => `${s.productName}${s.optionName ? `(${s.optionName})` : ""}`).join(", ")}. 결제를 취소(환불)해 주세요.`,
    );
  }
}

/** 결제 공급자가 승인한 결제 (lib/server/payments/service.ts 가 넘긴다) */
export type ApprovedPayment = {
  provider: string;
  paymentKey: string;
  attemptId: number;
  /** 승인 금액. 지금 받을 금액과 다르면 입금 처리하지 않는다 */
  amount: number;
  method: string | null;
  approvedAt: Date | null;
  raw: unknown;
};

/**
 * 입금 처리 (주문 → 입금). 받은 금액 = 지금 미수금 전액, 미수금 0, 입금일시 지금.
 * 카드 주문은 재고를 다시 따진다. gate: 결제 확인에서 결제됐다고 나온 수단 (선택 어댑터의 자동 확인일 때).
 * pg: 결제 공급자가 승인한 결제. 주면 그 결제를 결제 기록으로 남긴다 (없으면 관리자 입금 처리 기록을 남긴다)
 */
export async function depositOrder(tx: Tx, order: Order, actor: Actor, note = "입금 처리", gate?: CardGate, pg?: ApprovedPayment) {
  if (order.status !== "pending_payment") throw conflict("NOT_PENDING", "입금 전 주문만 입금 처리할 수 있습니다.");
  await assertCardStock(tx, order);
  const a = await computeAmounts(tx, order);
  const receipt = order.receiptPrice + Math.max(0, a.misu);
  if (pg && receipt - order.receiptPrice !== pg.amount) {
    throw conflict("PAY_AMOUNT_CHANGED", `승인 금액(${pg.amount.toLocaleString()}원)이 지금 받을 금액(${(receipt - order.receiptPrice).toLocaleString()}원)과 다릅니다.`);
  }
  await setItems(tx, order.id, ["pending_payment"], "paid");
  await setOrderStatus(tx, order, "paid", actor, note, { receiptPrice: receipt, paidAt: new Date(), misu: 0, refundNeeded: false, payIssue: null });
  if (pg) {
    await tx.insert(payments).values({
      orderId: order.id,
      provider: pg.provider,
      paymentKey: pg.paymentKey,
      paymentAttemptId: pg.attemptId,
      method: pg.method ?? order.paymentMethod,
      amount: pg.amount,
      status: "DONE",
      approvedAt: pg.approvedAt ?? new Date(),
      raw: pg.raw ?? null,
    });
  } else if (!(await adoptUnappliedPayment(tx, order.id, receipt - order.receiptPrice))) {
    // 실제로 결제된 수단 (결제수단을 바꾼 주문은 주문의 결제수단과 다를 수 있다)
    const paidBy = gate ? (gate === "ksnet" ? "card_simple" : "card_manual") : order.paymentMethod;
    await tx
      .insert(payments)
      .values({
        orderId: order.id,
        provider: paidBy,
        paymentKey: `${paidBy}-${order.orderNo}`,
        method: paidBy,
        amount: receipt,
        status: "DONE",
        approvedAt: new Date(),
      })
      .onConflictDoNothing();
  }
  const fresh = await recalcOrder(tx, order.id);
  return fresh;
}

/**
 * 승인은 됐지만 주문에 반영하지 못하고 취소도 못 한 결제(재고 부족 등으로 '환불 필요'가 된 주문)를,
 * 관리자가 그대로 입금 처리할 때 이 주문의 결제 기록으로 삼는다. 그런 결제가 없으면 false
 */
async function adoptUnappliedPayment(tx: Tx, orderId: number, amount: number) {
  const [p] = await tx
    .select({ attemptId: paymentAttempts.id })
    .from(payments)
    .innerJoin(paymentAttempts, eq(paymentAttempts.id, payments.paymentAttemptId))
    .where(and(eq(payments.orderId, orderId), eq(payments.amount, amount), eq(payments.cancelledAmount, 0), eq(payments.status, "DONE"), eq(paymentAttempts.status, "failed")));
  if (!p) return false;
  await tx.update(paymentAttempts).set({ status: "approved", error: null, updatedAt: new Date() }).where(eq(paymentAttempts.id, p.attemptId));
  return true;
}

/** 입금 → 준비 */
export async function prepareOrder(tx: Tx, order: Order, actor: Actor, note?: string) {
  if (order.status !== "paid") throw conflict("NOT_PAID", "입금 상태인 주문만 준비로 바꿀 수 있습니다.");
  await setItems(tx, order.id, ["paid"], "preparing");
  await setOrderStatus(tx, order, "preparing", actor, note);
  return lockOrder(tx, { id: order.id });
}

export type Shipment = { carrier: string; trackingNo: string; shippedAt?: Date | null };

/** 준비 → 배송. 택배사·송장 필수. 이때 창고재고를 실제로 뺀다 */
export async function shipOrder(tx: Tx, order: Order, s: Shipment, actor: Actor, note?: string) {
  if (!s.carrier.trim() || !s.trackingNo.trim()) throw badRequest("택배사와 운송장번호를 입력하세요.");
  let o = order;
  // 입금 건도 배송준비 화면에서 송장을 넣으면 바로 배송
  if (o.status === "paid") o = await prepareOrder(tx, o, actor);
  if (o.status !== "preparing") throw conflict("NOT_PREPARING", "준비 상태인 주문만 배송 처리할 수 있습니다.");
  const stamp = { carrier: s.carrier.trim(), trackingNo: s.trackingNo.trim(), shippedAt: s.shippedAt ?? new Date() };
  // 이번에 나가는 상품마다 운송장을 적는다 (먼저 나간 상품의 운송장은 그대로)
  const moved = await tx
    .update(orderItems)
    .set({ status: "shipped", ...stamp })
    .where(and(eq(orderItems.orderId, o.id), inArray(orderItems.status, WAITING_ITEM)))
    .returning({ id: orderItems.id });
  const ids = moved.map((m) => m.id);
  await deductStock(tx, ids);
  await setOrderStatus(tx, o, "shipped", actor, note, stamp, ids);
  invalidateCatalog();
  return lockOrder(tx, { id: o.id });
}

/**
 * 고른 상품만 출고. 남은 상품을 전부 골랐으면 주문 전체 출고와 같다.
 * 일부만 나가면 그 상품만 '배송'이 되고 주문은 '준비'로 남는다. 주문의 운송장 칸에는 가장 최근 운송장을 적는다.
 */
export async function shipItems(tx: Tx, order: Order, itemIds: number[], s: Shipment, actor: Actor, note?: string) {
  if (!s.carrier.trim() || !s.trackingNo.trim()) throw badRequest("택배사와 운송장번호를 입력하세요.");
  if (order.status !== "paid" && order.status !== "preparing") throw conflict("NOT_PREPARING", "입금·준비 상태인 주문만 배송 처리할 수 있습니다.");
  const items = await tx.select().from(orderItems).where(eq(orderItems.orderId, order.id)).orderBy(orderItems.id).for("update");
  const waiting = items.filter((i) => WAITING_ITEM.includes(i.status as ItemStatus));
  const pick = waiting.filter((i) => itemIds.includes(i.id));
  if (!pick.length) throw badRequest("출고할 상품이 없습니다 (이미 출고했거나 취소된 상품).");
  if (pick.length === waiting.length) return shipOrder(tx, order, s, actor, note);

  let o = order;
  if (o.status === "paid") o = await prepareOrder(tx, o, actor);
  const stamp = { carrier: s.carrier.trim(), trackingNo: s.trackingNo.trim(), shippedAt: s.shippedAt ?? new Date() };
  const ids = pick.map((i) => i.id);
  await tx.update(orderItems).set({ status: "shipped", ...stamp }).where(inArray(orderItems.id, ids));
  await deductStock(tx, ids);
  const line = `부분 출고 ${stamp.carrier} ${stamp.trackingNo} : ${pick.map((i) => i.productName + (i.optionName ? `(${i.optionName})` : "")).join(", ")}`;
  await tx
    .update(orders)
    .set({ ...stamp, adminMemo: appendMemo(o.adminMemo, line) })
    .where(eq(orders.id, o.id));
  await recordStatus(tx, [{ orderId: o.id, from: o.status }], o.status, actor, note ? `${note} · ${line}` : line);
  queueOrderMail("shipped", o.id, ids);
  invalidateCatalog();
  return lockOrder(tx, { id: o.id });
}

/** 부분 출고 주문(주문은 입금·준비)에서 이미 나간 상품만 '완료'. 완료로 바꾼 상품 수 */
export async function completeShippedItems(tx: Tx, order: Order, actor: Actor, note = "나간 상품 배송완료 (부분 출고)") {
  if (order.status !== "paid" && order.status !== "preparing") throw conflict("NOT_SHIPPED", "배송 상태인 주문만 완료로 바꿀 수 있습니다.");
  const done = await setItems(tx, order.id, ["shipped"], "delivered");
  if (!done.length) throw conflict("NOT_SHIPPED", "배송 중인 상품이 없습니다.");
  await recordStatus(tx, [{ orderId: order.id, from: order.status }], order.status, actor, note);
  return done.length;
}

/**
 * 부분 출고 주문에 아직 안 나간 상품이 더 없으면(남은 상품을 취소·반품 처리한 경우) 주문을 '배송' 또는 '완료'로 넘긴다.
 * 넘겼으면 true
 */
export async function settlePartial(tx: Tx, order: Order, actor: Actor, note?: string) {
  if (order.status !== "paid" && order.status !== "preparing") return false;
  const rows = await tx.select({ status: orderItems.status }).from(orderItems).where(eq(orderItems.orderId, order.id));
  const st = rows.map((r) => r.status as ItemStatus);
  if (st.some((x) => x === "pending_payment" || WAITING_ITEM.includes(x))) return false;
  if (st.includes("shipped")) await setOrderStatus(tx, order, "shipped", actor, note, {}, false);
  else if (st.includes("delivered")) await setOrderStatus(tx, order, "delivered", actor, note, { deliveredAt: new Date() });
  else return false;
  return true;
}

/** 배송 → 완료 */
export async function completeOrder(tx: Tx, order: Order, actor: Actor, note?: string) {
  if (order.status !== "shipped") throw conflict("NOT_SHIPPED", "배송 상태인 주문만 완료로 바꿀 수 있습니다.");
  await setItems(tx, order.id, ["shipped"], "delivered");
  await setOrderStatus(tx, order, "delivered", actor, note, { deliveredAt: new Date() });
}

/**
 * 결제 전 주문 취소: 입금전 관리의 '취소', 무통장 입금기한 경과, 카드 결제 기한 경과, 고객의 결제 전 취소.
 * 받은 돈이 없고 모든 상품이 '주문' 상태여야 한다. 쓴 적립금과 쿠폰을 돌려준다
 * (돌려주지 않으면 결제 안 된 주문에 쿠폰이 묶여 사라진다).
 */
export async function cancelUnpaid(tx: Tx, order: Order, actor: Actor, reason: string) {
  if (order.status !== "pending_payment" || order.receiptPrice > 0) throw conflict("NOT_CANCELABLE", "입금 전 주문만 이렇게 취소할 수 있습니다.");
  const [{ other }] = await tx
    // 교환 전 줄(상태 '교환')은 빼고 본다: 입금 전에 교환한 주문도 기한이 지나면 취소된다
    .select({ other: sql<number>`count(*) filter (where ${orderItems.status} <> 'pending_payment' and ${orderItems.exchangeRole} is distinct from 'old')::int` })
    .from(orderItems)
    .where(eq(orderItems.orderId, order.id));
  if (Number(other) > 0) throw conflict("NOT_CANCELABLE", "상품별로 처리된 주문은 주문 상세에서 취소하세요.");
  // 취소 철회 때 되돌릴 수 있게 직전 상태를 남긴다 (돌려주는 쿠폰의 할인액·대상 상품 포함)
  const usedCoupons = await tx
    .select({ id: customerCoupons.id, discount: customerCoupons.usedDiscount, productId: customerCoupons.usedProductId })
    .from(customerCoupons)
    .where(eq(customerCoupons.usedOrderId, order.id));
  const moved = await setItems(tx, order.id, ["pending_payment"], "cancelled");
  await setOrderStatus(tx, order, "cancelled", actor, reason, {
    cancelledAt: new Date(),
    cancelReason: reason,
    adminMemo: appendMemo(order.adminMemo, reason),
    cancelSnapshot: { status: "pending_payment", items: moved.map((m) => ({ id: m.id, status: "pending_payment" as const })), coupons: usedCoupons },
  });
  await restoreUsedPoints(tx, order, reason);
  await releaseOrderCoupons(tx, order.id);
  return recalcOrder(tx, order.id);
}

/**
 * 상품을 배송·완료로 바꾼 뒤의 주문 상태. 교환 전 줄과 취소·반품·품절 상품은 빼고 남은 상품으로 정한다.
 * - 아직 안 나간 상품(주문·입금·준비)이 하나라도 있으면 '준비' (부분 출고)
 * - 모두 완료면 '완료', 그 밖에는 '배송'
 * 남은 상품이 없으면 null (전체 취소는 부르는 쪽에서 따로 처리한다)
 */
export function itemsOrderStatus(items: { status: string; exchangeRole: string | null }[]): OrderStatus | null {
  const live = items.filter((i) => i.exchangeRole !== "old" && (ORDER_STEPS as string[]).includes(i.status)).map((i) => i.status as OrderStatus);
  if (!live.length) return null;
  if (live.some((s) => s === "pending_payment" || s === "paid" || s === "preparing")) return "preparing";
  return live.every((s) => s === "delivered") ? "delivered" : "shipped";
}

/**
 * 주문 상세의 상품별 상태 변경.
 * - 수량 변경: 창고재고에서 이미 뺀 상품이면 차이만큼 재고를 맞춘다
 * - 주문·취소·반품·품절로 바꾸면 뺐던 재고를 되돌리고, 배송·완료로 바꾸면 아직 안 뺀 재고를 뺀다
 * - 모든 상품이 취소류가 되면 주문을 '취소'로 하고 쓴 적립금을 돌려준다 (현금 환불은 관리자가 따로 하고 환불액 입력)
 * - 주문·입금·준비로 바꾸면 주문 상태도 그 상태가 된다 ('교환'은 여기서 바꿀 수 없다 — 교환 처리 창)
 * - 배송·완료로 바꾸면 주문 상태는 남은 상품 전체를 보고 정한다 (itemsOrderStatus):
 *   아직 안 나간 상품이 있으면 주문은 '준비'로 남고(부분 출고), 모두 나갔으면 '배송', 모두 완료면 '완료'
 * - 입금 전 주문을 입금 이후 상태로 바꾸면 받은 금액·입금일시를 채운다 (카드 주문은 재고 확인)
 * - 배송으로 바꿀 때는 운송장(shipment)을 상품마다 적는다. 운송장이 이미 있는 상품(완료 → 배송 되돌리기 등)은 비워도 된다
 */
export async function changeItemStatus(
  tx: Tx,
  order: Order,
  input: { itemIds: number[]; to: ItemStatus; quantities?: Record<number, number>; shipment?: Shipment },
  actor: Actor,
) {
  const items = await tx.select().from(orderItems).where(eq(orderItems.orderId, order.id)).for("update");
  const chosen = items.filter((i) => input.itemIds.includes(i.id));
  if (!chosen.length) throw badRequest("처리할 상품을 선택하세요.");
  // 교환은 교환 처리 창(admin/exchange.ts)에서만 한다. 상태만 '교환'으로 바꾸면 교환 상품·차액·기록이 남지 않는다
  if (input.to === "exchanged") throw badRequest("교환은 주문 상세의 [교환] 버튼으로 교환 처리 창을 열어 접수하세요.");
  if (chosen.some((i) => i.exchangeRole === "old")) throw badRequest("교환 전 상품은 상태나 수량을 바꿀 수 없습니다.");
  if (order.status === "cancelled" && input.to !== "cancelled") throw conflict("ORDER_CANCELLED", "취소된 주문은 상품 상태를 바꿀 수 없습니다.");

  const toPaidLike = (["paid", "preparing", "shipped", "delivered"] as ItemStatus[]).includes(input.to);
  if (order.status === "pending_payment" && order.receiptPrice === 0 && toPaidLike) await assertCardStock(tx, order);

  const notes: string[] = [];
  for (const it of chosen) {
    const q = input.quantities?.[it.id];
    if (q != null && q !== it.quantity) {
      if (!Number.isInteger(q) || q < 1) throw badRequest("수량은 1 이상이어야 합니다.");
      if (it.stockUsed) {
        await tx
          .update(schema.productVariants)
          .set({ stock: sql`${schema.productVariants.stock} + ${it.quantity - q}` })
          .where(and(eq(schema.productVariants.id, it.variantId), eq(schema.productVariants.trackStock, true)));
      }
      await tx.update(orderItems).set({ quantity: q, lineTotal: it.unitPrice * q }).where(eq(orderItems.id, it.id));
      notes.push(`${it.productName}${it.optionName ? `(${it.optionName})` : ""} 수량 ${it.quantity} → ${q}`);
    }
  }
  const ids = chosen.map((c) => c.id);
  if ((RESTOCK_STATUSES as readonly string[]).includes(input.to)) await restoreStock(tx, ids);
  await tx.update(orderItems).set({ status: input.to }).where(inArray(orderItems.id, ids));
  if (input.to === "shipped") {
    const s = input.shipment;
    if (s) {
      if (!s.carrier.trim() || !s.trackingNo.trim()) throw badRequest("택배사와 운송장번호를 입력하세요.");
      // 고른 상품에 이번 운송장을 적고, 주문의 운송장 칸에는 가장 최근 운송장을 둔다 (상품별 출고와 같다)
      const stamp = { carrier: s.carrier.trim(), trackingNo: s.trackingNo.trim(), shippedAt: s.shippedAt ?? new Date() };
      await tx.update(orderItems).set(stamp).where(inArray(orderItems.id, ids));
      await tx.update(orders).set(stamp).where(eq(orders.id, order.id));
      notes.push(`운송장 ${stamp.carrier} ${stamp.trackingNo}`);
    } else {
      // 운송장 없이 바꿀 수 있는 것은 이미 운송장이 있는 상품뿐이다. 어느 상품에도 없고 주문에만 있으면(예전 주문) 그것을 상품에 옮겨 적는다.
      // 상품별 운송장이 하나라도 있는 주문(부분 출고)의 주문 칸은 먼저 나간 상품의 것이라 옮겨 적지 않는다
      const bare = chosen.filter((c) => !c.trackingNo).map((c) => c.id);
      if (bare.length) {
        const legacy = !items.some((i) => i.trackingNo);
        if (!legacy || !order.carrier || !order.trackingNo) throw badRequest("운송장이 없는 상품입니다. 택배사와 운송장번호를 입력하세요.");
        await tx
          .update(orderItems)
          .set({ carrier: order.carrier, trackingNo: order.trackingNo, shippedAt: order.shippedAt ?? new Date() })
          .where(inArray(orderItems.id, bare));
      }
    }
  }
  if ((SHIPPED_STATUSES as readonly string[]).includes(input.to)) await deductStock(tx, ids);
  notes.push(`${chosen.map((c) => c.productName + (c.optionName ? `(${c.optionName})` : "")).join(", ")} → ${adminStatusLabel[input.to]}`);

  const after = await tx.select({ status: orderItems.status, exchangeRole: orderItems.exchangeRole }).from(orderItems).where(eq(orderItems.orderId, order.id));
  // 교환 전 줄은 빼고 본다 (교환 상품까지 모두 취소되면 주문 취소)
  const allCancelled = after.filter((i) => i.exchangeRole !== "old").every((i) => CANCEL_ITEM.includes(i.status as ItemStatus));
  const note = notes.join(" · ");
  // 배송·완료로 바꿀 때 주문 상태는 고른 상품이 아니라 남은 상품 전체로 정한다 (다른 상품이 아직 준비 중이면 주문은 '준비')
  const shippedLike = (SHIPPED_STATUSES as readonly string[]).includes(input.to);
  const orderTo: OrderStatus = (shippedLike ? itemsOrderStatus(after) : null) ?? (input.to as OrderStatus);
  /** 일부만 나가고 안 나간 상품이 남았다 */
  const partial = shippedLike && orderTo === "preparing";

  if (allCancelled) {
    if (order.status !== "cancelled") {
      await setOrderStatus(tx, order, "cancelled", actor, note, {
        cancelledAt: new Date(),
        cancelReason: "관리자 취소",
        // 취소 철회 때 되돌릴 직전 상태: 이번에 바꾼 상품만 (먼저 취소·반품된 상품은 그대로 둔다). 쿠폰은 돌려주지 않으므로 비워 둔다
        cancelSnapshot: { status: order.status, items: chosen.map((c) => ({ id: c.id, status: c.status as ItemStatus })), coupons: [] },
      });
    }
    // 관리자 전체 취소: 쓴 적립금은 자동으로 돌려준다 (한 번만)
    await restoreUsedPoints(tx, order, "관리자 취소 (사용 적립금 반환)");
  } else if (!CANCEL_ITEM.includes(input.to) && order.status !== orderTo) {
    const extra: Partial<Order> = {};
    if (order.status === "pending_payment" && order.receiptPrice === 0 && toPaidLike) {
      // 입금액·입금일시 자동 입력
      const a = await computeAmounts(tx, order);
      extra.receiptPrice = Math.max(0, a.misu);
      extra.paidAt = order.paidAt ?? new Date();
    }
    if (orderTo === "delivered") extra.deliveredAt = new Date();
    // 일부만 나가 주문이 '준비'로 남는 경우: 아직 안 나간 주문·입금 상품도 준비로 맞춘다 (입금 → 준비 처리와 같게)
    if (partial) await setItems(tx, order.id, ["pending_payment", "paid"], "preparing");
    // 운송장을 넣어 배송으로 바꿨으면 안내 메일에는 이번에 나간 상품만 적는다
    await setOrderStatus(tx, order, orderTo, actor, note, extra, input.to === "shipped" && input.shipment ? ids : undefined);
    // 주문이 '배송'이 되지 않는 부분 출고도 이번에 나간 상품은 안내한다 (상품별 출고와 같다)
    if (partial && input.to === "shipped" && input.shipment) queueOrderMail("shipped", order.id, ids);
  } else if (partial && input.to === "shipped" && input.shipment) {
    // 이미 '준비'인 주문에서 일부만 더 나간 경우: 주문 상태는 그대로, 기록과 안내만 남긴다
    await recordStatus(tx, [{ orderId: order.id, from: order.status }], order.status, actor, note);
    queueOrderMail("shipped", order.id, ids);
  } else if (!(await settlePartial(tx, order, actor, note))) {
    await recordStatus(tx, [{ orderId: order.id, from: order.status }], order.status, actor, note);
  }
  invalidateCatalog();
  return recalcOrder(tx, order.id);
}

export type ReceiptInput = {
  depositorName: string;
  receiptPrice: number;
  paidAt: Date | null;
  refundPrice: number;
  carrier: string;
  trackingNo: string;
  shippedAt: Date | null;
};

/**
 * 결제상세 저장. 값을 그대로 저장하고,
 * 미수금이 0 이 된 입금 전 주문은 '입금', 택배사·송장이 들어간 입금/준비 주문은 '배송'으로 바꾼다.
 */
export async function saveReceipt(tx: Tx, order: Order, input: ReceiptInput, actor: Actor) {
  if (order.status === "pending_payment" && input.receiptPrice > order.receiptPrice) await assertCardStock(tx, order);
  await tx
    .update(orders)
    .set({
      depositorName: input.depositorName || null,
      receiptPrice: input.receiptPrice,
      paidAt: input.paidAt,
      refundPrice: input.refundPrice,
      carrier: input.carrier || null,
      trackingNo: input.trackingNo || null,
      shippedAt: input.shippedAt,
    })
    .where(eq(orders.id, order.id));
  let o = await recalcOrder(tx, order.id);
  if (o.misu === 0 && o.status === "pending_payment") {
    await setItems(tx, o.id, ["pending_payment"], "paid");
    await setOrderStatus(tx, o, "paid", actor, "결제상세 저장 (미수금 0)", { paidAt: o.paidAt ?? new Date() });
    o = await lockOrder(tx, { id: o.id });
  }
  // 부분 출고 주문의 운송장 칸에는 먼저 나간 운송장이 들어 있다. 그대로 저장한 것은 새 출고가 아니다
  const [{ sent }] = await tx
    .select({ sent: sql<number>`count(*) filter (where ${orderItems.status} in ('shipped','delivered'))::int` })
    .from(orderItems)
    .where(eq(orderItems.orderId, order.id));
  const sameAsBefore = Number(sent) > 0 && input.trackingNo === (order.trackingNo ?? "");
  if (input.carrier && input.trackingNo && !sameAsBefore && (o.status === "paid" || o.status === "preparing")) {
    await shipOrder(tx, o, { carrier: input.carrier, trackingNo: input.trackingNo, shippedAt: input.shippedAt }, actor, "결제상세 저장 (송장 입력)");
  }
  return recalcOrder(tx, order.id);
}

/** 주문 한 건을 트랜잭션으로 처리 */
export async function withOrder<T>(orderNo: string, fn: (tx: Tx, order: Order) => Promise<T>) {
  return db.transaction(async (tx) => fn(tx, await lockOrder(tx, { orderNo })));
}
