// 주문 상품 옵션 변경 (배송 전 교환): 같은 상품의 다른 선택옵션(색상·사이즈 등)으로 바꾼다.
//
// - 고객: 마이페이지·비회원 주문조회에서 상품이 '주문'·'입금'일 때만, 같은 가격의 옵션으로만 바꾼다.
//   ('준비'부터는 포장을 시작했을 수 있다. 결제가 끝난 카드 주문은 차액만 더 받을 방법이 없다)
// - 관리자: '배송' 전(주문·입금·준비)이면 바꾸고, 가격이 다른 옵션도 고를 수 있다. 미수금이 다시 계산되고,
//   추가 결제·환불은 관리자가 따로 처리한다. 입금 전 무통장 주문은 입금 안내 금액(bankTransfer.amount)이 새 미수금으로 바뀐다.
// - 상품 한 줄(수량 전체)을 바꾼다. 다른 상품으로의 교환은 하지 않는다 (상품 쿠폰·할인이 상품에 묶여 있다).
// - 재고: 재고 판정 잠금 아래에서 새 옵션의 가용재고를 확인하고, 예약을 원래 옵션에서 새 옵션으로 옮긴다
//   (예약은 order_items 의 variant_id 로 계산되므로 variant_id 만 바꾸면 옮겨진다).
// - 기록: 주문 이력·상점메모에 "옵션 변경: A → B" 를 남긴다. 관리자 목록의 '옵션 변경' 표시는 이 이력으로 찾는다.
import { and, eq } from "drizzle-orm";
import { db, schema, type Tx } from "@/lib/db";
import { effectivePrice, optionSurcharge } from "@/lib/price-rules";
import { isCard, type ItemStatus } from "@/lib/shop-types";
import { badRequest, conflict, notFound } from "./errors";
import { appendMemo, lockOrder, recalcOrder } from "./order-flow";
import { hasCardAttempt } from "./orders";
import { recordStatus, type Actor } from "./records";
import { availableStock, lockStock } from "./stock";

const { orders, orderItems, productVariants, products } = schema;
type Order = typeof orders.$inferSelect;
type Conn = Tx | typeof db;

/** 주문 이력에 남기는 머리말. 관리자 목록의 '옵션 변경' 표시가 이것으로 찾는다 */
export const OPTION_CHANGE_NOTE = "옵션 변경:";

/** 고객이 바꿀 수 있는 상품 상태 */
const CUSTOMER_ITEM: ItemStatus[] = ["pending_payment", "paid"];
/** 관리자가 바꿀 수 있는 상품 상태 (배송 전) */
const ADMIN_ITEM: ItemStatus[] = ["pending_payment", "paid", "preparing"];

export type OptionChoice = {
  variantId: number;
  optionName: string;
  /** 바꾸면 이 상품 한 줄의 새 단가 */
  unitPrice: number;
  /** 지금 단가와의 차이 (양수 = 더 비쌈) */
  priceDiff: number;
  current: boolean;
  /** 고를 수 없는 이유. null 이면 고를 수 있다 */
  disabled: string | null;
};

export type OptionChangeInfo = {
  itemId: number;
  productName: string;
  optionName: string;
  quantity: number;
  unitPrice: number;
  /** 이 상품을 바꿀 수 없는 이유. null 이면 아래 choices 에서 고른다 */
  blocked: string | null;
  choices: OptionChoice[];
};

const statusText: Partial<Record<ItemStatus, string>> = { preparing: "상품 준비 중", shipped: "배송 중", delivered: "배송 완료" };

/** 주문 단위로 옵션을 바꿀 수 없는 이유 */
function orderBlocker(order: Order, admin: boolean) {
  if (order.status === "cancelled" || order.status === "expired") return "취소된 주문입니다.";
  if (order.refundNeeded || order.payIssue) return admin ? "'환불 필요'·'결제 확인 필요' 표시를 먼저 정리하세요." : "결제 확인 중인 주문입니다. 고객센터로 문의해 주세요.";
  if (!["pending_payment", "paid", "preparing"].includes(order.status)) return admin ? "배송이 시작된 주문입니다." : "이미 배송이 시작된 주문입니다. 교환은 고객센터로 문의해 주세요.";
  return null;
}

