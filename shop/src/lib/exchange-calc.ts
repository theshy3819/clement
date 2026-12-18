// 주문 금액(미수금)과 교환 차액 계산. 관리자 교환 처리 창(화면)과 서버(order-flow.ts, admin/exchange.ts)가 이 파일 하나를 같이 쓴다.
// DB·서버 모듈을 부르지 않는 순수 함수만 둔다 (단위 테스트: exchange-calc.test.ts).
//
// 교환 규칙
// - 교환 전 상품 줄은 지우지 않고 상태 exchanged + exchange_role 'old' → 금액 합계에서 빠진다
// - 교환 상품은 같은 주문에 새 줄(exchange_role 'new')로 들어간다 → 차액만큼만 미수금이 바뀐다
// - 쿠폰·적립금은 주문 단위라 주문에 그대로 남는다 (상품 쿠폰 몫은 '교환 상품으로 이전'으로 보여 준다).
//   교환 상품 금액이 작아 쿠폰을 다 못 쓰게 되면 그 몫이 '옮기지 못한 할인'
// - 배송비(무료배송 기준)는 교환 전 금액 기준 (orders.exchange_adjust) → 교환 때문에 기본 배송비가 바뀌지 않는다
// - 교환 배송비(고객 부담)는 orders.extra_fee 에 더한다
// - 상품별 배송비(무료배송 상품·개별 배송비)는 처음 주문한 줄 기준: 교환 전 줄은 배송비 판단에 남기고 교환 상품 줄은 보지 않는다
//   → 교환 때문에 기본 배송비·개별 배송비가 바뀌지 않는다
import { optionSurcharge } from "@/lib/price-rules";
import { shippingParts, type ShipLine } from "@/lib/shipping-calc";
import type { ItemStatus } from "@/lib/shop-types";

export type ExchangeRole = "old" | "new";

/** 정상 금액으로 치는 상품 상태 (교환 전 줄은 따로 뺀다) */
export const NORMAL_STATUSES: ItemStatus[] = ["pending_payment", "paid", "preparing", "shipped", "delivered", "exchanged"];
/** 취소 금액으로 치는 상품 상태 */
export const CANCEL_STATUSES: ItemStatus[] = ["cancelled", "returned", "soldout"];
/** 교환할 수 있는 상품 상태 (주문·입금·준비·배송·완료) */
export const EXCHANGEABLE_STATUSES: ItemStatus[] = ["pending_payment", "paid", "preparing", "shipped", "delivered"];

export const isExchangeable = (i: { status: string; exchangeRole?: string | null }) =>
  i.exchangeRole !== "old" && (EXCHANGEABLE_STATUSES as string[]).includes(i.status);

/** 금액 합계에서 빠지는 교환 전 줄 */
export const isExchangedOld = (i: { status: string; exchangeRole?: string | null }) => i.status === "exchanged" && i.exchangeRole === "old";

/**
 * 화면에서 숨기는 교환 전 줄 (교환 처리 창으로 바꿔 보낸 원래 상품). 내용은 관리자 주문 상세의 '교환 내역'에만 나온다.
 * 상태만 '교환'으로 남은 줄(exchange_role 없음)은 바꿔 보낸 상품 줄이 따로 없으므로 숨기지 않는다.
 * SQL 로 거르는 곳은 같은 규칙의 lib/server/visible-items.ts visibleItemSql 을 쓴다.
 */
export const isPreExchangeItem = (i: { exchangeRole?: string | null }) => i.exchangeRole === "old";

/** 화면에 보일 주문상품 줄. 교환 전 줄을 빼되, 다 빠지면 목록이 비지 않게 그대로 둔다 */
export function visibleOrderItems<T extends { exchangeRole?: string | null }>(items: T[]): T[] {
  const shown = items.filter((i) => !isPreExchangeItem(i));
  return shown.length ? shown : items;
}

export type AmountItem = {
  unitPrice: number;
  quantity: number;
  status: string;
  exchangeRole?: string | null;
  /** 회원 등급 할인 (개당). 단가에는 이미 빠져 있다. 무료배송 기준만 할인 전 금액으로 본다 (lib/grade-calc.ts) */
  gradeDiscount?: number;
  /** 주문 당시 상품의 배송비 방식과 이 줄의 개별 배송비 (lib/shipping-calc.ts). 없으면 기본 배송비를 따르는 줄 */
  shippingType?: string | null;
  shippingExtra?: number | null;
};

export type AmountOrder = {
  couponDiscount: number;
  remoteFee: number;
  pointsUsed: number;
  receiptPrice: number;
  refundPrice: number;
  extraFee: number;
  exchangeAdjust: number;
};

