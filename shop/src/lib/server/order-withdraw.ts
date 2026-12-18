// 주문 취소 철회: 취소된 주문을 취소 직전 상태로 되돌린다.
//
// - 단위: 주문 전체. 일부 상품만 취소된 주문은 주문 상세의 상품 상태 버튼으로 되돌린다.
// - 되돌릴 상태: 취소할 때 남긴 orders.cancel_snapshot. 이 칸이 생기기 전에 취소된 주문은
//   주문 이력의 직전 주문 상태로 추정한다 (취소 상품 → 그 상태, 운송장이 있는 상품은 배송).
// - 재고: 다시 예약·차감한다. 부족하면 막는다 (결제 전 카드 주문은 원래 재고를 잡지 않으므로 따지지 않는다).
// - 적립금·쿠폰: 취소 때 돌려준 것을 다시 사용 처리한다. 고객이 이미 썼으면 막는다.
// - 돈이 나간 주문(환불액 입력·적립금 환불·환불 필요·결제 확인 필요·결제 정리 완료)은 막는다.
//   결제사 쪽 취소는 되돌릴 수 없어, 되살리면 받지 않은 돈이 받은 것으로 남는다.
// - 입금 전으로 돌아가는 주문은 기한을 지금부터 다시 준다 (그대로면 cron 이 바로 다시 취소).
//   무통장은 설정의 입금기한(pay.bankDeadlineHours), 카드는 WITHDRAW_CARD_HOLD_HOURS (평소의 결제 대기 시간보다 넉넉하게).
// - 고객이 결제 전에 직접 취소했거나 카드 결제 기한이 지나 취소된 주문은 상품이 장바구니로 되돌아가 있다.
//   철회를 막지는 않지만, 같은 상품이 장바구니에도 남아 있을 수 있다고 미리보기(warnings)에서 알린다.
// - 교환이 있었던 주문: 취소 때의 기록이 있으면 그대로 되돌린다 (교환 전 줄은 건드리지 않는다). 기록이 없으면 막는다.
// - 고객에게 알림은 보내지 않는다. 철회한 뒤 관리자가 따로 연락해야 한다 (알림 발송은 알림 기능과 함께 붙인다).
import { and, desc, eq, inArray, isNotNull, ne, sql } from "drizzle-orm";
import { db, schema, type Tx } from "@/lib/db";
import { adminStatusLabel, isCard, type ItemStatus, type OrderStatus } from "@/lib/shop-types";
import { markCouponsUsed } from "./coupons";
import { conflict } from "./errors";
import { appendMemo, CANCEL_ITEM, ORDER_STEPS, recalcOrder, setOrderStatus } from "./order-flow";
import { isRestoredCancel } from "./orders";
import { addPoints, lockCustomer, pointBalance } from "./points";
import { WITHDRAW_CARD_HOLD_HOURS } from "./pricing";
import type { Actor } from "./records";
import { getSettings } from "./settings";
import { availableStock, deductStock, lockStock, RESERVING_STATUSES, SHIPPED_STATUSES } from "./stock";

const { orderItems, orderStatusHistory, pointLedger, customerCoupons, coupons } = schema;
type Order = typeof schema.orders.$inferSelect;
type Conn = Tx | typeof db;

export type WithdrawPlan = {
  /** 철회할 수 없는 이유. 비어 있으면 철회할 수 있다 */
  blockers: string[];
  /** 막지는 않지만 관리자가 알고 눌러야 하는 것 (확인 화면에 그대로 보여 준다) */
  warnings: string[];
  /** 되돌아갈 주문 상태 */
  toStatus: OrderStatus | null;
  /** 취소 때 남긴 기록으로 되돌리는지 (false 면 주문 이력으로 추정) */
  exact: boolean;
  items: { id: number; name: string; quantity: number; from: ItemStatus; to: ItemStatus }[];
  /** 다시 잡히는 재고. deduct = 창고재고에서 바로 뺌 (배송·완료), reserve = 예약 (가용재고만 줄어듦) */
  stock: { name: string; quantity: number; kind: "reserve" | "deduct" }[];
  /** 다시 차감할 적립금 */
  points: number;
  coupons: { id: number; name: string; discount: number; productId: number | null }[];
  /** 입금 전으로 돌아갈 때 새로 주는 기한 */
  expiresAt: string | null;
  receiptPrice: number;
};