/** 이 상품 한 줄을 어떤 옵션으로 바꿀 수 있는지 */
export async function optionChoices(conn: Conn, order: Order, itemId: number, admin: boolean): Promise<OptionChangeInfo> {
  const [it] = await conn.select().from(orderItems).where(and(eq(orderItems.id, itemId), eq(orderItems.orderId, order.id)));
  if (!it) throw notFound("주문 상품");
  const info: OptionChangeInfo = {
    itemId: it.id,
    productName: it.productName,
    optionName: it.optionName,
    quantity: it.quantity,
    unitPrice: it.unitPrice,
    blocked: null,
    choices: [],
  };
  const status = it.status as ItemStatus;
  const [product] = await conn.select().from(products).where(eq(products.id, it.productId));
  const variants = await conn.select().from(productVariants).where(eq(productVariants.productId, it.productId)).orderBy(productVariants.sort, productVariants.id);
  const cur = variants.find((v) => v.id === it.variantId);

  info.blocked =
    orderBlocker(order, admin) ??
    (!(admin ? ADMIN_ITEM : CUSTOMER_ITEM).includes(status) || it.stockUsed
      ? admin
        ? "배송 전 상품만 바꿀 수 있습니다."
        : `${statusText[status] ?? "처리된"} 상품이라 옵션을 바꿀 수 없습니다. 고객센터로 문의해 주세요.`
      : null) ??
    (!product || !cur || cur.kind !== "option" ? "옵션을 바꿀 수 있는 상품이 아닙니다." : null) ??
    (!admin && (product.status !== "active" || product.deletedAt) ? "지금 판매하지 않는 상품이라 옵션을 바꿀 수 없습니다." : null);
  // 고를 수 있는 옵션: 노출 중이고 옵션 목록에서 지우지 않은 것
  const others = variants.filter((v) => v.kind === "option" && v.active && !v.deletedAt && v.id !== it.variantId);
  if (!info.blocked && !others.length) info.blocked = "고를 수 있는 다른 옵션이 없습니다.";
  if (info.blocked || !product || !cur) return info;

  // 새 단가 = 지금 단가 − 원래 옵션 추가금 + 새 옵션 추가금 (주문 때의 할인가를 그대로 두고 추가금 차이만 반영)
  const selling = effectivePrice(product);
  const surcharge = (delta: number) => optionSurcharge(product.price, selling, delta);
  const avail = await availableStock(conn, others.map((v) => v.id));
  // 결제 전 카드 주문은 재고를 잡지 않으니, 같은 주문의 다른 줄이 그 옵션을 잡고 있는지만 더 본다
  const sameOrder = await conn.select({ variantId: orderItems.variantId, quantity: orderItems.quantity, status: orderItems.status }).from(orderItems).where(eq(orderItems.orderId, order.id));
  const unpaidCard = order.status === "pending_payment" && isCard(order.paymentMethod) && order.receiptPrice === 0;
  const payWindowOpen = unpaidCard && hasCardAttempt(order.cardAttempts);

  info.choices = [cur, ...others].map((v) => {
    const unitPrice = v.id === cur.id ? it.unitPrice : Math.max(0, it.unitPrice - surcharge(cur.priceDelta) + surcharge(v.priceDelta));
    const priceDiff = unitPrice - it.unitPrice;
    let disabled: string | null = null;
    if (v.id === cur.id) disabled = "지금 옵션";
    else {
      let left = avail.get(v.id) ?? 0;
      // 결제 전 카드 주문의 다른 줄은 예약에 잡히지 않았으니 여기서 뺀다
      if (unpaidCard) left -= sameOrder.filter((s) => s.variantId === v.id && ["pending_payment", "paid", "preparing"].includes(s.status)).reduce((n, s) => n + s.quantity, 0);
      if (left < it.quantity) disabled = "품절";
      else if (priceDiff !== 0 && !admin) disabled = "가격이 다른 옵션은 고객센터로 문의해 주세요";
      else if (priceDiff !== 0 && payWindowOpen) disabled = "결제창을 연 카드 주문은 가격이 다른 옵션으로 바꿀 수 없습니다";
    }
    return { variantId: v.id, optionName: v.optionName, unitPrice, priceDiff, current: v.id === cur.id, disabled };
  });
  return info;
}

/**
 * 옵션 변경 실행. 주문 행을 잠근 트랜잭션 안에서 부른다. fromVariantId 가 지금 옵션과 다르면(이미 바뀜) 막는다.
 * 반환: 바뀐 내용 (이력에 남긴 문장)
 */
export async function changeItemOption(
  tx: Tx,
  order: Order,
  input: { itemId: number; fromVariantId: number; toVariantId: number },
  actor: Actor,
  by: string,
) {
  const admin = actor.type === "admin";
  await lockStock(tx);
  const [it] = await tx.select().from(orderItems).where(and(eq(orderItems.id, input.itemId), eq(orderItems.orderId, order.id))).for("update");
  if (!it) throw notFound("주문 상품");
  if (it.variantId !== input.fromVariantId) throw conflict("OPTION_CHANGED", "옵션이 이미 바뀌었습니다. 새로고침 후 다시 확인해 주세요.");
  const info = await optionChoices(tx, order, it.id, admin);
  if (info.blocked) throw conflict("OPTION_NOT_CHANGEABLE", info.blocked);
  const pick = info.choices.find((c) => c.variantId === input.toVariantId);
  if (!pick) throw badRequest("고를 수 없는 옵션입니다.");
  if (pick.disabled) throw conflict("OPTION_NOT_CHANGEABLE", pick.current ? "지금과 같은 옵션입니다." : `고를 수 없는 옵션입니다 (${pick.disabled}).`);

  await tx
    .update(orderItems)
    // 단가는 옵션 추가금 차이만큼만 바뀐다 → 저장해 둔 옵션 추가금(option_price)도 같이 옮긴다 (교환 때 판매가와 나누는 기준)
    .set({
      variantId: pick.variantId,
      optionName: pick.optionName,
      unitPrice: pick.unitPrice,
      lineTotal: pick.unitPrice * it.quantity,
      ...(it.optionPrice != null ? { optionPrice: it.optionPrice + pick.priceDiff } : {}),
    })
    .where(eq(orderItems.id, it.id));
  const price = pick.priceDiff ? ` · 단가 ${it.unitPrice.toLocaleString("ko-KR")}원 → ${pick.unitPrice.toLocaleString("ko-KR")}원` : "";
  const line = `${OPTION_CHANGE_NOTE} ${it.productName} ${it.optionName || "기본"} → ${pick.optionName}${price} (${by})`;
  const now = await lockOrder(tx, { id: order.id });
  await tx.update(orders).set({ adminMemo: appendMemo(now.adminMemo, line) }).where(eq(orders.id, order.id));
  await recordStatus(tx, [{ orderId: order.id, from: now.status }], now.status, actor, line);
  await recalcOrder(tx, order.id);
  return { line, priceDiff: pick.priceDiff * it.quantity };
}