export type Policy = {
  baseFee: number;
  freeThreshold: number;
  /** 주문할 때 배송비 무료 쿠폰으로 면제한 기본 배송비 (orders.coupon_discount 에 들어 있는 몫). 없으면 0 */
  shippingCoupon?: number;
};

export type Amounts = {
  /** 정상 상품 금액 (교환 전 줄 제외) */
  itemsPrice: number;
  /** 지금 배송비 = 기본 배송비 + 상품 개별 배송비 + 도서산간 (정상 상품이 없으면 0) */
  shippingNow: number;
  /** shippingNow 중 상품 개별 배송비 */
  shippingProductExtra: number;
  /** 추가 배송비 (교환 배송비 누적) */
  extraFee: number;
  couponNow: number;
  /** 돌려준 사용 적립금 */
  pointsReturned: number;
  cancelPrice: number;
  misu: number;
};

/**
 * 금액 다시 계산.
 * 미수금 = (정상 상품 + 배송비 + 추가 배송비) − 쿠폰 − (받은 금액 + 쓴 적립금 − 돌려준 적립금 − 환불액). 음수면 돌려줘야 할 금액.
 * pointsReturnedRaw: 적립금 원장에서 이 주문으로 돌려준 합계 (order_use_cancel·refund)
 */
export function orderAmounts(items: AmountItem[], order: AmountOrder, policy: Policy, pointsReturnedRaw: number): Amounts {
  let itemsPrice = 0;
  let cancelPrice = 0;
  /** 정상 상품의 등급 할인 합계 (배송비 기준에만 더한다) */
  let gradeOff = 0;
  /** 배송비를 따질 줄: 처음 주문한 줄 가운데 취소되지 않은 것 (교환 전 줄 포함, 교환 상품 줄 제외) */
  const shipLines: ShipLine[] = [];
  for (const i of items) {
    if (isExchangedOld(i)) {
      shipLines.push(i);
      continue;
    }
    if ((NORMAL_STATUSES as string[]).includes(i.status)) {
      itemsPrice += i.unitPrice * i.quantity;
      gradeOff += (i.gradeDiscount ?? 0) * i.quantity;
      if (i.exchangeRole !== "new") shipLines.push(i);
    } else if ((CANCEL_STATUSES as string[]).includes(i.status)) cancelPrice += i.unitPrice * i.quantity;
  }
  // 무료배송 기준은 등급 할인 전 금액 (등급 할인 때문에 배송비가 붙지 않게)
  const basis = Math.max(0, itemsPrice + gradeOff + order.exchangeAdjust);
  // 교환 상품 줄만 남은 예전 주문 등 따질 줄이 없으면 기본 배송비를 따르는 줄 하나로 본다
  const ship = itemsPrice > 0 ? shippingParts(policy, shipLines.length ? shipLines : [{}], basis || itemsPrice) : { base: 0, extra: 0 };
  const shippingNow = itemsPrice > 0 ? ship.base + ship.extra + order.remoteFee : 0;
  // 쿠폰 할인 = 상품 쿠폰 몫(정상 상품 금액까지) + 배송비 무료 쿠폰 몫(지금 기본 배송비까지).
  // 부분 취소로 기본 배송비가 없어지면 배송비 쿠폰 몫도 같이 없어져 결제 금액이 음수가 되지 않는다
  const shipCoupon = Math.min(Math.max(0, policy.shippingCoupon ?? 0), order.couponDiscount);
  const couponNow = itemsPrice > 0 ? Math.min(order.couponDiscount - shipCoupon, itemsPrice) + Math.min(shipCoupon, ship.base) : 0;
  const pointsReturned = Math.min(order.pointsUsed, Math.max(0, pointsReturnedRaw));
  const misu =
    itemsPrice + shippingNow + order.extraFee - couponNow - (order.receiptPrice + order.pointsUsed - pointsReturned - order.refundPrice);
  return { itemsPrice, shippingNow, shippingProductExtra: ship.extra, extraFee: order.extraFee, couponNow, pointsReturned, cancelPrice, misu };
}

// ---------------------------------------------------------------- 단가

/**
 * 주문상품 단가를 판매가와 품목추가금액으로 나눈다.
 * optionPrice(주문 당시 추가금)가 없는 주문상품은 지금 옵션 추가금으로 추정한다 (상품 할인율 반영).
 */
export function splitUnit(
  unitPrice: number,
  optionPrice: number | null,
  now: { kind: string; listPrice: number; sellingPrice: number; delta: number } | null,
): { base: number; surcharge: number; estimated: boolean } {
  if (optionPrice != null) return { base: unitPrice - optionPrice, surcharge: optionPrice, estimated: false };
  if (!now || now.kind === "supply") return { base: unitPrice, surcharge: 0, estimated: !now };
  const surcharge = Math.min(unitPrice, optionSurcharge(now.listPrice, now.sellingPrice, now.delta));
  return { base: unitPrice - surcharge, surcharge, estimated: true };
}