const itemName = (i: { productName: string; optionName: string }) => i.productName + (i.optionName ? `(${i.optionName})` : "");
const paidLike = (s: OrderStatus) => s !== "pending_payment";

/** 스냅샷이 없는 주문: 주문 이력에서 취소 직전 주문 상태 */
async function statusBeforeCancel(conn: Conn, order: Order): Promise<OrderStatus> {
  const [h] = await conn
    .select({ from: orderStatusHistory.fromStatus })
    .from(orderStatusHistory)
    .where(and(eq(orderStatusHistory.orderId, order.id), eq(orderStatusHistory.toStatus, "cancelled"), isNotNull(orderStatusHistory.fromStatus), ne(orderStatusHistory.fromStatus, "cancelled")))
    .orderBy(desc(orderStatusHistory.id))
    .limit(1);
  return h?.from ?? (order.receiptPrice > 0 ? "paid" : "pending_payment");
}

/**
 * 취소 철회 계획. 금액·재고·적립금·쿠폰은 모두 DB 값으로 따진다.
 * bankDeadlineHours: 무통장 입금기한(설정). 트랜잭션 안에서 부를 때는 밖에서 읽어 넘긴다 (설정 조회는 다른 연결을 쓴다)
 */
export async function planWithdraw(conn: Conn, order: Order, bankDeadlineHours?: number): Promise<WithdrawPlan> {
  const plan: WithdrawPlan = { blockers: [], warnings: [], toStatus: null, exact: !!order.cancelSnapshot, items: [], stock: [], points: 0, coupons: [], expiresAt: null, receiptPrice: order.receiptPrice };
  if (order.status !== "cancelled") {
    plan.blockers.push("취소된 주문이 아닙니다. (이미 철회했거나 상태가 바뀌었습니다)");
    return plan;
  }

  // ---- 되돌릴 상태
  const rows = await conn.select().from(orderItems).where(eq(orderItems.orderId, order.id)).orderBy(orderItems.id);
  const snap = order.cancelSnapshot;
  const toStatus = snap?.status ?? (await statusBeforeCancel(conn, order));
  if (!ORDER_STEPS.includes(toStatus)) {
    plan.blockers.push("취소 전 상태를 알 수 없는 주문입니다.");
    return plan;
  }
  plan.toStatus = toStatus;
  for (const it of rows) {
    const now = it.status as ItemStatus;
    let to: ItemStatus | undefined;
    if (snap) {
      if (CANCEL_ITEM.includes(now)) to = snap.items.find((s) => s.id === it.id)?.status;
    } else if (now === "cancelled") {
      // 추정: 주문 상태를 따른다. 입금·준비 주문에서 먼저 나간 상품(운송장 있음)은 배송
      to = (toStatus === "paid" || toStatus === "preparing") && it.trackingNo ? "shipped" : (toStatus as ItemStatus);
    }
    if (to && !CANCEL_ITEM.includes(to)) plan.items.push({ id: it.id, name: itemName(it), quantity: it.quantity, from: now, to });
  }
  if (!plan.items.length) plan.blockers.push("되돌릴 상품이 없습니다.");
  // 교환이 있었던 주문: 취소 때의 기록(스냅샷)에는 교환 상품 줄의 직전 상태가 그대로 들어 있어 안전하게 되돌린다.
  // 교환 전 줄(상태 '교환')은 취소·철회 어느 쪽에서도 건드리지 않고, 교환 배송비·차액은 주문에 남아 미수금이 그대로 다시 계산된다.
  // 기록이 없어 이력으로 추정해야 하는 주문은 어느 줄이 교환 상품이고 무엇이 나갔는지 가릴 수 없으므로 막는다
  if (!snap && rows.some((r) => r.exchangeRole)) {
    plan.blockers.push("교환 처리한 주문인데 취소할 때의 기록이 없어 되돌릴 상태를 정할 수 없습니다. 주문 상세에서 상품 상태를 직접 바꿔 주세요.");
  }
  if (!plan.exact) plan.warnings.push("취소할 때의 기록이 없는 주문이라 주문 이력으로 되돌릴 상태를 추정했습니다. 철회한 뒤 상품 상태를 확인해 주세요.");
  if (isRestoredCancel(order.cancelReason)) {
    plan.warnings.push(
      order.cancelReason?.startsWith("고객")
        ? "고객이 결제 전에 직접 취소해 상품을 장바구니로 되돌린 주문입니다. 철회하면 같은 상품이 장바구니에도 남아 있을 수 있으니 고객에게 알려 주세요."
        : "카드 결제 기한이 지나 자동 취소되면서 상품을 장바구니로 되돌린 주문입니다. 철회하면 같은 상품이 장바구니에도 남아 있을 수 있으니 고객에게 알려 주세요.",
    );
  }

  // ---- 돈이 이미 나간 주문
  const [led] = await conn
    .select({
      refund: sql<number>`coalesce(sum(${pointLedger.delta}) filter (where ${pointLedger.kind} = 'refund'), 0)::int`,
      returned: sql<number>`coalesce(sum(${pointLedger.delta}) filter (where ${pointLedger.kind} = 'order_use_cancel'), 0)::int`,
    })
    .from(pointLedger)
    .where(eq(pointLedger.orderId, order.id));
  if (order.refundPrice > 0) plan.blockers.push(`환불액 ${order.refundPrice.toLocaleString("ko-KR")}원이 입력된 주문입니다. 환불한 주문은 철회할 수 없습니다.`);
  if (Number(led.refund) > 0) plan.blockers.push("적립금으로 환불한 주문입니다.");
  if (order.refundNeeded) plan.blockers.push("'환불 필요' 표시가 있는 주문입니다. 먼저 정리하세요.");
  if (order.payIssue) plan.blockers.push("'결제 확인 필요' 표시가 있는 주문입니다. 먼저 정리하세요.");
  if (order.cardAttempts?.closed) plan.blockers.push("카드 결제 취소(환불) 정리를 마친 주문입니다.");
  if (paidLike(toStatus) && order.receiptPrice === 0) plan.blockers.push("받은 금액이 0원이라 결제된 주문으로 되돌릴 수 없습니다.");

  // ---- 재고
  const unpaidCard = toStatus === "pending_payment" && isCard(order.paymentMethod) && order.receiptPrice === 0;
  const need = new Map<number, { name: string; qty: number }>();
  for (const p of plan.items) {
    const it = rows.find((r) => r.id === p.id)!;
    const deduct = (SHIPPED_STATUSES as readonly string[]).includes(p.to) && !it.stockUsed;
    const reserve = (RESERVING_STATUSES as readonly string[]).includes(p.to) && !it.stockUsed && !unpaidCard;
    if (!deduct && !reserve) continue;
    plan.stock.push({ name: p.name, quantity: it.quantity, kind: deduct ? "deduct" : "reserve" });
    const n = need.get(it.variantId) ?? { name: p.name, qty: 0 };
    n.qty += it.quantity;
    need.set(it.variantId, n);
  }
  const avail = await availableStock(conn, [...need.keys()]);
  const short = [...need].filter(([vid, n]) => (avail.get(vid) ?? 0) < n.qty);
  if (short.length) {
    plan.blockers.push(`재고가 부족합니다: ${short.map(([vid, n]) => `${n.name} (필요 ${n.qty}, 가용 ${Math.max(0, avail.get(vid) ?? 0)})`).join(", ")}`);
  }

  // ---- 적립금: 취소 때 돌려준 만큼 다시 차감
  if (order.customerId && order.pointsUsed > 0) {
    plan.points = Math.max(0, Math.min(order.pointsUsed, Number(led.returned)));
    if (plan.points > 0) {
      const bal = await pointBalance(order.customerId, conn);
      if (bal.available < plan.points) {
        plan.blockers.push(`고객 적립금이 부족합니다 (다시 차감할 ${plan.points.toLocaleString("ko-KR")}원, 잔액 ${Math.max(0, bal.available).toLocaleString("ko-KR")}원).`);
      }
    }
  }

  // ---- 쿠폰: 취소 때 돌려준 쿠폰을 다시 사용 처리
  let want: { id: number; discount: number; productId: number | null }[] = snap?.coupons ?? [];
  if (!snap && order.couponDiscount > 0) {
    const [{ n }] = await conn.select({ n: sql<number>`count(*)::int` }).from(customerCoupons).where(eq(customerCoupons.usedOrderId, order.id));
    if (!Number(n)) {
      if (order.customerCouponId) want = [{ id: order.customerCouponId, discount: order.couponDiscount, productId: null }];
      else plan.blockers.push("쓴 쿠폰을 찾을 수 없어 다시 사용 처리할 수 없습니다.");
    }
  }
  if (want.length) {
    const held = await conn
      .select({ id: customerCoupons.id, customerId: customerCoupons.customerId, usedOrderId: customerCoupons.usedOrderId, name: coupons.name })
      .from(customerCoupons)
      .innerJoin(coupons, eq(coupons.id, customerCoupons.couponId))
      .where(inArray(customerCoupons.id, want.map((w) => w.id)));
    for (const w of want) {
      const h = held.find((x) => x.id === w.id);
      if (!h || h.customerId !== order.customerId) plan.blockers.push("쓴 쿠폰이 회수·삭제되어 다시 사용 처리할 수 없습니다.");
      else if (h.usedOrderId && h.usedOrderId !== order.id) plan.blockers.push(`고객이 쿠폰 '${h.name}'을(를) 이미 다른 주문에 썼습니다.`);
      else if (!h.usedOrderId) plan.coupons.push({ ...w, name: h.name });
    }
  }

  // ---- 입금 전으로 돌아가면 기한을 새로 준다
  if (toStatus === "pending_payment") {
    const h = order.paymentMethod === "bank" ? (bankDeadlineHours ?? (await getSettings()).pay.bankDeadlineHours) : WITHDRAW_CARD_HOLD_HOURS;
    plan.expiresAt = new Date(Date.now() + h * 3600_000).toISOString();
  }
  return plan;
}

