// 판매 조건·배송비 계산 (DB 없이): 수량 제한 문구 · 쿠폰 제외 상품 · 상품별 배송비 · 배송비 무료 쿠폰과 부분 취소.
import { describe, expect, it } from "vitest";
import { computeCoupons, couponBlocker, couponExcludedCount, describeRule, type CouponLine, type CouponRule } from "./coupon-calc";
import { exchangeQuote, orderAmounts, type AmountItem, type AmountOrder } from "./exchange-calc";
import { qtyHint, qtyLimitIssue } from "./qty-rules";
import { lineShippingExtra, productShippingText, shippingCouponOf, shippingParts } from "./shipping-calc";

const policy = { baseFee: 3000, freeThreshold: 50000 };

const rule = (over: Partial<CouponRule>): CouponRule => ({
  id: 1,
  couponId: 1,
  name: "쿠폰",
  scope: "order",
  kind: "percent",
  value: 10,
  maxDiscount: 0,
  truncUnit: 1,
  minMode: "none",
  minOrder: 0,
  calcBase: "after",
  sameLimit: 1,
  payMethods: [],
  eligibleProductIds: [1, 2, 3],
  ...over,
});

const line = (productId: number, unitPrice: number, quantity = 1, couponExcluded = false): CouponLine => ({ productId, unitPrice, listUnitPrice: unitPrice, quantity, couponExcluded });

describe("수량 제한", () => {
  it("최소·최대를 벗어나면 이유를, 맞으면 null 을 준다 (최대 0 = 제한 없음)", () => {
    expect(qtyLimitIssue({ minQty: 2, maxQty: 5 }, 1)).toBe("2개부터 살 수 있습니다.");
    expect(qtyLimitIssue({ minQty: 2, maxQty: 5 }, 2)).toBeNull();
    expect(qtyLimitIssue({ minQty: 2, maxQty: 5 }, 5)).toBeNull();
    expect(qtyLimitIssue({ minQty: 2, maxQty: 5 }, 6)).toBe("한 번에 최대 5개까지 살 수 있습니다.");
    expect(qtyLimitIssue({ minQty: 1, maxQty: 0 }, 999)).toBeNull();
  });

  it("안내 문구는 제한이 있을 때만 나온다", () => {
    expect(qtyHint({ minQty: 2, maxQty: 5 })).toBe("최소 2개부터 · 한 번에 최대 5개");
    expect(qtyHint({ minQty: 1, maxQty: 3 })).toBe("한 번에 최대 3개");
    expect(qtyHint({ minQty: 4, maxQty: 0 })).toBe("최소 4개부터");
    expect(qtyHint({ minQty: 1, maxQty: 0 })).toBeNull();
  });
});

describe("쿠폰 제외 상품", () => {
  it("제외 상품 금액은 할인 대상에서 빠진다", () => {
    const lines = [line(1, 20000), line(2, 30000, 1, true)];
    const r = computeCoupons(lines, [rule({})], { order: 1, items: {} }, "bank");
    // 20,000원의 10% 만 (50,000원의 10% 가 아니다)
    expect(r).toMatchObject({ orderDiscount: 2000, total: 2000, errors: {} });
    expect(couponExcludedCount(lines)).toBe(1);
  });

  it("최소 주문 금액도 제외 상품을 빼고 따진다", () => {
    const lines = [line(1, 20000), line(2, 30000, 1, true)];
    const min = rule({ minMode: "order", minOrder: 30000 });
    expect(couponBlocker(min, lines, "bank")).toBe("주문 상품 금액이 30,000원 이상이어야 합니다.");
    expect(computeCoupons(lines, [min], { order: 1, items: {} }, "bank").total).toBe(0);
    // 제외 상품이 아니면 50,000원으로 조건을 채운다
    expect(couponBlocker(min, [line(1, 20000), line(2, 30000)], "bank")).toBeNull();
  });

  it("정액 쿠폰은 쿠폰을 쓸 수 있는 상품 금액까지만 깎는다", () => {
    const r = computeCoupons([line(1, 3000), line(2, 30000, 1, true)], [rule({ kind: "amount", value: 5000 })], { order: 1, items: {} }, "bank");
    expect(r.orderDiscount).toBe(3000);
  });

  it("제외 상품에는 상품 쿠폰을 쓸 수 없고, 제외 상품만 담았으면 주문서 쿠폰도 쓸 수 없다", () => {
    const item = rule({ id: 2, scope: "item" });
    const lines = [line(1, 20000), line(2, 30000, 1, true)];
    expect(couponBlocker(item, lines, "bank", 2)).toBe("쿠폰을 쓸 수 없는 상품입니다.");
    expect(couponBlocker(item, lines, "bank", 1)).toBeNull();
    expect(computeCoupons(lines, [item], { order: null, items: { 2: 2 } }, "bank")).toMatchObject({ total: 0, errors: { 2: "쿠폰을 쓸 수 없는 상품입니다." } });
    expect(couponBlocker(rule({}), [line(2, 30000, 1, true)], "bank")).toBe("쿠폰을 쓸 수 있는 상품이 없습니다.");
  });
});

