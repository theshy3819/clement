// 교환 차액 계산 테스트 (npm test)
import assert from "node:assert/strict";
import { describe, it } from "vitest";
import {
  discountShare,
  exchangeNote,
  exchangeQuote,
  isExchangeable,
  orderAmounts,
  restockTargets,
  sameProductUnitPrice,
  splitPlan,
  splitUnit,
  type AmountOrder,
  type QuoteItem,
} from "./exchange-calc";

const policy = { baseFee: 3000, freeThreshold: 50000 };
/** 다 결제된 주문 (받은 금액 = 상품 + 배송비 − 쿠폰) */
const paidOrder = (items: QuoteItem[], o: Partial<AmountOrder> = {}): AmountOrder => {
  const base: AmountOrder = { couponDiscount: 0, remoteFee: 0, pointsUsed: 0, receiptPrice: 0, refundPrice: 0, extraFee: 0, exchangeAdjust: 0, ...o };
  const a = orderAmounts(items, base, policy, 0);
  return { ...base, receiptPrice: base.receiptPrice + a.misu };
};
const item = (id: number, productId: number, unitPrice: number, quantity: number, status = "delivered"): QuoteItem => ({
  id,
  productId,
  unitPrice,
  quantity,
  status,
  exchangeRole: null,
});

describe("orderAmounts", () => {
  it("교환 전 줄(old)은 빼고, 예전 '상태만 교환' 줄은 정상 금액으로 센다", () => {
    const o: AmountOrder = { couponDiscount: 0, remoteFee: 0, pointsUsed: 0, receiptPrice: 60000, refundPrice: 0, extraFee: 0, exchangeAdjust: 0 };
    const legacy = orderAmounts([{ unitPrice: 60000, quantity: 1, status: "exchanged", exchangeRole: null }], o, policy, 0);
    assert.equal(legacy.itemsPrice, 60000);
    assert.equal(legacy.misu, 0);
    const old = orderAmounts([{ unitPrice: 60000, quantity: 1, status: "exchanged", exchangeRole: "old" }], o, policy, 0);
    assert.equal(old.itemsPrice, 0);
  });

  it("배송비는 교환 전 금액 기준 (exchange_adjust)", () => {
    const o: AmountOrder = { couponDiscount: 0, remoteFee: 0, pointsUsed: 0, receiptPrice: 0, refundPrice: 0, extraFee: 0, exchangeAdjust: 20000 };
    // 지금 상품 40,000원이지만 교환 전 금액 60,000원 기준이라 무료배송
    assert.equal(orderAmounts([{ unitPrice: 40000, quantity: 1, status: "preparing" }], o, policy, 0).shippingNow, 0);
  });
});