/**
 * 취소 철회 실행. 주문 행을 잠근 트랜잭션 안에서 부른다.
 * 주문이 '취소'가 아니면 막히므로 두 번 눌러도 재고·적립금이 두 번 움직이지 않는다.
 */
export async function withdrawCancel(tx: Tx, order: Order, actor: Actor, by = "", bankDeadlineHours?: number) {
  await lockStock(tx);
  if (order.customerId) await lockCustomer(tx, order.customerId);
  const plan = await planWithdraw(tx, order, bankDeadlineHours);
  if (plan.blockers.length || !plan.toStatus) throw conflict("NOT_WITHDRAWABLE", `취소 철회할 수 없습니다. ${plan.blockers.join(" / ")}`);
  const to = plan.toStatus;

  for (const st of new Set(plan.items.map((i) => i.to))) {
    await tx
      .update(orderItems)
      .set({ status: st })
      .where(inArray(orderItems.id, plan.items.filter((i) => i.to === st).map((i) => i.id)));
  }
  // 배송·완료로 돌아가는 상품은 취소 때 돌려놓은 창고재고를 다시 뺀다
  await deductStock(tx, plan.items.filter((i) => (SHIPPED_STATUSES as readonly string[]).includes(i.to)).map((i) => i.id));

  const line = `취소 철회 → ${adminStatusLabel[to as ItemStatus]}${by ? ` (${by})` : ""}`;
  const parts = [`취소 철회 (${plan.exact ? "취소 직전 상태" : "주문 이력으로 추정"})`];
  if (plan.points) parts.push(`적립금 ${plan.points.toLocaleString("ko-KR")}원 다시 사용`);
  if (plan.coupons.length) parts.push(`쿠폰 다시 사용: ${plan.coupons.map((c) => c.name).join(", ")}`);
  await setOrderStatus(
    tx,
    order,
    to,
    actor,
    parts.join(" · "),
    {
      cancelledAt: null,
      cancelReason: null,
      cancelSnapshot: null,
      adminMemo: appendMemo(order.adminMemo, line),
      ...(plan.expiresAt ? { expiresAt: new Date(plan.expiresAt) } : {}),
    },
    false, // 고객 메일은 보내지 않는다
  );
  if (plan.points && order.customerId) {
    // 돌려준 사용분을 되가져온다: '사용분 복원' 합계가 0 이 되어 미수금 계산과 다음 취소 때의 반환이 그대로 맞는다
    await addPoints(tx, { customerId: order.customerId, delta: -plan.points, kind: "order_use_cancel", orderId: order.id, memo: "취소 철회 (적립금 다시 사용)" });
  }
  if (plan.coupons.length) await markCouponsUsed(tx, order.id, plan.coupons);
  await recalcOrder(tx, order.id);
  return plan;
}