/**
 * 동일상품 교환 단가: 주문 당시 판매가 기준으로 옵션 추가금이 달라진 만큼만 바뀐다.
 * - 같은 옵션이면 원래 단가 그대로 (차액 0)
 * - 선택옵션: 주문 당시 판매가(base) + 새 옵션 추가금(주문 당시 할인율 반영)
 * - 추가옵션: 새 추가옵션 가격
 */
export function sameProductUnitPrice(p: {
  oldUnit: number;
  oldBase: number;
  sameVariant: boolean;
  kind: string;
  listPrice: number;
  newDelta: number;
}): { unitPrice: number; base: number; surcharge: number } {
  if (p.sameVariant) return { unitPrice: p.oldUnit, base: p.oldBase, surcharge: p.oldUnit - p.oldBase };
  if (p.kind === "supply") return { unitPrice: p.newDelta, base: p.newDelta, surcharge: 0 };
  const surcharge = optionSurcharge(p.listPrice, p.oldBase, p.newDelta);
  return { unitPrice: Math.max(0, p.oldBase + surcharge), base: p.oldBase, surcharge };
}

// ---------------------------------------------------------------- 교환 차액

export type QuoteItem = AmountItem & { id: number; productId: number };
export type QuoteOld = { itemId: number; qty: number };
export type QuoteNew = { unitPrice: number; quantity: number };

/** 교환수량만큼 줄을 나누는 방법: 전부면 그 줄이 교환 전 줄이 되고, 일부면 원래 줄 수량을 줄이고 교환 전 줄을 새로 만든다 */
export function splitPlan(lineQty: number, exQty: number): { whole: boolean; keepQty: number; moveQty: number } {
  if (!Number.isInteger(exQty) || exQty < 1 || exQty > lineQty) throw new RangeError(`교환수량은 1 ~ ${lineQty} 사이여야 합니다.`);
  return { whole: exQty === lineQty, keepQty: lineQty - exQty, moveQty: exQty };
}

/** 상품 쿠폰 몫: 일부 수량만 교환하면 floor(할인 × 교환수량 / 원래수량) */
export const discountShare = (discount: number, productQty: number, exQty: number) =>
  productQty > 0 ? Math.floor((discount * Math.min(exQty, productQty)) / productQty) : 0;

export type Quote = {
  /** 교환 전 상품금액 = Σ(주문상품 단가 × 교환수량) */
  beforeAmount: number;
  /** 교환 상품금액 */
  afterAmount: number;
  /** 교환 전 상품에 붙은 상품별 할인 (상품 쿠폰 몫) */
  discount: number;
  /** 교환 상품으로 옮긴 할인 */
  discountMoved: number;
  /** 옮기지 못한 할인 (교환 상품 금액이 작아 쿠폰이 줄어든 몫) */
  discountLost: number;
  fee: number;
  /**
   * 주문의 배송비 기준 조정(orders.exchange_adjust)에 더할 값 = 교환 전 − 교환 상품 금액.
   * 교환 전 상품에 걸려 있던 등급 할인도 더한다 (교환 상품 줄에는 등급 할인 표시가 없어 기준에서 빠지기 때문)
   */
  adjust: number;
  /** 결제 예정 차액 = 교환 뒤 미수금 − 교환 전 미수금. 양수 = 고객 추가 결제, 음수 = 환불 */
  diff: number;
  misuBefore: number;
  misuAfter: number;
};

/**
 * 교환 차액. 교환 전과 뒤의 주문을 orderAmounts 로 각각 계산해 미수금 차이를 낸다 → 서버가 저장한 뒤의 미수금 변화와 같다.
 * discounts: 상품 id → 그 주문에서 그 상품에 쓴 상품 쿠폰 할인
 */