describe("상품별 배송비", () => {
  it("기본 배송비: 무료배송 기준을 넘거나 모든 상품이 무료배송 상품이면 0", () => {
    expect(shippingParts(policy, [{ shippingType: "default" }], 20000)).toEqual({ base: 3000, extra: 0 });
    expect(shippingParts(policy, [{ shippingType: "default" }], 50000)).toEqual({ base: 0, extra: 0 });
    expect(shippingParts(policy, [{ shippingType: "free" }, { shippingType: "free" }], 20000)).toEqual({ base: 0, extra: 0 });
    // 무료배송 상품과 일반 상품을 같이 담으면 기본 배송비는 그대로 (기준 금액에는 무료배송 상품 금액도 들어간다)
    expect(shippingParts(policy, [{ shippingType: "free" }, { shippingType: "default" }], 20000)).toEqual({ base: 3000, extra: 0 });
    expect(shippingParts(policy, [{ shippingType: "free" }, { shippingType: "default" }], 60000)).toEqual({ base: 0, extra: 0 });
    expect(shippingParts(policy, [], 0)).toEqual({ base: 0, extra: 0 });
  });

  it("개별 배송비: 줄마다 한 번, 무료배송 기준을 넘어도 붙는다", () => {
    const bulky = { shippingType: "extra", shippingExtra: 5000 };
    expect(shippingParts(policy, [bulky], 20000)).toEqual({ base: 3000, extra: 5000 });
    expect(shippingParts(policy, [bulky, bulky, { shippingType: "default" }], 90000)).toEqual({ base: 0, extra: 10000 });
    // 무료배송 상품과 같이 담아도 개별 배송비 상품이 있으면 기본 배송비를 따진다
    expect(shippingParts(policy, [bulky, { shippingType: "free" }], 20000)).toEqual({ base: 3000, extra: 5000 });
    // 수량과 상관없이 한 번, 추가옵션 줄에는 붙지 않는다
    expect(lineShippingExtra("option", "extra", 5000)).toBe(5000);
    expect(lineShippingExtra("supply", "extra", 5000)).toBe(0);
    expect(lineShippingExtra("option", "default", 5000)).toBe(0);
  });

  it("상품 화면의 배송비 문구", () => {
    expect(productShippingText({ shippingType: "free", shippingExtra: 0 }, policy)).toBe("무료배송");
    expect(productShippingText({ shippingType: "default", shippingExtra: 0 }, policy)).toBe("3,000원 (50,000원 이상 구매 시 무료)");
    expect(productShippingText({ shippingType: "extra", shippingExtra: 5000 }, policy)).toBe("3,000원 (50,000원 이상 구매 시 무료) + 이 상품 개별 배송비 5,000원");
    expect(productShippingText({ shippingType: "default", shippingExtra: 0 }, { baseFee: 3000, freeThreshold: 0 })).toBe("무료배송");
  });
});

