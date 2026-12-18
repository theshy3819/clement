// 회원 등급: 등급 산정(자동·수동 고정) · 등급 할인(고객 혜택과 중복 없음, 쿠폰보다 먼저) · 주문서 미리보기 = 주문 금액 ·
// 부분 취소 · 구매 적립(한 번만, 반품 때 회수). 실제 SQL 을 메모리 PGlite 에서 돌린다.
import { randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/server/meta-purchase", () => ({ queuePurchaseEvent: vi.fn(), purchased: () => true }));
vi.mock("@/lib/server/settings", async (orig) => (await import("@/test/memo")).memoSettings(await orig()));
vi.mock("@/lib/server/benefits", async (orig) => (await import("@/test/memo")).memoBenefits(await orig()));
vi.mock("@/lib/server/mail/order-mails", async (orig) => ({ ...(await orig<typeof import("./mail/order-mails")>()), queueOrderMail: vi.fn() }));

import { computeCoupons } from "@/lib/coupon-calc";
import { db, schema } from "@/lib/db";
import { applyGradeDiscount, gradeBenefitText, gradeCartPreview, gradeUnitPrice, nextGrade, pointRateText, purchasePoints, resolveGrade, type GradeRule } from "@/lib/grade-calc";
import { migrateTestDb } from "@/test/db";
import type { Admin } from "./admin/auth";
import { exchangeSubmitSchema, submitExchange, type ExchangeSubmit } from "./admin/exchange";
import { applyOrderAction, bulkOrderAction } from "./admin/orders";
import { getBenefitRules } from "./benefits";
import { loadCartLines, summarize } from "./cart";
import { checkoutCoupons } from "./coupons";
import { runCronJob } from "./cron";
import { AppError } from "./errors";
import {
  createGrade,
  deleteGrade,
  displayGradeOf,
  GRADE_CRON_JOB,
  gradeOf,
  gradeSummary,
  listAdminGrades,
  pendingPurchasePoints,
  purchaseRef,
  recomputeAllGrades,
  recomputeGrade,
  recomputeGradesDaily,
  reorderGrades,
  setMemberGrade,
  syncOrderBenefits,
  updateGrade,
} from "./grades";
import { computeAmounts } from "./order-flow";
import { createOrder, toOrderDetail, type OrderInput } from "./orders";
import { pointBalance } from "./points";
import { getSettings } from "./settings";

const { orders, orderItems, categories, products, productVariants, customers, carts, cartItems, coupons, customerCoupons, pointLedger, adminUsers, shopSettings, benefits, benefitProducts, payments, customerGrades } = schema;

const ACCOUNT = "테스트은행 123-456-7890 상점";
let owner: Admin;
let seq = 0;
/** 실버: 누적 3만원 + 완료 1건, 10% 할인, 1.5% 적립 · 골드: 누적 10만원, 15% 할인, 3% 적립 · 임직원: 직접 지정 전용, 20% 할인 */
let silver: GradeRule;
let gold: GradeRule;
let staffGrade: GradeRule;
/** 고객 혜택(10%)이 판매가를 정하는 상품의 옵션 */
let benefitVariantId: number;

async function makeVariant(price: number, stock = 50) {
  seq += 1;
  const [p] = await db.insert(products).values({ name: `상품 ${seq}`, price, status: "active", categoryId: "test" }).returning();
  const [v] = await db.insert(productVariants).values({ productId: p.id, optionName: "기본", stock, sort: 0 }).returning();
  return v;
}

async function makeCustomer() {
  seq += 1;
  const [c] = await db
    .insert(customers)
    .values({ email: `g${seq}@example.test`, passwordHash: "x", name: `고객${seq}`, phone: `0103333${String(seq).padStart(4, "0")}`, termsAgreedAt: new Date(), privacyAgreedAt: new Date() })
    .returning();
  return c;
}

const input = (over: Partial<OrderInput> = {}): OrderInput => ({
  orderer: { name: "홍길동", phone: "010-1234-5678", email: "buyer@example.test" },
  shipping: { name: "홍길동", phone: "010-1234-5678", zipcode: "04524", address1: "서울 중구 세종대로 110", address2: "1층" },
  paymentMethod: "bank",
  bankAccount: ACCOUNT,
  ...over,
});

async function fillCart(lines: [number, number][]) {
  const [cart] = await db.insert(carts).values({}).returning();
  await db.insert(cartItems).values(lines.map(([variantId, quantity]) => ({ cartId: cart.id, variantId, quantity })));
  return cart.id;
}

async function placeOrder(lines: [number, number][], customerId: number | null, over: Partial<OrderInput> = {}) {
  const created = await createOrder(await fillCart(lines), input(over), customerId);
  return created.orderNo;
}

const orderOf = async (orderNo: string) => (await db.select().from(orders).where(eq(orders.orderNo, orderNo)))[0];
const itemsOf = async (orderId: number) => db.select().from(orderItems).where(eq(orderItems.orderId, orderId)).orderBy(orderItems.id);
const customerOf = async (id: number) => (await db.select().from(customers).where(eq(customers.id, id)))[0];
const rewardRows = async (orderId: number) => db.select().from(pointLedger).where(eq(pointLedger.ref, purchaseRef(orderId))).orderBy(pointLedger.id);

const ok = { done: 1, failed: [] };
const deposit = async (orderNo: string) => expect(await bulkOrderAction(owner, { to: "paid", orderNos: [orderNo], thenPrepare: true })).toEqual(ok);
async function deliver(orderNo: string) {
  await deposit(orderNo);
  expect(await bulkOrderAction(owner, { to: "shipped", orderNos: [orderNo], thenPrepare: false, shipments: { [orderNo]: { carrier: "CJ대한통운", trackingNo: `T${++seq}` } } })).toEqual(ok);
  expect(await bulkOrderAction(owner, { to: "delivered", orderNos: [orderNo], thenPrepare: false })).toEqual(ok);
}

beforeAll(async () => {
  await migrateTestDb();
  await db.insert(shopSettings).values({
    id: 1,
    data: {
      shopName: "테스트 상점",
      pay: { cardSimple: false, cardManual: false, bank: true, bankAccounts: [ACCOUNT], bankDeadlineHours: 24, cardHoldMinutes: 30, demoMode: false },
      shipping: { baseFee: 3000, freeThreshold: 50000, returnFee: 3000, defaultCarrier: "CJ대한통운", autoCompleteDays: 7 },
      // 적립금은 상품 금액과 상관없이 쓸 수 있게 (기본값은 10만원 이상 주문)
      points: { signupBonus: 0, reviewBonus: 0, reviewPhotoBonus: 0, minUse: 1000, minOrder: 0, maxUse: 30000, unit: 100 },
    },
  });
  await db.insert(categories).values({ id: "test", name: "테스트 분류" });
  const [o] = await db.insert(adminUsers).values({ email: "owner@example.test", name: "대표", passwordHash: "x", role: "owner" }).returning();
  owner = { id: o.id, email: o.email, name: o.name, role: "owner", permissions: {} };
  // 고객 혜택 10% 가 걸린 상품 (정가 10,000 → 9,000). 혜택 규칙은 처음 한 번만 읽으므로 먼저 만들어 둔다
  const bv = await makeVariant(10000);
  benefitVariantId = bv.id;
  const [b] = await db.insert(benefits).values({ name: "혜택 10%", startsAt: new Date(Date.now() - 86_400_000), type: "percent", value: 10, scope: "items" }).returning();
  await db.insert(benefitProducts).values({ benefitId: b.id, productId: bv.productId });
  await getSettings();
  await getBenefitRules();
});

describe("등급 계산 (순수 함수)", () => {
  const g = (id: number, sort: number, minSpend: number, minOrders: number): GradeRule => ({ id, name: `G${id}`, sort, minSpend, minOrders, discountPercent: 0, pointRateBp: 0 });
  const list = [g(1, 1, 30000, 1), g(2, 2, 100000, 0), g(3, 3, 0, 0), g(4, 4, 0, 5)];

  it("기준을 모두 채운 등급 중 가장 높은 등급. 기준이 둘 다 0 인 등급은 자동으로 주지 않는다", () => {
    expect(resolveGrade(list, { spent: 0, orders: 0 })).toBeNull();
    // 금액만 채우고 횟수가 모자라면 안 된다
    expect(resolveGrade(list, { spent: 50000, orders: 0 })).toBeNull();
    expect(resolveGrade(list, { spent: 30000, orders: 1 })?.id).toBe(1);
    expect(resolveGrade(list, { spent: 29999, orders: 9 })?.id).toBe(4);
    expect(resolveGrade(list, { spent: 100000, orders: 1 })?.id).toBe(2);
    // 수동 전용 등급(3)은 가장 높아도 건너뛴다
    expect(resolveGrade(list, { spent: 999999, orders: 4 })?.id).toBe(2);
    expect(resolveGrade(list, { spent: 999999, orders: 5 })?.id).toBe(4);
    expect(resolveGrade([], { spent: 999999, orders: 99 })).toBeNull();
  });

  it("다음 등급까지 남은 구매액·횟수", () => {
    expect(nextGrade(list, null, { spent: 10000, orders: 0 })).toMatchObject({ grade: { id: 1 }, spendLeft: 20000, ordersLeft: 1 });
    expect(nextGrade(list, list[0], { spent: 40000, orders: 1 })).toMatchObject({ grade: { id: 2 }, spendLeft: 60000, ordersLeft: 0 });
    expect(nextGrade(list, list[3], { spent: 500000, orders: 9 })).toBeNull();
  });

  it("등급 할인은 단가에 걸고(원 미만 버림), 고객 혜택가 줄은 그대로 둔다", () => {
    const lines = [
      { unitPrice: 12345, optionPrice: 2000, quantity: 3, lineTotal: 37035 },
      { unitPrice: 9000, optionPrice: 0, quantity: 2, lineTotal: 18000, benefitPriced: true },
    ];
    const r = applyGradeDiscount(lines, 10);
    // 12,345 × 10% = 1,234.5 → 1,234
    expect(r.lines[0]).toMatchObject({ unitPrice: 11111, gradeDiscount: 1234, lineTotal: 33333, optionPrice: 1800 });
    expect(r.lines[1]).toMatchObject({ unitPrice: 9000, gradeDiscount: 0, lineTotal: 18000 });
    expect(r.discount).toBe(3702);
    // 할인율 0 이면 아무것도 바뀌지 않는다
    const none = applyGradeDiscount(lines, 0);
    expect(none.discount).toBe(0);
    expect(none.lines).toEqual(lines.map((l) => ({ ...l, gradeDiscount: 0 })));
  });

  it("구매 적립금과 표시 문구", () => {
    expect(purchasePoints(36000, 150)).toBe(540);
    expect(purchasePoints(33333, 150)).toBe(499);
    expect(purchasePoints(36000, 0)).toBe(0);
    expect(purchasePoints(-100, 150)).toBe(0);
    expect(pointRateText(150)).toBe("1.5%");
    expect(pointRateText(300)).toBe("3%");
    expect(gradeBenefitText({ discountPercent: 10, pointRateBp: 150 })).toBe("10% 할인 · 구매 금액의 1.5% 적립");
    expect(gradeBenefitText({ discountPercent: 0, pointRateBp: 0 })).toBe("");
  });
});

describe("등급이 없을 때", () => {
  it("등급이 하나도 없으면 회원 주문 금액은 예전과 같고, 배송완료가 돼도 등급·적립이 생기지 않는다", async () => {
    expect(await listAdminGrades()).toEqual([]);
    const c = await makeCustomer();
    const v = await makeVariant(20000);
    const orderNo = await placeOrder([[v.id, 2]], c.id);
    const o = await orderOf(orderNo);
    expect(o).toMatchObject({ subtotal: 40000, shippingFee: 3000, discount: 0, gradeDiscount: 0, pointRateBp: 0, total: 43000, misu: 43000 });
    expect(await itemsOf(o.id)).toMatchObject([{ unitPrice: 20000, lineTotal: 40000, gradeDiscount: 0, optionPrice: 0 }]);
    await deliver(orderNo);
    expect(await orderOf(orderNo)).toMatchObject({ status: "delivered", receiptPrice: 43000, misu: 0 });
    expect(await customerOf(c.id)).toMatchObject({ gradeId: null, gradeLocked: false });
    expect(await pointBalance(c.id)).toEqual({ available: 0, pending: 0 });
    expect(await gradeSummary(c.id)).toBeNull();
    expect(await recomputeAllGrades()).toEqual({ checked: 0, changed: 0 });
  });
});

describe("등급 관리", () => {
  it("등급을 만들면 가장 높은 등급으로 들어가고, 같은 이름·잘못된 값은 막는다", async () => {
    silver = await createGrade({ name: "실버", minSpend: 30000, minOrders: 1, discountPercent: 10, pointRateBp: 150 });
    staffGrade = await createGrade({ name: "임직원", minSpend: 0, minOrders: 0, discountPercent: 20, pointRateBp: 0 });
    gold = await createGrade({ name: "골드", minSpend: 100000, minOrders: 0, discountPercent: 15, pointRateBp: 300 });
    expect((await listAdminGrades()).map((g) => [g.name, g.sort, g.members])).toEqual([
      ["실버", 1, 0],
      ["임직원", 2, 0],
      ["골드", 3, 0],
    ]);
    await expect(createGrade({ name: "실버", minSpend: 0, minOrders: 0, discountPercent: 0, pointRateBp: 0 })).rejects.toMatchObject({ code: "GRADE_NAME_TAKEN" });
    await expect(createGrade({ name: "잘못", minSpend: 0, minOrders: 0, discountPercent: 100, pointRateBp: 0 })).rejects.toBeInstanceOf(AppError);
    await expect(createGrade({ name: "잘못", minSpend: -1, minOrders: 0, discountPercent: 0, pointRateBp: 0 })).rejects.toBeInstanceOf(AppError);
    await expect(updateGrade(gold.id, { name: "실버", minSpend: 1, minOrders: 0, discountPercent: 0, pointRateBp: 0 })).rejects.toMatchObject({ code: "GRADE_NAME_TAKEN" });
    // 같은 이름으로 자기 자신을 고치는 것은 된다
    expect(await updateGrade(gold.id, { name: "골드", minSpend: 100000, minOrders: 0, discountPercent: 15, pointRateBp: 300 })).toMatchObject({ name: "골드", discountPercent: 15 });
    // 등급이 생기기 전에 주문을 끝낸 회원도 다시 산정하면 등급을 받는다 (앞 테스트의 회원: 43,000원 · 완료 1건 → 실버)
    expect(await recomputeAllGrades()).toMatchObject({ changed: 1 });
  });

  it("순서 바꾸기: 모든 등급이 한 번씩 들어 있어야 한다", async () => {
    await reorderGrades([staffGrade.id, silver.id, gold.id]);
    expect((await listAdminGrades()).map((g) => g.name)).toEqual(["임직원", "실버", "골드"]);
    await expect(reorderGrades([silver.id, gold.id])).rejects.toMatchObject({ code: "GRADES_CHANGED" });
    await expect(reorderGrades([silver.id, silver.id, gold.id])).rejects.toMatchObject({ code: "GRADES_CHANGED" });
    const list = await listAdminGrades();
    [staffGrade, silver, gold] = [list[0], list[1], list[2]];
  });
});

describe("등급 할인", () => {
  it("등급 할인은 단가에 먼저 걸리고, 배송비는 할인 전 금액으로 정한다. 입금하면 미수금이 0 이 된다", async () => {
    const c = await makeCustomer();
    await setMemberGrade(c.id, silver.id);
    const v = await makeVariant(25000);
    // 할인 전 50,000원 = 무료배송 기준. 10% 할인 뒤 45,000원이어도 배송비는 붙지 않는다
    const orderNo = await placeOrder([[v.id, 2]], c.id);
    const o = await orderOf(orderNo);
    expect(o).toMatchObject({ subtotal: 45000, gradeDiscount: 5000, shippingFee: 0, discount: 0, couponDiscount: 0, total: 45000, misu: 45000, pointRateBp: 150 });
    expect(await itemsOf(o.id)).toMatchObject([{ unitPrice: 22500, gradeDiscount: 2500, quantity: 2, lineTotal: 45000 }]);
    // 주문 금액 다시 계산(관리자 화면·입금 처리)도 같은 금액
    expect(await computeAmounts(db, o)).toMatchObject({ itemsPrice: 45000, shippingNow: 0, misu: 45000 });
    await deposit(orderNo);
    expect(await orderOf(orderNo)).toMatchObject({ status: "preparing", receiptPrice: 45000, misu: 0 });
    // 고객 화면: 상품 금액은 할인 전, 등급 할인은 따로
    expect(await toOrderDetail(await orderOf(orderNo))).toMatchObject({ subtotal: 45000, gradeDiscount: 5000, shippingFee: 0, total: 45000 });
  });

  it("고객 혜택으로 이미 할인된 상품에는 등급 할인을 겹치지 않는다", async () => {
    const c = await makeCustomer();
    await setMemberGrade(c.id, staffGrade.id);
    const v = await makeVariant(30000);
    const orderNo = await placeOrder(
      [
        [benefitVariantId, 2],
        [v.id, 1],
      ],
      c.id,
    );
    const o = await orderOf(orderNo);
    const items = await itemsOf(o.id);
    // 혜택가 9,000원은 그대로, 일반 상품만 20% 할인 (30,000 → 24,000)
    expect(items.find((i) => i.variantId === benefitVariantId)).toMatchObject({ unitPrice: 9000, gradeDiscount: 0, lineTotal: 18000 });
    expect(items.find((i) => i.variantId === v.id)).toMatchObject({ unitPrice: 24000, gradeDiscount: 6000, lineTotal: 24000 });
    // 배송비 기준: 할인 전 48,000원 < 50,000원 → 3,000원
    expect(o).toMatchObject({ subtotal: 42000, gradeDiscount: 6000, shippingFee: 3000, total: 45000 });
  });

  it("비회원 주문과 등급 없는 회원 주문에는 걸리지 않는다", async () => {
    const v = await makeVariant(25000);
    const guest = await orderOf(await placeOrder([[v.id, 2]], null));
    expect(guest).toMatchObject({ subtotal: 50000, gradeDiscount: 0, shippingFee: 0, total: 50000, pointRateBp: 0 });
    const c = await makeCustomer();
    const plain = await orderOf(await placeOrder([[v.id, 1]], c.id));
    expect(plain).toMatchObject({ subtotal: 25000, gradeDiscount: 0, shippingFee: 3000, total: 28000, pointRateBp: 0 });
  });

  it("쿠폰은 등급 할인 뒤 금액으로 계산하고, 최소 주문 금액도 등급 할인 뒤 금액으로 본다", async () => {
    const c = await makeCustomer();
    await setMemberGrade(c.id, silver.id);
    const v = await makeVariant(30000);
    const give = async (values: Partial<typeof coupons.$inferInsert> & { name: string }) => {
      const [coupon] = await db.insert(coupons).values({ kind: "percent", value: 10, issueType: "target", calcBase: "after", ...values }).returning();
      const [cc] = await db.insert(customerCoupons).values({ couponId: coupon.id, customerId: c.id, expiresAt: new Date(Date.now() + 30 * 86_400_000) }).returning();
      return cc.id;
    };
    const tenPercent = await give({ name: "10% 쿠폰" });
    const needs30k = await give({ name: "3만원 이상 10%", minMode: "order", minOrder: 30000 });

    // 30,000원 상품이 등급 할인으로 27,000원 → '3만원 이상' 쿠폰은 쓸 수 없다
    await expect(placeOrder([[v.id, 1]], c.id, { coupons: { order: needs30k, items: {} } })).rejects.toMatchObject({ code: "COUPON_NOT_APPLICABLE" });

    // 10% 쿠폰은 27,000원의 10% = 2,700원 (30,000원의 10% 가 아니다)
    const o = await orderOf(await placeOrder([[v.id, 1]], c.id, { coupons: { order: tenPercent, items: {} } }));
    expect(o).toMatchObject({ subtotal: 27000, gradeDiscount: 3000, couponDiscount: 2700, discount: 2700, shippingFee: 3000, total: 27300 });
  });

  it("주문서 미리보기(화면과 같은 계산)와 만들어진 주문 금액이 1원까지 같다", async () => {
    const c = await makeCustomer();
    await setMemberGrade(c.id, gold.id);
    await db.insert(pointLedger).values({ customerId: c.id, delta: 5000, kind: "admin", memo: "테스트 지급" });
    const a = await makeVariant(12340);
    const b = await makeVariant(7770);
    const [coupon] = await db.insert(coupons).values({ name: "7% 쿠폰", kind: "percent", value: 7, issueType: "target", calcBase: "after" }).returning();
    const [cc] = await db.insert(customerCoupons).values({ couponId: coupon.id, customerId: c.id, expiresAt: new Date(Date.now() + 30 * 86_400_000) }).returning();
    const cartId = await fillCart([
      [a.id, 3],
      [b.id, 1],
      [benefitVariantId, 1],
    ]);

    // 주문서 화면(CheckoutClient)이 하는 계산 그대로
    const settings = await getSettings();
    const lines = await loadCartLines(cartId);
    const cart = summarize(cartId, lines, settings.shipping);
    const grade = await gradeOf(db, c.id);
    const graded = applyGradeDiscount(lines.filter((l) => l.available), grade?.discountPercent ?? 0);
    const sel = { order: cc.id, items: {} };
    const coupon1 = computeCoupons(graded.lines, await checkoutCoupons(c.id, lines), sel, "bank");
    const pointsToUse = 1000;
    const quote = cart.total - graded.discount - coupon1.total - pointsToUse;
    // 12,340 → 10,489 (−1,851) ×3, 7,770 → 6,605 (−1,165), 혜택 상품 9,000 그대로
    expect(graded.discount).toBe(1851 * 3 + 1165);
    expect(coupon1.errors).toEqual({});

    const created = await createOrder(cartId, input({ coupons: sel, pointsToUse }), c.id);
    const o = await orderOf(created.orderNo);
    expect(created.amount).toBe(quote);
    expect(o).toMatchObject({ total: quote, gradeDiscount: graded.discount, couponDiscount: coupon1.total, pointsUsed: pointsToUse, subtotal: cart.subtotal - graded.discount, shippingFee: cart.shippingFee, pointRateBp: 300 });
    // 주문상품 단가의 합이 상품 금액과 같다
    const items = await itemsOf(o.id);
    expect(items.reduce((s, i) => s + i.unitPrice * i.quantity, 0)).toBe(o.subtotal);
    expect(items.reduce((s, i) => s + i.gradeDiscount * i.quantity, 0)).toBe(o.gradeDiscount);
    expect((await computeAmounts(db, o)).misu).toBe(quote);
  });

  // 등급가 표시 (장바구니·상품 화면): 화면이 보여 주는 금액 = 주문서 계산 = 만들어진 주문
  // 장바구니 화면(CartClient)이 하는 계산 그대로: getCart 가 내려 주는 등급(displayGradeOf) + gradeCartPreview
  async function cartViewVsOrder(lines: [number, number][], customerId: number | null) {
    const cartId = await fillCart(lines);
    const cartLines = await loadCartLines(cartId);
    const cart = summarize(cartId, cartLines, (await getSettings()).shipping);
    const shown = await displayGradeOf(customerId);
    const view = gradeCartPreview(cart.lines, shown?.discountPercent ?? 0);
    const viewTotal = cart.total - view.discount;
    // 주문서 화면(CheckoutClient)의 등급 할인 (쿠폰·적립금 전)
    const checkout = applyGradeDiscount(cartLines.filter((l) => l.available), (customerId ? await gradeOf(db, customerId) : null)?.discountPercent ?? 0);
    expect(view.discount).toBe(checkout.discount);
    expect(viewTotal).toBe(cart.total - checkout.discount);
    // 만들어진 주문
    const created = await createOrder(cartId, input(), customerId);
    const o = await orderOf(created.orderNo);
    expect(created.amount).toBe(viewTotal);
    expect(o).toMatchObject({ total: viewTotal, gradeDiscount: view.discount, subtotal: cart.subtotal - view.discount, shippingFee: cart.shippingFee });
    // 줄마다 화면의 등급 단가 = 주문상품 단가
    const items = await itemsOf(o.id);
    for (const l of view.lines) expect(items.find((i) => i.variantId === l.variantId)).toMatchObject({ unitPrice: l.unitPrice, gradeDiscount: l.gradeDiscount, lineTotal: l.lineTotal });
    return { shown, view, cart, viewTotal };
  }

  it("장바구니 등급가: 등급 회원은 화면 합계가 주문 금액과 같다 (옵션 추가금·추가옵션 포함, 고객 혜택가 상품 제외)", async () => {
    const c = await makeCustomer();
    await setMemberGrade(c.id, gold.id);
    // 정가 20,000 · 상시 할인가 15,000(25%) 상품의 +5,000 옵션 → 추가금 3,750 → 단가 18,750
    seq += 1;
    const [p] = await db.insert(products).values({ name: `옵션 상품 ${seq}`, price: 20000, salePrice: 15000, status: "active", categoryId: "test" }).returning();
    const [plain] = await db.insert(productVariants).values({ productId: p.id, optionName: "기본", stock: 50, sort: 0 }).returning();
    const [big] = await db.insert(productVariants).values({ productId: p.id, optionName: "대형", stock: 50, sort: 1, priceDelta: 5000 }).returning();
    const [supply] = await db.insert(productVariants).values({ productId: p.id, kind: "supply", optionName: "포장", stock: 50, sort: 2, priceDelta: 3000 }).returning();

    const { shown, view, cart, viewTotal } = await cartViewVsOrder(
      [
        [plain.id, 2],
        [big.id, 3],
        [supply.id, 1],
        [benefitVariantId, 1],
      ],
      c.id,
    );
    expect(shown).toEqual({ name: "골드", discountPercent: 15 });
    const line = (variantId: number) => view.lines.find((l) => l.variantId === variantId)!;
    // 15,000 → 12,750 (−2,250) · 18,750 → 15,938 (−2,812, 원 미만 버림) · 추가옵션 3,000 → 2,550 (−450) · 혜택가 9,000 그대로
    expect(line(plain.id)).toMatchObject({ unitPrice: 12750, gradeDiscount: 2250, lineTotal: 25500 });
    expect(line(big.id)).toMatchObject({ unitPrice: 15938, gradeDiscount: 2812, lineTotal: 47814 });
    expect(line(supply.id)).toMatchObject({ unitPrice: 2550, gradeDiscount: 450 });
    expect(line(benefitVariantId)).toMatchObject({ unitPrice: 9000, gradeDiscount: 0, benefitPriced: true });
    expect(view.discount).toBe(2250 * 2 + 2812 * 3 + 450);
    // 할인 전 98,250원 (무료배송 기준은 할인 전 금액) → 배송비 0
    expect(cart).toMatchObject({ subtotal: 98250, shippingFee: 0 });
    expect(viewTotal).toBe(98250 - 13386);

    // 상품 화면·목록 카드의 회원가 (gradeUnitPrice) = 주문상품 단가
    expect(gradeUnitPrice(15000, 15)).toBe(line(plain.id).unitPrice);
    expect(gradeUnitPrice(18750, 15)).toBe(line(big.id).unitPrice);
    expect(gradeUnitPrice(3000, 15)).toBe(line(supply.id).unitPrice);
    // 고객 혜택가 상품·할인 없는 회원은 회원가를 보여 주지 않는다
    expect(gradeUnitPrice(9000, 15, true)).toBeNull();
    expect(gradeUnitPrice(15000, 0)).toBeNull();
  });

  it("장바구니 등급가: 등급 없는 회원과 비회원은 예전과 같은 금액이고, 등급 정보도 내려가지 않는다", async () => {
    const v = await makeVariant(12340);
    const c = await makeCustomer();
    for (const customerId of [c.id, null]) {
      const { shown, view, cart, viewTotal } = await cartViewVsOrder([[v.id, 2]], customerId);
      expect(shown).toBeNull();
      expect(view.discount).toBe(0);
      expect(view.lines).toMatchObject([{ unitPrice: 12340, gradeDiscount: 0, lineTotal: 24680 }]);
      expect(viewTotal).toBe(cart.total);
    }
    expect(await displayGradeOf(undefined)).toBeNull();
  });

  it("장바구니 등급가: 지금 주문할 수 없는 줄은 등급 할인 합계에 넣지 않는다 (주문서와 같은 범위)", async () => {
    const lines = [
      { unitPrice: 10000, optionPrice: 0, quantity: 2, lineTotal: 20000, available: true },
      { unitPrice: 5000, optionPrice: 0, quantity: 1, lineTotal: 5000, available: false },
      { unitPrice: 9000, optionPrice: 0, quantity: 1, lineTotal: 9000, available: true, benefitPriced: true },
    ];
    const view = gradeCartPreview(lines, 10);
    expect(view.discount).toBe(2000);
    expect(view.discount).toBe(applyGradeDiscount(lines.filter((l) => l.available), 10).discount);
    expect(view.lines.map((l) => l.gradeDiscount)).toEqual([1000, 500, 0]);
  });

  it("부분 취소: 취소한 상품의 할인된 단가만큼만 빠지고, 남은 상품의 등급 할인은 그대로다", async () => {
    const c = await makeCustomer();
    await setMemberGrade(c.id, silver.id);
    const a = await makeVariant(40000);
    const b = await makeVariant(20000);
    // 할인 전 80,000원(무료배송) → 10% 할인 뒤 36,000 ×1 + 18,000 ×2 = 72,000원
    const orderNo = await placeOrder(
      [
        [a.id, 1],
        [b.id, 2],
      ],
      c.id,
    );
    await deposit(orderNo);
    const o = await orderOf(orderNo);
    expect(o).toMatchObject({ total: 72000, receiptPrice: 72000, misu: 0, gradeDiscount: 8000 });
    const items = await itemsOf(o.id);
    const lineB = items.find((i) => i.variantId === b.id)!;
    await applyOrderAction(owner, orderNo, { action: "items", itemIds: [lineB.id], to: "cancelled" });
    // 남은 상품 36,000원 (할인 전 40,000원 < 무료배송 기준 → 배송비 3,000원이 다시 붙는다: 등급이 없는 주문의 부분 취소와 같은 규칙)
    const after = await orderOf(orderNo);
    expect(await computeAmounts(db, after)).toMatchObject({ itemsPrice: 36000, cancelPrice: 36000, shippingNow: 3000, misu: 36000 + 3000 - 72000 });
    expect(after).toMatchObject({ cancelPrice: 36000, misu: -33000 });
    // 남은 상품의 단가·등급 할인은 바뀌지 않는다
    expect((await itemsOf(o.id)).find((i) => i.variantId === a.id)).toMatchObject({ unitPrice: 36000, gradeDiscount: 4000, status: "preparing" });

    // 수량만 줄여도 개당 할인은 그대로: 무료배송 기준을 넘는 주문에서 2개 중 1개 취소
    const big = await makeVariant(60000);
    const orderNo2 = await placeOrder([[big.id, 2]], c.id);
    await deposit(orderNo2);
    const o2 = await orderOf(orderNo2);
    expect(o2).toMatchObject({ total: 108000, gradeDiscount: 12000 });
    const [line] = await itemsOf(o2.id);
    await applyOrderAction(owner, orderNo2, { action: "items", itemIds: [line.id], to: "preparing", quantities: { [line.id]: 1 } });
    // 54,000원 한 개 남음. 할인 전 60,000원 ≥ 50,000원이라 배송비는 여전히 무료 → 정확히 54,000원을 돌려준다
    expect(await orderOf(orderNo2)).toMatchObject({ misu: -54000 });
    expect(await itemsOf(o2.id)).toMatchObject([{ quantity: 1, unitPrice: 54000, gradeDiscount: 6000, lineTotal: 54000 }]);
  });
});

describe("등급 산정", () => {
  it("배송완료되면 기준을 채운 등급이 되고, 주문이 취소되면 다시 내려간다", async () => {
    const c = await makeCustomer();
    const v = await makeVariant(40000);
    const orderNo = await placeOrder([[v.id, 1]], c.id);
    await deposit(orderNo);
    // 결제만으로는 오르지 않는다 (실버는 배송완료 1건이 필요)
    expect((await customerOf(c.id)).gradeId).toBeNull();
    expect(await gradeSummary(c.id)).toMatchObject({ grade: null, locked: false, stats: { spent: 43000, orders: 0 }, next: { grade: { id: silver.id }, spendLeft: 0, ordersLeft: 1 } });
    expect(await bulkOrderAction(owner, { to: "shipped", orderNos: [orderNo], thenPrepare: false, shipments: { [orderNo]: { carrier: "CJ대한통운", trackingNo: "G-1" } } })).toEqual(ok);
    expect((await customerOf(c.id)).gradeId).toBeNull();
    expect(await bulkOrderAction(owner, { to: "delivered", orderNos: [orderNo], thenPrepare: false })).toEqual(ok);
    expect(await customerOf(c.id)).toMatchObject({ gradeId: silver.id, gradeLocked: false });
    expect(await gradeSummary(c.id)).toMatchObject({ grade: { id: silver.id }, next: { grade: { id: gold.id }, spendLeft: 57000, ordersLeft: 0 } });

    // 반품으로 주문이 취소되면 배송완료 주문이 0건 → 등급 없음
    const o = await orderOf(orderNo);
    const [line] = await itemsOf(o.id);
    await applyOrderAction(owner, orderNo, { action: "items", itemIds: [line.id], to: "returned" });
    expect((await orderOf(orderNo)).status).toBe("cancelled");
    expect((await customerOf(c.id)).gradeId).toBeNull();
  });

  it("누적 구매액은 결제 금액에서 환불을 뺀 값이다 (환불되면 등급이 내려간다)", async () => {
    const c = await makeCustomer();
    const v = await makeVariant(120000);
    const orderNo = await placeOrder([[v.id, 1]], c.id);
    await deliver(orderNo);
    expect((await customerOf(c.id)).gradeId).toBe(gold.id);
    const o = await orderOf(orderNo);
    // 결제사 환불 50,000원이 반영되면 70,000원 → 실버
    await db.update(payments).set({ cancelledAmount: 50000 }).where(eq(payments.orderId, o.id));
    expect(await recomputeGrade(db, c.id)).toEqual({ gradeId: silver.id });
    expect(await recomputeGrade(db, c.id)).toBeNull();
    await db.update(payments).set({ cancelledAmount: 120000 }).where(eq(payments.orderId, o.id));
    expect(await recomputeAllGrades()).toMatchObject({ changed: 1 });
    expect((await customerOf(c.id)).gradeId).toBeNull();
  });

  it("관리자가 직접 지정한 등급은 자동 산정이 바꾸지 않는다. 자동으로 되돌리면 바로 다시 산정한다", async () => {
    const c = await makeCustomer();
    expect(await setMemberGrade(c.id, staffGrade.id)).toEqual({ gradeId: staffGrade.id, locked: true });
    expect(await recomputeGrade(db, c.id)).toBeNull();
    // 주문이 완료돼도 그대로 (자동이라면 골드가 됐을 구매)
    const v = await makeVariant(200000);
    await deliver(await placeOrder([[v.id, 1]], c.id));
    await recomputeAllGrades();
    expect(await customerOf(c.id)).toMatchObject({ gradeId: staffGrade.id, gradeLocked: true });
    // '등급 없음'으로 고정할 수도 있다
    expect(await setMemberGrade(c.id, null)).toEqual({ gradeId: null, locked: true });
    await recomputeAllGrades();
    expect((await customerOf(c.id)).gradeId).toBeNull();
    // 자동으로 되돌리면 구매 실적대로 (임직원 20% 할인 뒤 160,000원 결제 → 골드)
    expect(await setMemberGrade(c.id, "auto")).toEqual({ gradeId: gold.id, locked: false });
    await expect(setMemberGrade(c.id, 999999)).rejects.toBeInstanceOf(AppError);
  });

  it("매일 산정 작업은 하루에 한 번만 돈다", async () => {
    const c = await makeCustomer();
    const v = await makeVariant(150000);
    await deliver(await placeOrder([[v.id, 1]], c.id));
    // 놓친 회원을 만들어 둔다 (등급이 비어 있다)
    await db.update(customers).set({ gradeId: null }).where(eq(customers.id, c.id));
    const first = await runCronJob({ name: GRADE_CRON_JOB, run: recomputeGradesDaily });
    expect(first.status).toBe("ok");
    expect(first.detail).toMatchObject({ changed: 1 });
    expect((await customerOf(c.id)).gradeId).toBe(gold.id);
    await db.update(customers).set({ gradeId: null }).where(eq(customers.id, c.id));
    const second = await runCronJob({ name: GRADE_CRON_JOB, run: recomputeGradesDaily });
    expect(second).toMatchObject({ status: "ok", detail: { skipped: expect.any(String) } });
    expect((await customerOf(c.id)).gradeId).toBeNull();
  });
});

describe("구매 적립", () => {
  it("배송완료 때 주문 당시 적립률로 한 번만 적립하고, 그 전에는 '적립 예정'으로 보인다", async () => {
    const c = await makeCustomer();
    await setMemberGrade(c.id, silver.id);
    const v = await makeVariant(40000);
    // 40,000 → 36,000원 (+ 배송비 3,000). 적립 기준은 상품 금액 36,000원 × 1.5% = 540원
    const orderNo = await placeOrder([[v.id, 1]], c.id);
    const o = await orderOf(orderNo);
    expect(await pendingPurchasePoints(c.id)).toBe(0);
    await deposit(orderNo);
    expect(await pendingPurchasePoints(c.id)).toBe(540);
    expect(await rewardRows(o.id)).toEqual([]);
    // 주문 뒤에 등급 적립률을 바꿔도 이 주문은 주문 당시 적립률
    await updateGrade(silver.id, { name: "실버", minSpend: 30000, minOrders: 1, discountPercent: 10, pointRateBp: 500 });
    await deliver2(orderNo);
    await updateGrade(silver.id, { name: "실버", minSpend: 30000, minOrders: 1, discountPercent: 10, pointRateBp: 150 });
    expect(await rewardRows(o.id)).toMatchObject([{ customerId: c.id, delta: 540, kind: "order_reward", orderId: o.id }]);
    expect(await pointBalance(c.id)).toEqual({ available: 540, pending: 0 });
    expect(await pendingPurchasePoints(c.id)).toBe(0);
    // 다시 맞춰도 두 번 주지 않는다
    await db.transaction((tx) => syncOrderBenefits(tx, o.id));
    await db.transaction((tx) => syncOrderBenefits(tx, o.id));
    expect(await rewardRows(o.id)).toHaveLength(1);
  });

  it("쿠폰·적립금으로 낸 금액은 적립 기준에서 빠진다", async () => {
    const c = await makeCustomer();
    await setMemberGrade(c.id, gold.id);
    await db.insert(pointLedger).values({ customerId: c.id, delta: 5000, kind: "admin", memo: "테스트 지급" });
    const v = await makeVariant(60000);
    const [coupon] = await db.insert(coupons).values({ name: "2천원 쿠폰", kind: "amount", value: 2000, issueType: "target" }).returning();
    const [cc] = await db.insert(customerCoupons).values({ couponId: coupon.id, customerId: c.id, expiresAt: new Date(Date.now() + 30 * 86_400_000) }).returning();
    // 60,000 → 51,000 (15%) − 쿠폰 2,000 − 적립금 3,000 = 46,000원 결제 (배송비 무료). 적립 46,000 × 3% = 1,380원
    const orderNo = await placeOrder([[v.id, 1]], c.id, { coupons: { order: cc.id, items: {} }, pointsToUse: 3000 });
    const o = await orderOf(orderNo);
    expect(o).toMatchObject({ total: 46000, gradeDiscount: 9000 });
    await deliver(orderNo);
    expect(await rewardRows(o.id)).toMatchObject([{ delta: 1380, kind: "order_reward" }]);
  });

  it("반품하면 그 상품 몫만큼 회수하고, 이미 써서 잔액이 모자라면 남은 잔액까지만 회수한다", async () => {
    const c = await makeCustomer();
    await setMemberGrade(c.id, gold.id);
    const a = await makeVariant(20000);
    const b = await makeVariant(20000);
    // 17,000 ×2 = 34,000원 → 3% = 1,020원
    const orderNo = await placeOrder(
      [
        [a.id, 1],
        [b.id, 1],
      ],
      c.id,
    );
    const o = await orderOf(orderNo);
    await deliver(orderNo);
    expect(await pointBalance(c.id)).toMatchObject({ available: 1020 });
    const items = await itemsOf(o.id);

    // 한 상품 반품 → 남은 17,000원의 3% = 510원만 남긴다
    await applyOrderAction(owner, orderNo, { action: "items", itemIds: [items[0].id], to: "returned" });
    expect((await orderOf(orderNo)).status).toBe("delivered");
    expect((await rewardRows(o.id)).map((r) => [r.kind, r.delta])).toEqual([
      ["order_reward", 1020],
      ["order_reward_cancel", -510],
    ]);
    expect(await pointBalance(c.id)).toMatchObject({ available: 510 });

    // 고객이 400원을 이미 썼다 → 나머지 반품 때 110원만 회수 (잔액이 음수가 되지 않는다)
    await db.insert(pointLedger).values({ customerId: c.id, delta: -400, kind: "admin", memo: "테스트 차감" });
    await applyOrderAction(owner, orderNo, { action: "items", itemIds: [items[1].id], to: "returned" });
    expect((await orderOf(orderNo)).status).toBe("cancelled");
    const rows = await rewardRows(o.id);
    expect(rows.map((r) => r.delta)).toEqual([1020, -510, -110]);
    expect(rows[2].memo).toContain("일부만 회수");
    expect(await pointBalance(c.id)).toMatchObject({ available: 0 });
  });

  it("적립률이 없는 주문(등급 없음·비회원)은 완료돼도 적립하지 않는다", async () => {
    const c = await makeCustomer();
    const v = await makeVariant(10000);
    const orderNo = await placeOrder([[v.id, 1]], c.id);
    await deliver(orderNo);
    const o = await orderOf(orderNo);
    expect(await rewardRows(o.id)).toEqual([]);
    const [{ n }] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(pointLedger)
      .where(and(eq(pointLedger.customerId, c.id), inArray(pointLedger.kind, ["order_reward", "order_reward_cancel"])));
    expect(n).toBe(0);
  });
});

describe("등급 할인 주문의 교환", () => {
  const submit = (orderNo: string, body: Pick<ExchangeSubmit, "olds" | "news">) => submitExchange(owner, orderNo, exchangeSubmitSchema.parse({ requestKey: randomUUID(), ...body }));

  it("다른 상품으로 교환해도 무료배송 기준(등급 할인 전 금액)이 유지되고, 동일상품 교환은 할인된 단가를 이어받는다", async () => {
    const c = await makeCustomer();
    await setMemberGrade(c.id, silver.id);
    // 52,000원 → 46,800원 (등급 할인 5,200원). 할인 전 금액이 5만원 이상이라 무료배송
    const [p] = await db.insert(products).values({ name: "교환 상품", price: 52000, status: "active", categoryId: "test" }).returning();
    const [m, l] = await db
      .insert(productVariants)
      .values([
        { productId: p.id, optionName: "M", stock: 9, sort: 0 },
        { productId: p.id, optionName: "L", stock: 9, sort: 1, priceDelta: 2000 },
      ])
      .returning();
    const other = await makeVariant(46800);

    const orderNo = await placeOrder([[m.id, 1]], c.id);
    await deposit(orderNo);
    const o = await orderOf(orderNo);
    expect(o).toMatchObject({ total: 46800, shippingFee: 0, gradeDiscount: 5200, misu: 0 });
    const [item] = await itemsOf(o.id);

    // 같은 값(46,800원)의 다른 상품으로 교환: 차액 0원, 배송비가 새로 붙지 않는다
    const r = await submit(orderNo, { olds: [{ itemId: item.id, qty: 1 }], news: [{ fromItemId: null, productId: other.productId, variantId: other.id, quantity: 1 }] });
    expect(r).toMatchObject({ diff: 0, misu: 0 });
    const after = await orderOf(orderNo);
    expect(after.exchangeAdjust).toBe(5200);
    expect(await computeAmounts(db, after)).toMatchObject({ itemsPrice: 46800, shippingNow: 0, misu: 0 });

    // 동일상품 옵션 교환: 주문 당시 할인율(10%)이 옵션 추가금에도 걸린다 (2,000 → 1,800)
    const orderNo2 = await placeOrder([[m.id, 1]], c.id);
    await deposit(orderNo2);
    const o2 = await orderOf(orderNo2);
    const [item2] = await itemsOf(o2.id);
    const r2 = await submit(orderNo2, { olds: [{ itemId: item2.id, qty: 1 }], news: [{ fromItemId: item2.id, productId: p.id, variantId: l.id, quantity: 1 }] });
    expect(r2).toMatchObject({ diff: 1800, misu: 1800 });
    expect(await computeAmounts(db, await orderOf(orderNo2))).toMatchObject({ itemsPrice: 48600, shippingNow: 0 });
  });
});

describe("등급 삭제", () => {
  it("등급을 지우면 그 등급 회원은 등급 없음이 되고 직접 지정도 풀린다. 이미 접수된 주문의 할인은 그대로다", async () => {
    const c = await makeCustomer();
    await setMemberGrade(c.id, staffGrade.id);
    const v = await makeVariant(10000);
    const orderNo = await placeOrder([[v.id, 1]], c.id);
    expect(await orderOf(orderNo)).toMatchObject({ subtotal: 8000, gradeDiscount: 2000 });
    const gone = await deleteGrade(staffGrade.id);
    expect(gone.name).toBe("임직원");
    expect(gone.members).toBeGreaterThanOrEqual(1);
    expect(await customerOf(c.id)).toMatchObject({ gradeId: null, gradeLocked: false });
    expect(await orderOf(orderNo)).toMatchObject({ subtotal: 8000, gradeDiscount: 2000, total: 11000 });
    expect((await db.select().from(customerGrades)).map((g) => g.name).sort()).toEqual(["골드", "실버"]);
    await expect(deleteGrade(staffGrade.id)).rejects.toBeInstanceOf(AppError);
  });
});

/** 입금·준비까지 끝난 주문을 배송 → 완료로 */
async function deliver2(orderNo: string) {
  expect(await bulkOrderAction(owner, { to: "shipped", orderNos: [orderNo], thenPrepare: false, shipments: { [orderNo]: { carrier: "CJ대한통운", trackingNo: `T${++seq}` } } })).toEqual(ok);
  expect(await bulkOrderAction(owner, { to: "delivered", orderNos: [orderNo], thenPrepare: false })).toEqual(ok);
}
