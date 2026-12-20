// 판매 조건(최소·최대 수량, 쿠폰 제외, 가격 문의)과 상품별 배송비·배송비 무료 쿠폰. 실제 SQL 을 메모리 PGlite 에서 돌린다.
import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (k: string) => (jar.has(k) ? { value: jar.get(k)! } : undefined), has: (k: string) => jar.has(k), set: (k: string, v: string) => void jar.set(k, v), delete: (k: string) => void jar.delete(k) }),
  headers: async () => new Headers(),
}));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), connection: async () => {}, after: (fn: () => unknown) => void fn }));
vi.mock("@/lib/server/meta-purchase", () => ({ queuePurchaseEvent: vi.fn(), purchased: () => true }));
vi.mock("@/lib/server/settings", async (orig) => (await import("@/test/memo")).memoSettings(await orig()));
vi.mock("@/lib/server/benefits", async (orig) => (await import("@/test/memo")).memoBenefits(await orig()));
vi.mock("@/lib/server/mail/order-mails", async (orig) => ({ ...(await orig<typeof import("./mail/order-mails")>()), queueOrderMail: vi.fn() }));

import { computeCoupons } from "@/lib/coupon-calc";
import { db, schema } from "@/lib/db";
import { migrateTestDb } from "@/test/db";
import type { Admin } from "./admin/auth";
import { applyOrderAction, bulkOrderAction } from "./admin/orders";
import { copyProduct } from "./admin/products";
import { productInput } from "./admin/validation";
import { addItems, getCart, loadCartLines, summarize, updateItem } from "./cart";
import { checkoutCoupons, couponInput, createCoupon, describeCoupon } from "./coupons";
import { AppError } from "./errors";
import { computeAmounts } from "./order-flow";
import { createOrder, type OrderInput } from "./orders";
import { getSettings } from "./settings";

const { orders, orderItems, categories, products, productVariants, customers, carts, cartItems, coupons, customerCoupons, adminUsers, shopSettings, shippingZones } = schema;

const ACCOUNT = "테스트은행 123-456-7890 상점";
let owner: Admin;
let seq = 0;

type ProductOver = Partial<typeof products.$inferInsert>;

/** 상품 하나와 옵션들. 옵션 이름을 주지 않으면 '기본' 하나 */
async function makeProduct(price: number, over: ProductOver = {}, options: string[] = ["기본"], stock = 50) {
  seq += 1;
  const [p] = await db.insert(products).values({ name: `상품 ${seq}`, price, status: "active", categoryId: "test", ...over }).returning();
  const vs = await db
    .insert(productVariants)
    .values(options.map((optionName, sort) => ({ productId: p.id, optionName, stock, sort })))
    .returning();
  return { p, v: vs[0], vs };
}