describe("배송비 무료 쿠폰", () => {
  const ship = rule({ kind: "shipping", value: 1 });

  it("기본 배송비만큼만 할인한다 (상품 금액은 깎지 않는다)", () => {
    const r = computeCoupons([line(1, 20000)], [ship], { order: 1, items: {} }, "bank", 3000);
    expect(r).toMatchObject({ orderDiscount: 0, shippingDiscount: 3000, total: 3000, uses: [{ id: 1, discount: 3000, productId: null }], errors: {} });
    expect(describeRule(ship)).toBe("주문서 쿠폰 · 배송비 무료");
  });

  it("배송비가 없는 주문에는 쓸 수 없다", () => {
    expect(couponBlocker(ship, [line(1, 60000)], "bank", undefined, 0)).toBe("배송비가 없는 주문입니다.");
    const r = computeCoupons([line(1, 60000)], [ship], { order: 1, items: {} }, "bank", 0);
    expect(r).toMatchObject({ total: 0, uses: [], errors: { 1: "배송비가 없는 주문입니다." } });
  });

  it("상품 쿠폰 자리에는 쓸 수 없다", () => {
    const r = computeCoupons([line(1, 20000)], [rule({ kind: "shipping", scope: "item" })], { order: null, items: { 1: 1 } }, "bank", 3000);
    expect(r.total).toBe(0);
    expect(Object.keys(r.errors)).toEqual(["1"]);
  });

  it("상품 쿠폰과 같이 쓰면 두 할인을 더한다", () => {
    const item = rule({ id: 2, couponId: 2, scope: "item" });
    const r = computeCoupons([line(1, 20000)], [ship, item], { order: 1, items: { 1: 2 } }, "bank", 3000);
    expect(r).toMatchObject({ itemDiscounts: { 1: 2000 }, shippingDiscount: 3000, total: 5000 });
  });

  const order = (over: Partial<AmountOrder> = {}): AmountOrder => ({ couponDiscount: 3000, remoteFee: 0, pointsUsed: 0, receiptPrice: 0, refundPrice: 0, extraFee: 0, exchangeAdjust: 0, ...over });
  const item = (unitPrice: number, status = "paid", over: Partial<AmountItem> = {}): AmountItem => ({ unitPrice, quantity: 1, status, ...over });
  const withCoupon = { ...policy, shippingCoupon: 3000 };

  it("주문 금액: 배송비는 붙고 쿠폰이 그만큼 깎는다", () => {
    const a = orderAmounts([item(10000), item(15000)], order(), withCoupon, 0);
    expect(a).toMatchObject({ itemsPrice: 25000, shippingNow: 3000, couponNow: 3000, misu: 25000 });
  });

  it("부분 취소: 배송비와 쿠폰 몫이 그대로 맞물려 남은 상품 금액만 남는다", () => {
    const a = orderAmounts([item(10000), item(15000, "cancelled")], order({ receiptPrice: 25000 }), withCoupon, 0);
    expect(a).toMatchObject({ itemsPrice: 10000, cancelPrice: 15000, shippingNow: 3000, couponNow: 3000, misu: -15000 });
  });

  it("전체 취소: 배송비도 쿠폰도 0, 받은 돈 전부가 돌려줄 금액 (음수 결제 금액 없음)", () => {
    const a = orderAmounts([item(10000, "cancelled"), item(15000, "cancelled")], order({ receiptPrice: 25000 }), withCoupon, 0);
    expect(a).toMatchObject({ itemsPrice: 0, shippingNow: 0, couponNow: 0, misu: -25000 });
  });

  it("부분 취소로 기본 배송비가 없어지면(남은 상품이 모두 무료배송 상품) 쿠폰 몫도 같이 없어진다", () => {
    const items = [item(10000, "cancelled"), item(15000, "paid", { shippingType: "free" })];
    const a = orderAmounts(items, order({ receiptPrice: 25000 }), withCoupon, 0);
    expect(a).toMatchObject({ itemsPrice: 15000, shippingNow: 0, couponNow: 0, misu: -10000 });
  });

  it("상품 쿠폰 몫은 남은 상품 금액까지만, 배송비 쿠폰 몫은 따로 센다", () => {
    // 쿠폰 할인 8,000 = 상품 쿠폰 5,000 + 배송비 3,000. 4,000원짜리만 남으면 상품 쿠폰은 4,000원까지
    const a = orderAmounts([item(4000), item(20000, "cancelled")], order({ couponDiscount: 8000 }), withCoupon, 0);
    expect(a).toMatchObject({ couponNow: 4000 + 3000, misu: 4000 + 3000 - 7000 });
    expect(a.misu).toBeGreaterThanOrEqual(0);
  });

  it("개별 배송비와 도서산간 추가배송비는 쿠폰을 써도 그대로 받는다", () => {
    const a = orderAmounts([item(10000, "paid", { shippingType: "extra", shippingExtra: 5000 })], order({ remoteFee: 4000 }), withCoupon, 0);
    expect(a).toMatchObject({ shippingNow: 3000 + 5000 + 4000, shippingProductExtra: 5000, couponNow: 3000, misu: 10000 + 9000 });
  });

  it("주문에 남긴 정책에서 쿠폰 몫을 읽는다", () => {
    expect(shippingCouponOf({ shippingPolicy: { baseFee: 3000, freeThreshold: 50000, shippingCoupon: 3000 } })).toBe(3000);
    expect(shippingCouponOf({ shippingPolicy: { baseFee: 3000, freeThreshold: 50000 } })).toBe(0);
    expect(shippingCouponOf({ shippingPolicy: null })).toBe(0);
  });
});