describe("exchangeQuote", () => {
  it("① 동일상품·같은 옵션 → 차액 0", () => {
    const items = [item(1, 10, 59000, 1)];
    const order = paidOrder(items);
    const unit = sameProductUnitPrice({ oldUnit: 59000, oldBase: 59000, sameVariant: true, kind: "option", listPrice: 59000, newDelta: 0 });
    const q = exchangeQuote({ items, order, policy, pointsReturnedRaw: 0, olds: [{ itemId: 1, qty: 1 }], news: [{ unitPrice: unit.unitPrice, quantity: 1 }], fee: 0 });
    assert.equal(q.beforeAmount, 59000);
    assert.equal(q.afterAmount, 59000);
    assert.equal(q.diff, 0);
    assert.equal(q.misuAfter, 0);
  });

  it("② 동일상품·옵션 추가금 변경 → 추가금 차이만큼", () => {
    // 주문 당시 판매가 60,000 + 옵션(M) 0. L 옵션은 +5,000 (할인 없음)
    const items = [item(1, 10, 60000, 1)];
    const order = paidOrder(items);
    const old = splitUnit(60000, 0, null);
    const unit = sameProductUnitPrice({ oldUnit: 60000, oldBase: old.base, sameVariant: false, kind: "option", listPrice: 60000, newDelta: 5000 });
    assert.equal(unit.unitPrice, 65000);
    const q = exchangeQuote({ items, order, policy, pointsReturnedRaw: 0, olds: [{ itemId: 1, qty: 1 }], news: [{ unitPrice: unit.unitPrice, quantity: 1 }], fee: 0 });
    assert.equal(q.diff, 5000);

    // 주문 당시 30% 할인 중이었으면 추가금에도 같은 할인율 (+10,000 → +7,000)
    const disc = sameProductUnitPrice({ oldUnit: 70000, oldBase: 70000, sameVariant: false, kind: "option", listPrice: 100000, newDelta: 10000 });
    assert.equal(disc.unitPrice, 77000);
    // 추가금이 줄면 환불
    const down = sameProductUnitPrice({ oldUnit: 65000, oldBase: 60000, sameVariant: false, kind: "option", listPrice: 60000, newDelta: 0 });
    assert.equal(down.unitPrice, 60000);
  });

  it("예전 주문(optionPrice 없음)은 지금 옵션 추가금으로 판매가를 추정", () => {
    const s = splitUnit(63500, null, { kind: "option", listPrice: 100000, sellingPrice: 60000, delta: 5000 });
    // 40% 할인 → 5,000 추가금은 3,000
    assert.deepEqual(s, { base: 60500, surcharge: 3000, estimated: true });
  });

  it("③ 다른 상품 → 새 상품 금액 − 교환 전 금액", () => {
    const items = [item(1, 10, 59000, 1), item(2, 11, 30000, 1)];
    const order = paidOrder(items);
    const q = exchangeQuote({ items, order, policy, pointsReturnedRaw: 0, olds: [{ itemId: 1, qty: 1 }], news: [{ unitPrice: 49000, quantity: 1 }], fee: 0 });
    assert.equal(q.diff, -10000);
  });

  it("④ 일부 수량 교환 + 상품 쿠폰 할인 이전", () => {
    // 같은 상품 3개(각 20,000), 상품 쿠폰 3,000원. 1개만 교환
    const items = [item(1, 10, 20000, 3)];
    const order = paidOrder(items, { couponDiscount: 3000 });
    assert.deepEqual(splitPlan(3, 1), { whole: false, keepQty: 2, moveQty: 1 });
    assert.throws(() => splitPlan(3, 4));
    assert.equal(discountShare(3000, 3, 1), 1000);
    const q = exchangeQuote({
      items,
      order,
      policy,
      pointsReturnedRaw: 0,
      olds: [{ itemId: 1, qty: 1 }],
      news: [{ unitPrice: 20000, quantity: 1 }],
      fee: 0,
      discounts: { 10: 3000 },
    });
    assert.equal(q.beforeAmount, 20000);
    assert.equal(q.discount, 1000);
    assert.equal(q.discountMoved, 1000);
    assert.equal(q.discountLost, 0);
    assert.equal(q.diff, 0);
  });

  it("교환 상품 금액이 쿠폰보다 작아지면 옮기지 못한 할인만큼 덜 환불", () => {
    // 상품 5,000원, 쿠폰 4,000원 → 교환 상품 3,000원이면 쿠폰은 3,000원까지만
    const items = [item(1, 10, 5000, 1)];
    const order = paidOrder(items, { couponDiscount: 4000 });
    const q = exchangeQuote({
      items,
      order,
      policy: { baseFee: 3000, freeThreshold: 0 },
      pointsReturnedRaw: 0,
      olds: [{ itemId: 1, qty: 1 }],
      news: [{ unitPrice: 3000, quantity: 1 }],
      fee: 0,
      discounts: { 10: 4000 },
    });
    assert.equal(q.discountLost, 1000);
    assert.equal(q.discountMoved, 3000);
    // (3,000 − 3,000) − (5,000 − 4,000) = −1,000
    assert.equal(q.diff, -1000);
    assert.equal(q.diff, q.afterAmount - q.discountMoved - (q.beforeAmount - q.discount) + q.fee);
  });

  it("⑤ 교환 배송비는 고객 부담으로 차액에 더한다", () => {
    const items = [item(1, 10, 59000, 1)];
    const order = paidOrder(items);
    const q = exchangeQuote({ items, order, policy, pointsReturnedRaw: 0, olds: [{ itemId: 1, qty: 1 }], news: [{ unitPrice: 59000, quantity: 1 }], fee: 6000 });
    assert.equal(q.diff, 6000);
    assert.equal(q.fee, 6000);
  });

  it("교환 때문에 무료배송 기준 아래로 내려가도 기본 배송비가 붙지 않는다", () => {
    const items = [item(1, 10, 55000, 1)];
    const order = paidOrder(items);
    const q = exchangeQuote({ items, order, policy, pointsReturnedRaw: 0, olds: [{ itemId: 1, qty: 1 }], news: [{ unitPrice: 45000, quantity: 1 }], fee: 0 });
    assert.equal(q.diff, -10000);
  });

  it("⑥ 재고 복원 on/off: 이미 창고재고에서 뺀 줄만", () => {
    const olds = [
      { itemId: 1, stockUsed: true },
      { itemId: 2, stockUsed: false },
    ];
    assert.deepEqual(restockTargets(olds, true).map((o) => o.itemId), [1]);
    assert.deepEqual(restockTargets(olds, false), []);
  });

  it("⑦ 여러 상품 동시 교환", () => {
    const items = [item(1, 10, 30000, 2), item(2, 11, 25000, 1), item(3, 12, 10000, 1)];
    const order = paidOrder(items);
    const q = exchangeQuote({
      items,
      order,
      policy,
      pointsReturnedRaw: 0,
      olds: [
        { itemId: 1, qty: 2 },
        { itemId: 2, qty: 1 },
      ],
      news: [
        { unitPrice: 32000, quantity: 2 },
        { unitPrice: 20000, quantity: 1 },
      ],
      fee: 3000,
    });
    assert.equal(q.beforeAmount, 85000);
    assert.equal(q.afterAmount, 84000);
    assert.equal(q.diff, 2000);
  });

  it("교환 가능 상태와 이력 문구", () => {
    assert.equal(isExchangeable({ status: "delivered" }), true);
    assert.equal(isExchangeable({ status: "cancelled" }), false);
    assert.equal(isExchangeable({ status: "exchanged", exchangeRole: "old" }), false);
    const note = exchangeNote({
      at: new Date("2026-12-16T05:05:00Z"),
      adminName: "관리자",
      mode: "same",
      olds: [{ productName: "A", optionName: "M", quantity: 1 }],
      news: [{ productName: "A", optionName: "L", quantity: 1 }],
      diff: 8000,
      fee: 3000,
      restocked: true,
    });
    assert.equal(note, "2026-12-16 14:05 관리자 동일상품 교환: A [M] 1개 → A [L] 1개, 추가 결제 8,000원 (교환 배송비 3,000원 포함), 돌아온 상품 재고 복원");
  });
});