async function makeCustomer() {
  seq += 1;
  const [c] = await db
    .insert(customers)
    .values({ email: `s${seq}@example.test`, passwordHash: "x", name: `고객${seq}`, phone: `0104444${String(seq).padStart(4, "0")}`, termsAgreedAt: new Date(), privacyAgreedAt: new Date() })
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

const placeOrder = async (lines: [number, number][], customerId: number | null = null, over: Partial<OrderInput> = {}) => (await createOrder(await fillCart(lines), input(over), customerId)).orderNo;
const orderOf = async (orderNo: string) => (await db.select().from(orders).where(eq(orders.orderNo, orderNo)))[0];
const itemsOf = async (orderId: number) => db.select().from(orderItems).where(eq(orderItems.orderId, orderId)).orderBy(orderItems.id);
const deposit = async (orderNo: string) => expect(await bulkOrderAction(owner, { to: "paid", orderNos: [orderNo], thenPrepare: true })).toEqual({ done: 1, failed: [] });

/** 회원에게 쿠폰 한 장 */
async function giveCoupon(customerId: number, values: Partial<typeof coupons.$inferInsert> & { kind: "amount" | "percent" | "shipping" }) {
  seq += 1;
  const [c] = await db.insert(coupons).values({ name: `쿠폰 ${seq}`, value: 1, issueType: "target", calcBase: "after", ...values }).returning();
  const [cc] = await db.insert(customerCoupons).values({ couponId: c.id, customerId, expiresAt: new Date(Date.now() + 30 * 86_400_000) }).returning();
  return cc.id;
}

const fails = async (run: () => Promise<unknown>, code: string, message?: RegExp) => {
  const e = await run().then(
    () => null,
    (err: unknown) => err,
  );
  expect(e).toBeInstanceOf(AppError);
  expect((e as AppError).code).toBe(code);
  if (message) expect((e as AppError).message).toMatch(message);
};

beforeAll(async () => {
  await migrateTestDb();
  await db.insert(shopSettings).values({
    id: 1,
    data: {
      shopName: "테스트 상점",
      pay: { cardSimple: false, cardManual: false, bank: true, bankAccounts: [ACCOUNT], bankDeadlineHours: 24, cardHoldMinutes: 30, demoMode: false },
      shipping: { baseFee: 3000, freeThreshold: 50000, returnFee: 3000, defaultCarrier: "CJ대한통운", autoCompleteDays: 7 },
      points: { signupBonus: 0, reviewBonus: 0, reviewPhotoBonus: 0, minUse: 1000, minOrder: 0, maxUse: 30000, unit: 100 },
    },
  });
  await db.insert(categories).values({ id: "test", name: "테스트 분류" });
  const [o] = await db.insert(adminUsers).values({ email: "owner@example.test", name: "대표", passwordHash: "x", role: "owner" }).returning();
  owner = { id: o.id, email: o.email, name: o.name, role: "owner", permissions: {} };
});

beforeEach(() => jar.clear());

describe("최소·최대 수량", () => {
  it("장바구니 담기: 최소 수량보다 적거나 최대 수량보다 많으면 담기지 않는다", async () => {
    const { v } = await makeProduct(10000, { minQty: 2, maxQty: 5 });
    await fails(() => addItems([{ variantId: v.id, quantity: 1 }]), "QTY_LIMIT", /2개부터 살 수 있습니다/);
    await fails(() => addItems([{ variantId: v.id, quantity: 6 }]), "QTY_LIMIT", /한 번에 최대 5개까지/);
    await addItems([{ variantId: v.id, quantity: 2 }]);
    // 이미 담긴 수량에 더해서 최대를 넘어도 막는다 (2 + 4 = 6)
    await fails(() => addItems([{ variantId: v.id, quantity: 4 }]), "QTY_LIMIT");
    await addItems([{ variantId: v.id, quantity: 3 }]);
    const cart = await getCart();
    expect(cart.lines).toMatchObject([{ quantity: 5, minQty: 2, maxQty: 5, available: true }]);
    expect(cart.orderable).toBe(true);
  });

  it("같은 상품의 옵션 수량을 모두 더해 따진다", async () => {
    const { vs } = await makeProduct(10000, { minQty: 2, maxQty: 5 }, ["빨강", "파랑"]);
    const [red, blue] = vs;
    // 빨강 1 + 파랑 1 = 2개: 최소 수량을 채운다
    await addItems([
      { variantId: red.id, quantity: 1 },
      { variantId: blue.id, quantity: 1 },
    ]);
    // 빨강 3개를 더하면 5개(가능), 파랑 1개를 더 담으면 6개(불가)
    await addItems([{ variantId: red.id, quantity: 3 }]);
    await fails(() => addItems([{ variantId: blue.id, quantity: 1 }]), "QTY_LIMIT", /한 번에 최대 5개까지/);
    const cart = await getCart();
    const redLine = cart.lines.find((l) => l.variantId === red.id)!;
    const blueLine = cart.lines.find((l) => l.variantId === blue.id)!;
    expect([redLine.quantity, blueLine.quantity]).toEqual([4, 1]);

    // 수량 변경도 합계로: 파랑을 2개로 올리면 6개라 막히고, 빨강을 1개로 줄이면 합계 2개라 된다. 더 줄이는 것은 수량이 0 이 될 수 없어 삭제로만
    await fails(() => updateItem(blueLine.itemId, 2), "QTY_LIMIT");
    await updateItem(redLine.itemId, 1);
    expect((await getCart()).orderable).toBe(true);
  });

  it("수량 변경: 최소 아래로 줄이지 못한다", async () => {
    const { v } = await makeProduct(10000, { minQty: 3 });
    await addItems([{ variantId: v.id, quantity: 3 }]);
    const [l] = (await getCart()).lines;
    await fails(() => updateItem(l.itemId, 2), "QTY_LIMIT", /3개부터 살 수 있습니다/);
    await updateItem(l.itemId, 4);
    expect((await getCart()).lines[0].quantity).toBe(4);
  });

  it("주문 생성에서 다시 확인한다 (제한이 바뀌기 전에 담아 둔 장바구니·옵션 합계)", async () => {
    const { vs } = await makeProduct(10000, { minQty: 2, maxQty: 4 }, ["빨강", "파랑"]);
    // 장바구니에 직접 넣은 수량: 빨강 3 + 파랑 2 = 5개 > 최대 4개
    const over = await fillCart([
      [vs[0].id, 3],
      [vs[1].id, 2],
    ]);
    const lines = await loadCartLines(over);
    expect(lines.every((l) => !l.available && l.limitIssue === "한 번에 최대 4개까지 살 수 있습니다.")).toBe(true);
    expect(summarize(over, lines, (await getSettings()).shipping)).toMatchObject({ orderable: false, subtotal: 0 });
    await fails(() => createOrder(over, input()), "QTY_LIMIT", /한 번에 최대 4개까지/);

    const under = await fillCart([[vs[0].id, 1]]);
    await fails(() => createOrder(under, input()), "QTY_LIMIT", /2개부터 살 수 있습니다/);

    // 합계가 범위 안이면 주문된다
    const fine = await fillCart([
      [vs[0].id, 1],
      [vs[1].id, 3],
    ]);
    const o = await orderOf((await createOrder(fine, input())).orderNo);
    expect(o).toMatchObject({ subtotal: 40000, shippingFee: 3000, total: 43000 });
  });

  it("제한을 넘겨 담겨 있던 수량은 한 개씩 고쳐 나갈 수 있다", async () => {
    const { v } = await makeProduct(10000);
    await addItems([{ variantId: v.id, quantity: 6 }]);
    await db.update(products).set({ maxQty: 3 }).where(eq(products.id, v.productId));
    const [l] = (await getCart()).lines;
    expect(l).toMatchObject({ available: false, limitIssue: "한 번에 최대 3개까지 살 수 있습니다." });
    await fails(() => updateItem(l.itemId, 7), "QTY_LIMIT");
    await updateItem(l.itemId, 5);
    await updateItem(l.itemId, 3);
    expect((await getCart()).lines[0]).toMatchObject({ quantity: 3, available: true });
  });
});

describe("가격 문의 상품", () => {
  it("장바구니에 담을 수 없고, 담겨 있어도 주문할 수 없다", async () => {
    const { v, p } = await makeProduct(10000, { priceInquiry: true });
    await fails(() => addItems([{ variantId: v.id, quantity: 1 }]), "PRICE_INQUIRY", /가격 문의 상품/);

    // 담아 둔 뒤에 가격 문의로 바뀐 상품
    const plain = await makeProduct(10000);
    const cartId = await fillCart([[plain.v.id, 1]]);
    await db.update(products).set({ priceInquiry: true }).where(eq(products.id, plain.p.id));
    const [l] = await loadCartLines(cartId);
    expect(l).toMatchObject({ available: false, limitIssue: "가격 문의 상품은 주문할 수 없습니다." });
    await fails(() => createOrder(cartId, input()), "QTY_LIMIT", /가격 문의 상품은 주문할 수 없습니다/);
    expect(p.priceInquiry).toBe(true);
  });
});

describe("쿠폰 사용 제외 상품", () => {
  it("주문서 미리보기와 주문 금액이 같고, 제외 상품 금액은 할인에서 빠진다", async () => {
    const c = await makeCustomer();
    const normal = await makeProduct(20000);
    const excluded = await makeProduct(20000, { couponExcluded: true });
    const cc = await giveCoupon(c.id, { kind: "percent", value: 10 });
    const cartId = await fillCart([
      [normal.v.id, 1],
      [excluded.v.id, 1],
    ]);
    const lines = await loadCartLines(cartId);
    expect(lines.map((l) => !!l.couponExcluded)).toEqual([false, true]);
    const cart = summarize(cartId, lines, (await getSettings()).shipping);
    const sel = { order: cc, items: {} };
    const preview = computeCoupons(lines, await checkoutCoupons(c.id, lines), sel, "bank", cart.shippingBase);
    expect(preview).toMatchObject({ total: 2000, errors: {} });

    const o = await orderOf((await createOrder(cartId, input({ coupons: sel }), c.id)).orderNo);
    expect(o).toMatchObject({ subtotal: 40000, couponDiscount: 2000, shippingFee: 3000, total: 41000 });
  });

  it("최소 주문 금액은 제외 상품을 빼고 따져, 못 채우면 주문이 거절된다", async () => {
    const c = await makeCustomer();
    const normal = await makeProduct(20000);
    const excluded = await makeProduct(30000, { couponExcluded: true });
    const cc = await giveCoupon(c.id, { kind: "amount", value: 3000, minMode: "order", minOrder: 30000 });
    const lines: [number, number][] = [
      [normal.v.id, 1],
      [excluded.v.id, 1],
    ];
    await fails(() => placeOrder(lines, c.id, { coupons: { order: cc, items: {} } }), "COUPON_NOT_APPLICABLE", /30,000원 이상/);
    // 쿠폰을 쓸 수 있는 상품을 2개 담으면 40,000원으로 조건을 채운다
    const o = await orderOf(await placeOrder([[normal.v.id, 2], lines[1]], c.id, { coupons: { order: cc, items: {} } }));
    expect(o).toMatchObject({ subtotal: 70000, couponDiscount: 3000, shippingFee: 0, total: 67000 });
  });
});

describe("상품별 배송비", () => {
  it("무료배송 상품만 담으면 기본 배송비가 없다. 일반 상품과 같이 담으면 붙는다", async () => {
    const free = await makeProduct(10000, { shippingType: "free" });
    const plain = await makeProduct(10000);
    const a = await orderOf(await placeOrder([[free.v.id, 1]]));
    expect(a).toMatchObject({ subtotal: 10000, shippingFee: 0, total: 10000 });
    expect(await itemsOf(a.id)).toMatchObject([{ shippingType: "free", shippingExtra: 0 }]);

    const b = await orderOf(
      await placeOrder([
        [free.v.id, 1],
        [plain.v.id, 1],
      ]),
    );
    expect(b).toMatchObject({ subtotal: 20000, shippingFee: 3000, total: 23000 });

    // 무료배송 상품 금액도 무료배송 기준에 들어간다 (10,000 × 4 + 10,000 = 50,000)
    const c = await orderOf(
      await placeOrder([
        [free.v.id, 4],
        [plain.v.id, 1],
      ]),
    );
    expect(c).toMatchObject({ subtotal: 50000, shippingFee: 0, total: 50000 });
  });

  it("개별 배송비는 줄마다 한 번, 기본 배송비와 따로 붙고 무료배송 기준을 넘어도 남는다", async () => {
    const bulky = await makeProduct(20000, { shippingType: "extra", shippingExtra: 5000 }, ["빨강", "파랑"]);
    // 수량 2개여도 한 번만: 기본 3,000 + 개별 5,000
    const cartId = await fillCart([[bulky.vs[0].id, 2]]);
    const cart = summarize(cartId, await loadCartLines(cartId), (await getSettings()).shipping);
    expect(cart).toMatchObject({ subtotal: 40000, shippingBase: 3000, shippingExtra: 5000, shippingFee: 8000, total: 48000 });
    const a = await orderOf((await createOrder(cartId, input())).orderNo);
    expect(a).toMatchObject({ subtotal: 40000, shippingFee: 8000, total: 48000 });
    expect(await itemsOf(a.id)).toMatchObject([{ shippingType: "extra", shippingExtra: 5000 }]);

    // 옵션 두 줄이면 두 번. 80,000원으로 무료배송 기준을 넘겨도 개별 배송비는 그대로
    const b = await orderOf(
      await placeOrder([
        [bulky.vs[0].id, 2],
        [bulky.vs[1].id, 2],
      ]),
    );
    expect(b).toMatchObject({ subtotal: 80000, shippingFee: 10000, total: 90000 });
  });

  it("도서산간 추가배송비와도 같이 붙는다", async () => {
    await db.insert(shippingZones).values({ name: "제주", zipFrom: "63000", zipTo: "63644", fee: 4000 });
    const bulky = await makeProduct(20000, { shippingType: "extra", shippingExtra: 5000 });
    const o = await orderOf(await placeOrder([[bulky.v.id, 1]], null, { shipping: { ...input().shipping, zipcode: "63100" } }));
    expect(o).toMatchObject({ shippingFee: 3000 + 5000 + 4000, remoteFee: 4000, total: 32000 });
    expect(await computeAmounts(db, o)).toMatchObject({ shippingNow: 12000, shippingProductExtra: 5000, misu: 32000 });
  });

  it("부분 취소: 개별 배송비 상품을 취소하면 그 배송비도 돌려줄 금액에 들어간다", async () => {
    const bulky = await makeProduct(20000, { shippingType: "extra", shippingExtra: 5000 });
    const plain = await makeProduct(10000);
    const orderNo = await placeOrder([
      [bulky.v.id, 1],
      [plain.v.id, 1],
    ]);
    await deposit(orderNo);
    const o = await orderOf(orderNo);
    expect(o).toMatchObject({ total: 38000, receiptPrice: 38000, misu: 0 });
    const line = (await itemsOf(o.id)).find((i) => i.variantId === bulky.v.id)!;
    await applyOrderAction(owner, orderNo, { action: "items", itemIds: [line.id], to: "cancelled" });
    // 남은 것: 10,000 + 기본 배송비 3,000 = 13,000 → 25,000원(상품 20,000 + 개별 배송비 5,000) 환불
    expect(await orderOf(orderNo)).toMatchObject({ cancelPrice: 20000, misu: -25000 });
  });
});

describe("배송비 무료 쿠폰", () => {
  it("관리자 입력: 할인 값 없이 저장되고 주문서 쿠폰으로 고정된다", async () => {
    const parsed = couponInput.parse({ name: "배송비 무료 쿠폰", kind: "shipping", issueType: "down", scope: "item" });
    const c = await createCoupon(parsed);
    expect(c).toMatchObject({ kind: "shipping", scope: "order", value: 1 });
    expect(describeCoupon(c)).toBe("주문서 쿠폰 · 배송비 무료");
    // 정액·정률 쿠폰은 여전히 할인 값이 있어야 한다
    expect(couponInput.safeParse({ name: "값 없는 쿠폰", kind: "amount", issueType: "down" }).success).toBe(false);
  });

  it("기본 배송비만 면제한다. 주문 금액 제약(총액 = 상품 + 배송비 − 할인)은 그대로", async () => {
    const c = await makeCustomer();
    const plain = await makeProduct(20000);
    const cc = await giveCoupon(c.id, { kind: "shipping" });
    const o = await orderOf(await placeOrder([[plain.v.id, 1]], c.id, { coupons: { order: cc, items: {} } }));
    expect(o).toMatchObject({ subtotal: 20000, shippingFee: 3000, couponDiscount: 3000, discount: 3000, total: 20000, customerCouponId: cc });
    expect(o.shippingPolicy).toMatchObject({ baseFee: 3000, freeThreshold: 50000, shippingCoupon: 3000 });
    expect(await computeAmounts(db, o)).toMatchObject({ shippingNow: 3000, couponNow: 3000, misu: 20000 });
    const [used] = await db.select().from(customerCoupons).where(eq(customerCoupons.id, cc));
    expect(used).toMatchObject({ usedOrderId: o.id, usedDiscount: 3000 });
  });

  it("개별 배송비와 도서산간 추가배송비는 그대로 받는다", async () => {
    const c = await makeCustomer();
    const bulky = await makeProduct(20000, { shippingType: "extra", shippingExtra: 5000 });
    const cc = await giveCoupon(c.id, { kind: "shipping" });
    const o = await orderOf(await placeOrder([[bulky.v.id, 1]], c.id, { coupons: { order: cc, items: {} }, shipping: { ...input().shipping, zipcode: "63100" } }));
    expect(o).toMatchObject({ shippingFee: 12000, remoteFee: 4000, couponDiscount: 3000, total: 20000 + 5000 + 4000 });
  });

  it("배송비가 없는 주문에는 쓸 수 없다 (쿠폰이 헛되이 쓰이지 않는다)", async () => {
    const c = await makeCustomer();
    const big = await makeProduct(60000);
    const free = await makeProduct(10000, { shippingType: "free" });
    const cc = await giveCoupon(c.id, { kind: "shipping" });
    await fails(() => placeOrder([[big.v.id, 1]], c.id, { coupons: { order: cc, items: {} } }), "COUPON_NOT_APPLICABLE", /배송비가 없는 주문/);
    await fails(() => placeOrder([[free.v.id, 1]], c.id, { coupons: { order: cc, items: {} } }), "COUPON_NOT_APPLICABLE", /배송비가 없는 주문/);
    const [still] = await db.select().from(customerCoupons).where(eq(customerCoupons.id, cc));
    expect(still.usedOrderId).toBeNull();
  });

  it("부분 취소 뒤에도 배송비가 되살아나지 않고, 전체 취소하면 받은 돈 전부가 환불 금액이 된다", async () => {
    const c = await makeCustomer();
    const a = await makeProduct(10000);
    const b = await makeProduct(15000);
    const cc = await giveCoupon(c.id, { kind: "shipping" });
    const orderNo = await placeOrder(
      [
        [a.v.id, 1],
        [b.v.id, 1],
      ],
      c.id,
      { coupons: { order: cc, items: {} } },
    );
    await deposit(orderNo);
    const o = await orderOf(orderNo);
    expect(o).toMatchObject({ subtotal: 25000, shippingFee: 3000, couponDiscount: 3000, total: 25000, receiptPrice: 25000, misu: 0 });
    const items = await itemsOf(o.id);

    // 부분 취소: 15,000원 상품만 취소 → 정확히 15,000원 환불 (배송비 3,000원이 다시 붙지 않는다)
    await applyOrderAction(owner, orderNo, { action: "items", itemIds: [items.find((i) => i.variantId === b.v.id)!.id], to: "cancelled" });
    const partial = await orderOf(orderNo);
    expect(partial).toMatchObject({ status: "preparing", cancelPrice: 15000, misu: -15000 });
    expect(await computeAmounts(db, partial)).toMatchObject({ itemsPrice: 10000, shippingNow: 3000, couponNow: 3000, misu: -15000 });

    // 전체 취소: 남은 상품도 취소 → 받은 25,000원 전부 환불. 음수 결제 금액·남는 배송비 없음
    await applyOrderAction(owner, orderNo, { action: "items", itemIds: [items.find((i) => i.variantId === a.v.id)!.id], to: "cancelled" });
    const full = await orderOf(orderNo);
    expect(full).toMatchObject({ status: "cancelled", cancelPrice: 25000, misu: -25000, total: 25000 });
    expect(await computeAmounts(db, full)).toMatchObject({ itemsPrice: 0, shippingNow: 0, couponNow: 0, misu: -25000 });
  });

  it("상품 쿠폰과 같이 쓴 주문의 부분 취소", async () => {
    const c = await makeCustomer();
    const a = await makeProduct(10000);
    const b = await makeProduct(20000);
    const ship = await giveCoupon(c.id, { kind: "shipping" });
    const item = await giveCoupon(c.id, { kind: "amount", value: 2000, scope: "item" });
    const orderNo = await placeOrder(
      [
        [a.v.id, 1],
        [b.v.id, 1],
      ],
      c.id,
      { coupons: { order: ship, items: { [b.p.id]: item } } },
    );
    await deposit(orderNo);
    const o = await orderOf(orderNo);
    // 30,000 + 배송비 3,000 − (상품 쿠폰 2,000 + 배송비 쿠폰 3,000) = 28,000
    expect(o).toMatchObject({ couponDiscount: 5000, total: 28000, receiptPrice: 28000 });
    const line = (await itemsOf(o.id)).find((i) => i.variantId === a.v.id)!;
    await applyOrderAction(owner, orderNo, { action: "items", itemIds: [line.id], to: "cancelled" });
    // 남은 것: 20,000 + 3,000 − 5,000 = 18,000 → 10,000원 환불
    expect(await orderOf(orderNo)).toMatchObject({ misu: -10000 });
  });
});

describe("관리자 상품 입력", () => {
  const base = { name: "상품", categoryId: "test", price: 10000, status: "active", variants: [{ optionName: "기본", stock: 1, priceDelta: 0, active: true }] };

  it("판매 조건과 배송비를 검사한다", () => {
    expect(productInput.safeParse({ ...base, minQty: 2, maxQty: 5, couponExcluded: true, priceInquiry: false, shippingType: "extra", shippingExtra: 5000 }).success).toBe(true);
    expect(productInput.safeParse({ ...base, minQty: 0 }).success).toBe(false);
    expect(productInput.safeParse({ ...base, minQty: 3, maxQty: 2 }).success).toBe(false);
    expect(productInput.safeParse({ ...base, minQty: 3, maxQty: 0 }).success).toBe(true);
    expect(productInput.safeParse({ ...base, shippingType: "extra", shippingExtra: 0 }).success).toBe(false);
    expect(productInput.safeParse({ ...base, shippingType: "express" }).success).toBe(false);
  });

  it("상품 복사는 판매 조건과 배송비도 그대로 가져간다", async () => {
    const { p } = await makeProduct(10000, { minQty: 2, maxQty: 6, couponExcluded: true, priceInquiry: true, shippingType: "extra", shippingExtra: 7000 });
    const [copy] = await db.select().from(products).where(eq(products.id, await copyProduct(owner, p.id)));
    expect(copy).toMatchObject({ minQty: 2, maxQty: 6, couponExcluded: true, priceInquiry: true, shippingType: "extra", shippingExtra: 7000, status: "hidden" });
  });
});