export function exchangeQuote(input: {
  items: QuoteItem[];
  order: AmountOrder;
  policy: Policy;
  pointsReturnedRaw: number;
  olds: QuoteOld[];
  news: QuoteNew[];
  fee: number;
  discounts?: Record<number, number>;
}): Quote {
  const byId = new Map(input.items.map((i) => [i.id, i]));
  let beforeAmount = 0;
  /** 교환 전 상품에 걸려 있던 등급 할인 (배송비 기준 유지용) */
  let beforeGrade = 0;
  const after: AmountItem[] = input.items.map((i) => ({ ...i }));
  const afterById = new Map(input.items.map((i, k) => [i.id, after[k]]));
  const exQtyByProduct = new Map<number, number>();
  for (const o of input.olds) {
    const it = byId.get(o.itemId);
    if (!it) throw new RangeError("주문상품을 찾을 수 없습니다.");
    const plan = splitPlan(it.quantity, o.qty);
    beforeAmount += it.unitPrice * o.qty;
    beforeGrade += (it.gradeDiscount ?? 0) * o.qty;
    exQtyByProduct.set(it.productId, (exQtyByProduct.get(it.productId) ?? 0) + o.qty);
    const row = afterById.get(o.itemId)!;
    if (plan.whole) {
      row.status = "exchanged";
      row.exchangeRole = "old";
    } else {
      row.quantity = plan.keepQty;
      // 나눈 교환 전 줄: 배송비 방식은 원래 줄과 같고, 개별 배송비는 원래 줄에 한 번만 남는다
      after.push({ unitPrice: it.unitPrice, quantity: plan.moveQty, status: "exchanged", exchangeRole: "old", shippingType: it.shippingType });
    }
  }
  let afterAmount = 0;
  for (const n of input.news) {
    afterAmount += n.unitPrice * n.quantity;
    after.push({ unitPrice: n.unitPrice, quantity: n.quantity, status: "preparing", exchangeRole: "new" });
  }
  const fee = Math.max(0, Math.trunc(input.fee));

  // 상품 쿠폰 몫: 그 상품의 정상 수량 중 교환수량 비율
  let discount = 0;
  for (const [productId, exQty] of exQtyByProduct) {
    const d = input.discounts?.[productId] ?? 0;
    if (!d) continue;
    const productQty = input.items
      .filter((i) => i.productId === productId && !isExchangedOld(i) && (NORMAL_STATUSES as string[]).includes(i.status))
      .reduce((s, i) => s + i.quantity, 0);
    discount += discountShare(d, productQty, exQty);
  }

  const adjust = beforeAmount + beforeGrade - afterAmount;
  const orderAfter: AmountOrder = {
    ...input.order,
    extraFee: input.order.extraFee + fee,
    exchangeAdjust: input.order.exchangeAdjust + adjust,
  };
  const a0 = orderAmounts(input.items, input.order, input.policy, input.pointsReturnedRaw);
  const a1 = orderAmounts(after, orderAfter, input.policy, input.pointsReturnedRaw);
  const discountLost = Math.max(0, a0.couponNow - a1.couponNow);
  return {
    beforeAmount,
    afterAmount,
    discount,
    discountMoved: Math.max(0, discount - discountLost),
    discountLost,
    fee,
    adjust,
    diff: a1.misu - a0.misu,
    misuBefore: a0.misu,
    misuAfter: a1.misu,
  };
}

/** 차액 안내 문구 */
export const diffLabel = (diff: number) =>
  diff > 0 ? `고객 추가 결제 ${diff.toLocaleString("ko-KR")}원` : diff < 0 ? `고객 환불 ${(-diff).toLocaleString("ko-KR")}원` : "차액 없음";

/** 재고를 다시 더할 교환 전 줄: '돌아온 상품 재고 복원'을 골랐고 이미 창고재고에서 뺀 줄만 */
export const restockTargets = <T extends { stockUsed: boolean }>(olds: T[], restock: boolean) => (restock ? olds.filter((o) => o.stockUsed) : []);

const itemText = (i: { productName: string; optionName: string; quantity: number }) =>
  `${i.productName}${i.optionName && i.optionName !== "기본" ? ` [${i.optionName}]` : ""} ${i.quantity}개`;

/** 주문 처리 이력 한 줄: "2026-12-16 14:05 홍길동 동일상품 교환: A [M] 1개 → A [L] 1개, 추가 결제 1,000원 (교환 배송비 3,000원 포함), 돌아온 상품 재고 복원" */
export function exchangeNote(p: {
  at: Date;
  adminName: string;
  mode: "same" | "other" | "mixed";
  olds: { productName: string; optionName: string; quantity: number }[];
  news: { productName: string; optionName: string; quantity: number }[];
  diff: number;
  fee: number;
  restocked: boolean;
}) {
  const at = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })
    .format(p.at)
    .replace("T", " ");
  const kind = p.mode === "same" ? "동일상품 교환" : p.mode === "other" ? "다른 상품 교환" : "교환";
  const money = p.diff > 0 ? `추가 결제 ${p.diff.toLocaleString("ko-KR")}원` : p.diff < 0 ? `환불 ${(-p.diff).toLocaleString("ko-KR")}원` : "차액 없음";
  const fee = p.fee > 0 ? ` (교환 배송비 ${p.fee.toLocaleString("ko-KR")}원 포함)` : "";
  return `${at} ${p.adminName} ${kind}: ${p.olds.map(itemText).join(", ")} → ${p.news.map(itemText).join(", ")}, ${money}${fee}${p.restocked ? ", 돌아온 상품 재고 복원" : ""}`;
}