describe("상품별 배송비와 주문 금액 다시 계산", () => {
  const order: AmountOrder = { couponDiscount: 0, remoteFee: 0, pointsUsed: 0, receiptPrice: 0, refundPrice: 0, extraFee: 0, exchangeAdjust: 0 };

  it("개별 배송비 상품을 취소하면 그 배송비도 빠진다", () => {
    const bulky: AmountItem = { unitPrice: 30000, quantity: 2, status: "paid", shippingType: "extra", shippingExtra: 5000 };
    const plain: AmountItem = { unitPrice: 10000, quantity: 1, status: "paid" };
    expect(orderAmounts([bulky, plain], order, policy, 0)).toMatchObject({ shippingNow: 5000, misu: 75000 });
    expect(orderAmounts([{ ...bulky, status: "cancelled" }, plain], order, policy, 0)).toMatchObject({ shippingNow: 3000, misu: 13000 });
  });

  it("일반 상품을 취소해 무료배송 상품만 남으면 기본 배송비가 빠진다", () => {
    const free: AmountItem = { unitPrice: 10000, quantity: 1, status: "paid", shippingType: "free" };
    const plain: AmountItem = { unitPrice: 10000, quantity: 1, status: "paid" };
    expect(orderAmounts([free, plain], order, policy, 0).shippingNow).toBe(3000);
    expect(orderAmounts([free, { ...plain, status: "cancelled" }], order, policy, 0).shippingNow).toBe(0);
  });

  it("교환해도 배송비는 처음 주문한 줄 기준으로 남는다 (무료배송 상품·개별 배송비)", () => {
    const items = [
      { id: 1, productId: 1, unitPrice: 20000, quantity: 2, status: "paid", shippingType: "free" },
      { id: 2, productId: 2, unitPrice: 30000, quantity: 1, status: "paid", shippingType: "extra", shippingExtra: 5000 },
    ];
    const base = { items, order, policy, pointsReturnedRaw: 0, fee: 0 };
    // 개별 배송비 상품을 같은 값의 다른 상품으로 교환: 차액 없음 (개별 배송비가 사라지지 않는다)
    expect(exchangeQuote({ ...base, olds: [{ itemId: 2, qty: 1 }], news: [{ unitPrice: 30000, quantity: 1 }] }).diff).toBe(0);
    // 무료배송 상품 2개 중 1개만 교환: 나눈 줄도 무료배송 상품으로 남아 기본 배송비가 새로 붙지 않는다
    const freeOnly = { ...base, items: [items[0]] };
    const q = exchangeQuote({ ...freeOnly, olds: [{ itemId: 1, qty: 1 }], news: [{ unitPrice: 20000, quantity: 1 }] });
    expect(q).toMatchObject({ diff: 0, misuBefore: 40000, misuAfter: 40000 });
  });
});
