// 주문 서버 로직 확인: 부분 출고 · 취소 철회 · 옵션 변경 · 구매 전환 시점 · 환불액 권한.
// 실제 SQL 을 메모리 PGlite 에서 돌린다 (재고·쿠폰·적립금은 DB 값으로 따지는 규칙이라 가짜 DB 로는 의미가 없다).
import { and, eq, sql } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// 메일·구매 전환은 '보내라고 했는지'만 본다. 메일 내용은 buildOrderMail 을 직접 불러 확인한다
vi.mock("@/lib/server/meta-purchase", () => ({ queuePurchaseEvent: vi.fn(), purchased: () => true }));
// 설정·혜택은 한 번만 읽는다 (연결이 하나뿐인 테스트 DB 에서 트랜잭션 안 조회가 멈추지 않게. src/test/memo.ts)
vi.mock("@/lib/server/settings", async (orig) => (await import("@/test/memo")).memoSettings(await orig()));
vi.mock("@/lib/server/benefits", async (orig) => (await import("@/test/memo")).memoBenefits(await orig()));
vi.mock("@/lib/server/mail/order-mails", async (orig) => ({ ...(await orig<typeof import("./mail/order-mails")>()), queueOrderMail: vi.fn() }));

import { db, schema } from "@/lib/db";
import { migrateTestDb } from "@/test/db";
import type { Admin } from "./admin/auth";
import { applyOrderAction, bulkOrderAction, changeOrderItemOption, listAdminOrders, listOrderItems, orderTabCounts, previewCancelWithdraw, withdrawOrderCancel } from "./admin/orders";
import { exportOrdersCsv, importTracking } from "./admin/order-files";
import { getBenefitRules } from "./benefits";
import { AppError } from "./errors";
import { itemsOrderStatus } from "./order-flow";
import { buildOrderMail, queueOrderMail } from "./mail/order-mails";
import { queuePurchaseEvent } from "./meta-purchase";
import { autoCompleteShipped, bankTransferOf, cancelByCustomer, createOrder, expireBankOrders, toOrderDetail, type OrderInput } from "./orders";
import { pointBalance } from "./points";
import { WITHDRAW_CARD_HOLD_HOURS } from "./pricing";
import { getSettings, trackUrlFor } from "./settings";
import { availableStock } from "./stock";

const { orders, orderItems, categories, products, productVariants, customers, carts, cartItems, coupons, customerCoupons, pointLedger, adminUsers, shopSettings, adminLogs } = schema;

const purchase = vi.mocked(queuePurchaseEvent);
const mail = vi.mocked(queueOrderMail);

const ACCOUNT = "테스트은행 123-456-7890 상점";
let owner: Admin;
let staff: Admin;
let seq = 0;

beforeAll(async () => {
  await migrateTestDb();
  await db.insert(shopSettings).values({
    id: 1,
    data: {
      shopName: "테스트 상점",
      pay: { cardSimple: false, cardManual: false, bank: true, bankAccounts: [ACCOUNT], bankDeadlineHours: 24, cardHoldMinutes: 30, demoMode: false },
      shipping: { baseFee: 3000, freeThreshold: 50000, returnFee: 3000, defaultCarrier: "CJ대한통운", autoCompleteDays: 7 },
      // 고객이 직접 옵션을 바꾸는 기능을 켠 쇼핑몰 (기본은 꺼짐 — 꺼진 경우는 admin/exchange.test.ts)
      checkout: { customerOptionChange: true },
    },
  });
  await db.insert(categories).values({ id: "test", name: "테스트 분류" });
  const [o, s] = await db
    .insert(adminUsers)
    .values([
      { email: "owner@example.test", name: "대표", passwordHash: "x", role: "owner" },
      { email: "staff@example.test", name: "직원", passwordHash: "x", role: "staff", permissions: { orders: "write" } },
    ])
    .returning();
  // 설정·혜택을 트랜잭션 밖에서 미리 읽어 둔다
  await getSettings();
  await getBenefitRules();
  owner = { id: o.id, email: o.email, name: o.name, role: "owner", permissions: {} };
  staff = { id: s.id, email: s.email, name: s.name, role: "staff", permissions: { orders: "write" } };
});

beforeEach(() => {
  purchase.mockClear();
  mail.mockClear();
});

/** 상품 하나 + 옵션들. 옵션: [이름, 재고, 추가금] */
async function makeProduct(name: string, price: number, options: [string, number, number?][]) {
  const [p] = await db.insert(products).values({ name, price, status: "active", categoryId: "test" }).returning();
  const vs = await db
    .insert(productVariants)
    .values(options.map(([optionName, stock, priceDelta], sort) => ({ productId: p.id, optionName, stock, priceDelta: priceDelta ?? 0, sort })))
    .returning();
  return { product: p, variants: vs };
}

async function makeCustomer() {
  seq += 1;
  const [c] = await db
    .insert(customers)
    .values({ email: `c${seq}@example.test`, passwordHash: "x", name: `고객${seq}`, phone: `0101111${String(seq).padStart(4, "0")}`, termsAgreedAt: new Date(), privacyAgreedAt: new Date() })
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

/** 장바구니에 담아 무통장 주문을 만든다. lines: [옵션 id, 수량] */
async function placeOrder(lines: [number, number][], opts: { customerId?: number; input?: Partial<OrderInput> } = {}) {
  const [cart] = await db.insert(carts).values({}).returning();
  await db.insert(cartItems).values(lines.map(([variantId, quantity]) => ({ cartId: cart.id, variantId, quantity })));
  const created = await createOrder(cart.id, input(opts.input), opts.customerId ?? null);
  return { orderNo: created.orderNo, cartId: cart.id };
}

const orderOf = async (orderNo: string) => (await db.select().from(orders).where(eq(orders.orderNo, orderNo)))[0];
const itemsOf = async (orderId: number) => db.select().from(orderItems).where(eq(orderItems.orderId, orderId)).orderBy(orderItems.id);
const stockOf = async (variantId: number) => (await db.select({ stock: productVariants.stock }).from(productVariants).where(eq(productVariants.id, variantId)))[0].stock;
const availOf = async (variantId: number) => (await availableStock(db, [variantId])).get(variantId);

/** 상품 3개(옵션 하나씩)를 주문해 입금·준비까지 보낸다 */
async function threeItemOrder() {
  const a = await makeProduct(`티셔츠 ${++seq}`, 20000, [["블랙", 5]]);
  const b = await makeProduct(`바지 ${++seq}`, 30000, [["M", 5]]);
  const c = await makeProduct(`양말 ${++seq}`, 5000, [["FREE", 5]]);
  const { orderNo } = await placeOrder([
    [a.variants[0].id, 1],
    [b.variants[0].id, 2],
    [c.variants[0].id, 1],
  ]);
  const r = await bulkOrderAction(owner, { to: "paid", orderNos: [orderNo], thenPrepare: true });
  expect(r).toEqual({ done: 1, failed: [] });
  const order = await orderOf(orderNo);
  return { orderNo, order, items: await itemsOf(order.id), variants: [a.variants[0], b.variants[0], c.variants[0]] };
}

describe("부분 출고", () => {
  it("① 3개 중 1개만 출고하면 주문은 준비, 그 상품만 배송, 메일도 그 상품만", async () => {
    const { orderNo, order, items, variants } = await threeItemOrder();
    mail.mockClear();

    const r = await bulkOrderAction(owner, {
      to: "shipped",
      orderNos: [orderNo],
      thenPrepare: false,
      shipments: { [orderNo]: { carrier: "CJ대한통운", trackingNo: "1111-2222-3333", itemIds: [items[0].id] } },
    });
    expect(r).toEqual({ done: 1, failed: [] });

    const after = await orderOf(orderNo);
    expect(after.status).toBe("preparing");
    const its = await itemsOf(order.id);
    expect(its.map((i) => i.status)).toEqual(["shipped", "preparing", "preparing"]);
    expect(its[0]).toMatchObject({ carrier: "CJ대한통운", trackingNo: "1111-2222-3333", stockUsed: true });
    expect(its[0].shippedAt).toBeInstanceOf(Date);
    expect(its[1].trackingNo).toBeNull();
    // 나간 상품만 창고재고에서 빠진다. 남은 상품은 예약만
    expect(await stockOf(variants[0].id)).toBe(4);
    expect(await stockOf(variants[1].id)).toBe(5);
    expect(await availOf(variants[1].id)).toBe(3);

    // 메일: 이번에 나간 상품만
    expect(mail).toHaveBeenCalledTimes(1);
    expect(mail).toHaveBeenCalledWith("shipped", order.id, [items[0].id]);
    const m = await buildOrderMail("shipped", order.id, [items[0].id]);
    expect(m?.subject).toContain(orderNo);
    expect(m?.html).toContain("상품 일부가 먼저 출고되었습니다");
    expect(m?.text).toContain(items[0].productName);
    expect(m?.text).not.toContain(items[1].productName);
    expect(m?.text).not.toContain(items[2].productName);
    expect(m?.text).toContain("1111-2222-3333");
    // 일부만 안내하는 메일에는 주문 전체 결제 금액을 붙이지 않는다
    expect(m?.text).not.toContain("결제 금액");

    // 고객 화면: 운송장 묶음 하나 + 부분 출고 표시
    const detail = await toOrderDetail(after);
    expect(detail.partialShipped).toBe(true);
    expect(detail.shipments).toHaveLength(1);
    expect(detail.shipments[0]).toMatchObject({ carrier: "CJ대한통운", trackingNo: "1111-2222-3333", delivered: false });
    expect(detail.shipments[0].trackUrl).toContain("wblNo=111122223333");

    // 관리자 목록: 배송준비중에도, 배송중에도 보인다. 상품마다 운송장이 내려온다
    for (const tab of ["ready", "shipping"]) {
      const list = await listAdminOrders({ tab, q: orderNo, field: "orderNo" });
      expect(list.rows.map((x) => x.orderNo)).toEqual([orderNo]);
      expect(list.rows[0].items.map((x) => x.trackingNo)).toEqual(["1111-2222-3333", null, null]);
      expect(list.rows[0].items[0].id).toBe(items[0].id);
    }
    // 운송장번호로 찾기 (하이픈 없이 넣어도)
    expect((await listAdminOrders({ q: "111122223333", field: "tracking" })).rows.map((x) => x.orderNo)).toEqual([orderNo]);
    expect((await listAdminOrders({ q: "111122223333" })).rows.map((x) => x.orderNo)).toEqual([orderNo]);
  });

  it("② 남은 상품을 출고하면 주문이 배송이 되고, 운송장이 둘로 보인다", async () => {
    const { orderNo, order, items } = await threeItemOrder();
    await bulkOrderAction(owner, { to: "shipped", orderNos: [orderNo], thenPrepare: false, shipments: { [orderNo]: { carrier: "CJ대한통운", trackingNo: "AAAA1111", itemIds: [items[0].id] } } });
    mail.mockClear();

    const rest = [items[1].id, items[2].id];
    const r = await bulkOrderAction(owner, { to: "shipped", orderNos: [orderNo], thenPrepare: false, shipments: { [orderNo]: { carrier: "한진", trackingNo: "BBBB2222", itemIds: rest } } });
    expect(r).toEqual({ done: 1, failed: [] });

    const after = await orderOf(orderNo);
    expect(after.status).toBe("shipped");
    expect(after).toMatchObject({ carrier: "한진", trackingNo: "BBBB2222" });
    const its = await itemsOf(order.id);
    expect(its.map((i) => i.status)).toEqual(["shipped", "shipped", "shipped"]);
    // 먼저 나간 상품의 운송장은 그대로
    expect(its.map((i) => i.trackingNo)).toEqual(["AAAA1111", "BBBB2222", "BBBB2222"]);

    expect(mail).toHaveBeenCalledTimes(1);
    expect(mail).toHaveBeenCalledWith("shipped", order.id, rest);
    const m = await buildOrderMail("shipped", order.id, rest);
    expect(m?.html).toContain("남은 상품이 출고되었습니다");
    expect(m?.text).not.toContain(items[0].productName);
    expect(m?.text).toContain(items[1].productName);

    const detail = await toOrderDetail(after);
    expect(detail.partialShipped).toBe(false);
    expect(detail.shipments.map((s) => s.trackingNo)).toEqual(["AAAA1111", "BBBB2222"]);
    expect(detail.shipments[1].items).toHaveLength(2);
  });

  it("상품을 고르지 않으면 주문 전체 출고: 상품마다 같은 운송장이 적힌다", async () => {
    const { orderNo, order } = await threeItemOrder();
    await bulkOrderAction(owner, { to: "shipped", orderNos: [orderNo], thenPrepare: false, shipments: { [orderNo]: { carrier: "롯데", trackingNo: "4040-5050-6060" } } });
    expect((await orderOf(orderNo)).status).toBe("shipped");
    expect((await itemsOf(order.id)).map((i) => i.trackingNo)).toEqual(["4040-5050-6060", "4040-5050-6060", "4040-5050-6060"]);
    const detail = await toOrderDetail(await orderOf(orderNo));
    expect(detail.shipments).toHaveLength(1);
    // 롯데는 조회 주소에 하이픈 없이 넣는다
    expect(detail.shipments[0].trackUrl).toMatch(/InvNo=404050506060$/);
  });

  it("부분 출고 주문의 일괄 완료는 나간 상품만 완료로 바꾸고 주문은 그대로 둔다", async () => {
    const { orderNo, order, items } = await threeItemOrder();
    await bulkOrderAction(owner, { to: "shipped", orderNos: [orderNo], thenPrepare: false, shipments: { [orderNo]: { carrier: "CJ대한통운", trackingNo: "CCCC3333", itemIds: [items[0].id] } } });
    const r = await bulkOrderAction(owner, { to: "delivered", orderNos: [orderNo], thenPrepare: false });
    expect(r.done).toBe(1);
    expect((await orderOf(orderNo)).status).toBe("preparing");
    expect((await itemsOf(order.id)).map((i) => i.status)).toEqual(["delivered", "preparing", "preparing"]);
    // 나간 상품이 없는 준비 주문은 완료로 바꿀 수 없다 (실패 사유는 한글 상태 이름으로)
    const other = await threeItemOrder();
    const bad = await bulkOrderAction(owner, { to: "delivered", orderNos: [other.orderNo], thenPrepare: false });
    expect(bad.done).toBe(0);
    expect(bad.failed[0].message).toContain("배송 중인 상품이 없습니다");
  });

  it("부분 출고 뒤 남은 상품을 모두 취소하면 주문이 배송으로 넘어간다 (메일은 다시 보내지 않는다)", async () => {
    const { orderNo, order, items } = await threeItemOrder();
    await bulkOrderAction(owner, { to: "shipped", orderNos: [orderNo], thenPrepare: false, shipments: { [orderNo]: { carrier: "CJ대한통운", trackingNo: "DDDD4444", itemIds: [items[0].id] } } });
    mail.mockClear();
    await applyOrderAction(owner, orderNo, { action: "items", itemIds: [items[1].id, items[2].id], to: "cancelled" });
    const after = await orderOf(orderNo);
    expect(after.status).toBe("shipped");
    expect(after.cancelPrice).toBe(items[1].unitPrice * items[1].quantity + items[2].unitPrice * items[2].quantity);
    expect((await itemsOf(order.id)).map((i) => i.status)).toEqual(["shipped", "cancelled", "cancelled"]);
    expect(mail).not.toHaveBeenCalled();
  });

  it("주문 상세에서 상품 상태를 배송으로 바꿀 때 운송장을 상품마다 남긴다 (입금 전 주문도)", async () => {
    const a = await makeProduct(`가방 ${++seq}`, 20000, [["블랙", 5]]);
    const b = await makeProduct(`모자 ${++seq}`, 10000, [["FREE", 5]]);
    const { orderNo } = await placeOrder([
      [a.variants[0].id, 1],
      [b.variants[0].id, 1],
    ]);
    const order = await orderOf(orderNo);
    const items = await itemsOf(order.id);
    // 운송장 없이는 바꿀 수 없다
    await expect(applyOrderAction(owner, orderNo, { action: "items", itemIds: [items[0].id], to: "shipped" })).rejects.toThrow("운송장");
    expect((await itemsOf(order.id)).map((i) => i.status)).toEqual(["pending_payment", "pending_payment"]);

    const shippedAt = new Date("2026-12-01T03:00:00Z");
    await applyOrderAction(owner, orderNo, { action: "items", itemIds: [items[0].id], to: "shipped", shipment: { carrier: "한진택배", trackingNo: "1234-5678-9012", shippedAt } });
    const after = await itemsOf(order.id);
    expect(after.map((i) => [i.status, i.carrier, i.trackingNo])).toEqual([
      ["shipped", "한진택배", "1234-5678-9012"],
      // 아직 안 나간 상품은 입금 처리와 함께 준비로 맞춘다
      ["preparing", null, null],
    ]);
    expect(after[0].shippedAt?.toISOString()).toBe(shippedAt.toISOString());
    expect(after[0].stockUsed).toBe(true);
    // 주문의 운송장 칸에는 가장 최근 운송장, 안내 메일에는 이번에 나간 상품만. 남은 상품이 있으므로 주문은 준비 (받은 금액은 채운다)
    const o = await orderOf(orderNo);
    expect([o.status, o.carrier, o.trackingNo]).toEqual(["preparing", "한진택배", "1234-5678-9012"]);
    expect(o).toMatchObject({ receiptPrice: 33000, misu: 0 });
    expect(mail.mock.calls.filter((c) => c[0] === "shipped")).toEqual([["shipped", order.id, [items[0].id]]]);
    // 먼저 나간 상품의 운송장을 남은 상품에 옮겨 적지 않는다 (운송장 없이는 여전히 못 바꾼다)
    await expect(applyOrderAction(owner, orderNo, { action: "items", itemIds: [items[1].id], to: "shipped" })).rejects.toThrow("운송장");
    expect((await itemsOf(order.id)).map((i) => [i.status, i.trackingNo])[1]).toEqual(["preparing", null]);
    // 남은 상품을 배송으로 바꾸면 그때 주문이 배송이 된다
    await applyOrderAction(owner, orderNo, { action: "items", itemIds: [items[1].id], to: "shipped", shipment: { carrier: "한진택배", trackingNo: "2222-3333-4444" } });
    expect((await orderOf(orderNo)).status).toBe("shipped");
    expect((await itemsOf(order.id)).map((i) => i.status)).toEqual(["shipped", "shipped"]);
    // 다른 표기로 저장된 택배사도 목록에서 조회 주소를 찾는다 (하이픈은 뺀다)
    const row = (await listOrderItems({ q: orderNo, itemStatus: "shipped" })).rows[0];
    expect(trackUrlFor(row.carrier, row.trackingNo)).toMatch(/hanjin.*wblnumText2=123456789012$/);
  });

  it("섞어 고른 상품(준비 1 + 취소 1)을 배송으로 바꿔도 다른 상품이 준비 중이면 주문은 준비로 남는다", async () => {
    const { orderNo, order, items } = await threeItemOrder();
    await applyOrderAction(owner, orderNo, { action: "items", itemIds: [items[1].id], to: "cancelled" });
    expect((await orderOf(orderNo)).status).toBe("preparing");
    mail.mockClear();

    const shipment = { carrier: "CJ대한통운", trackingNo: "MIX-0001" };
    await applyOrderAction(owner, orderNo, { action: "items", itemIds: [items[0].id, items[1].id], to: "shipped", shipment });
    expect((await itemsOf(order.id)).map((i) => [i.status, i.trackingNo])).toEqual([
      ["shipped", "MIX-0001"],
      ["shipped", "MIX-0001"],
      ["preparing", null],
    ]);
    const o = await orderOf(orderNo);
    expect([o.status, o.trackingNo]).toEqual(["preparing", "MIX-0001"]);
    // 나간 상품만 안내하고, 주문은 배송준비·배송중 양쪽 목록에 보인다
    expect(mail.mock.calls).toEqual([["shipped", order.id, [items[0].id, items[1].id]]]);
    for (const tab of ["ready", "shipping"]) expect((await listAdminOrders({ tab, q: orderNo, field: "orderNo" })).rows, tab).toHaveLength(1);

    // 나간 상품 하나를 완료로 바꿔도 주문은 준비 그대로
    await applyOrderAction(owner, orderNo, { action: "items", itemIds: [items[0].id], to: "delivered" });
    expect((await orderOf(orderNo)).status).toBe("preparing");

    // 마지막 상품이 나가면 배송, 모두 완료가 되어야 완료
    await applyOrderAction(owner, orderNo, { action: "items", itemIds: [items[2].id], to: "shipped", shipment: { carrier: "CJ대한통운", trackingNo: "MIX-0002" } });
    expect((await orderOf(orderNo)).status).toBe("shipped");
    await applyOrderAction(owner, orderNo, { action: "items", itemIds: [items[1].id], to: "delivered" });
    expect((await orderOf(orderNo)).status).toBe("shipped");
    await applyOrderAction(owner, orderNo, { action: "items", itemIds: [items[2].id], to: "delivered" });
    const done = await orderOf(orderNo);
    expect(done.status).toBe("delivered");
    expect(done.deliveredAt).not.toBeNull();
  });

  it("남은 상품이 취소뿐이면 고른 상품을 배송으로 바꿀 때 주문도 배송이 된다 (교환 전 줄·취소 상품은 따지지 않는다)", async () => {
    const { orderNo, order, items } = await threeItemOrder();
    await applyOrderAction(owner, orderNo, { action: "items", itemIds: [items[2].id], to: "cancelled" });
    await applyOrderAction(owner, orderNo, { action: "items", itemIds: [items[0].id, items[1].id], to: "shipped", shipment: { carrier: "CJ대한통운", trackingNo: "ALL-0001" } });
    expect((await orderOf(orderNo)).status).toBe("shipped");
    expect((await itemsOf(order.id)).map((i) => i.status)).toEqual(["shipped", "shipped", "cancelled"]);
  });

  it("itemsOrderStatus: 남은 상품 전체로 주문 상태를 정한다", () => {
    const row = (status: string, exchangeRole: string | null = null) => ({ status, exchangeRole });
    expect(itemsOrderStatus([row("shipped"), row("preparing")])).toBe("preparing");
    expect(itemsOrderStatus([row("shipped"), row("paid")])).toBe("preparing");
    expect(itemsOrderStatus([row("delivered"), row("pending_payment")])).toBe("preparing");
    expect(itemsOrderStatus([row("shipped"), row("cancelled"), row("returned"), row("soldout")])).toBe("shipped");
    expect(itemsOrderStatus([row("shipped"), row("delivered")])).toBe("shipped");
    expect(itemsOrderStatus([row("delivered"), row("delivered")])).toBe("delivered");
    // 교환 전 줄은 '교환' 상태로 남아 있어도 따지지 않는다
    expect(itemsOrderStatus([row("exchanged", "old"), row("shipped", "new")])).toBe("shipped");
    expect(itemsOrderStatus([row("cancelled"), row("exchanged", "old")])).toBeNull();
  });

  it("완료 → 배송 되돌리기는 적힌 운송장을 그대로 두고, 새 운송장을 주면 그 상품만 바뀐다", async () => {
    const { orderNo, order, items } = await threeItemOrder();
    await bulkOrderAction(owner, { to: "shipped", orderNos: [orderNo], thenPrepare: false, shipments: { [orderNo]: { carrier: "CJ대한통운", trackingNo: "GGGG7777" } } });
    await bulkOrderAction(owner, { to: "delivered", orderNos: [orderNo], thenPrepare: false });
    mail.mockClear();
    await applyOrderAction(owner, orderNo, { action: "items", itemIds: [items[0].id], to: "shipped" });
    expect((await itemsOf(order.id)).map((i) => [i.status, i.trackingNo])).toEqual([
      ["shipped", "GGGG7777"],
      ["delivered", "GGGG7777"],
      ["delivered", "GGGG7777"],
    ]);
    // 완료된 주문을 되돌릴 때는 출고 안내를 다시 보내지 않는다
    expect(mail).not.toHaveBeenCalled();
    await applyOrderAction(owner, orderNo, { action: "items", itemIds: [items[1].id], to: "shipped", shipment: { carrier: "롯데", trackingNo: "HHHH8888" } });
    expect((await itemsOf(order.id)).map((i) => i.trackingNo)).toEqual(["GGGG7777", "HHHH8888", "GGGG7777"]);
    expect((await orderOf(orderNo)).trackingNo).toBe("HHHH8888");
  });

  it("상품에 운송장이 없던 예전 주문은 주문의 운송장을 상품에 옮겨 적는다", async () => {
    const { orderNo, order, items } = await threeItemOrder();
    await bulkOrderAction(owner, { to: "shipped", orderNos: [orderNo], thenPrepare: false, shipments: { [orderNo]: { carrier: "우체국", trackingNo: "IIII9999" } } });
    await bulkOrderAction(owner, { to: "delivered", orderNos: [orderNo], thenPrepare: false });
    await db.update(orderItems).set({ carrier: null, trackingNo: null, shippedAt: null }).where(eq(orderItems.orderId, order.id));
    await applyOrderAction(owner, orderNo, { action: "items", itemIds: [items[2].id], to: "shipped" });
    expect((await itemsOf(order.id)).map((i) => [i.carrier, i.trackingNo])).toEqual([
      [null, null],
      [null, null],
      ["우체국", "IIII9999"],
    ]);
  });

  it("부분 출고 주문의 결제상세를 운송장 그대로 저장해도 남은 상품이 출고되지 않는다", async () => {
    const { orderNo, order, items } = await threeItemOrder();
    await bulkOrderAction(owner, { to: "shipped", orderNos: [orderNo], thenPrepare: false, shipments: { [orderNo]: { carrier: "CJ대한통운", trackingNo: "EEEE5555", itemIds: [items[0].id] } } });
    const now = await orderOf(orderNo);
    const receipt = { action: "receipt" as const, depositorName: now.depositorName ?? "", receiptPrice: now.receiptPrice, paidAt: now.paidAt, refundPrice: now.refundPrice, carrier: "CJ대한통운", shippedAt: now.shippedAt };
    await applyOrderAction(owner, orderNo, { ...receipt, trackingNo: "EEEE5555" });
    expect((await orderOf(orderNo)).status).toBe("preparing");
    expect((await itemsOf(order.id)).map((i) => i.status)).toEqual(["shipped", "preparing", "preparing"]);
    // 새 운송장을 넣으면 남은 상품이 그 운송장으로 나간다
    await applyOrderAction(owner, orderNo, { ...receipt, trackingNo: "FFFF6666" });
    expect((await orderOf(orderNo)).status).toBe("shipped");
    expect((await itemsOf(order.id)).map((i) => i.trackingNo)).toEqual(["EEEE5555", "FFFF6666", "FFFF6666"]);
  });

  it("먼저 나간 상품은 날수가 지나면 자동으로 완료되고, 아직 안 지난 출고분은 그대로다", async () => {
    const { orderNo, order, items } = await threeItemOrder();
    const old = new Date(Date.now() - 10 * 86_400_000);
    await bulkOrderAction(owner, { to: "shipped", orderNos: [orderNo], thenPrepare: false, shipments: { [orderNo]: { carrier: "CJ대한통운", trackingNo: "GGGG7777", shippedAt: old, itemIds: [items[0].id] } } });
    await bulkOrderAction(owner, { to: "shipped", orderNos: [orderNo], thenPrepare: false, shipments: { [orderNo]: { carrier: "CJ대한통운", trackingNo: "HHHH8888", itemIds: [items[1].id] } } });
    expect(await autoCompleteShipped(7)).toBeGreaterThanOrEqual(1);
    expect((await orderOf(orderNo)).status).toBe("preparing");
    expect((await itemsOf(order.id)).map((i) => i.status)).toEqual(["delivered", "shipped", "preparing"]);
  });

  it("엑셀: 주문상품번호·상품별 운송장이 내려가고, 채워서 올리면 상품별로 출고된다", async () => {
    const { orderNo, order, items } = await threeItemOrder();
    await bulkOrderAction(owner, { to: "shipped", orderNos: [orderNo], thenPrepare: false, shipments: { [orderNo]: { carrier: "CJ대한통운", trackingNo: "JJJJ1010", itemIds: [items[0].id] } } });

    const { csv } = await exportOrdersCsv({ q: orderNo, field: "orderNo" });
    const [head, ...lines] = csv.replace(/^﻿/, "").trim().split(/\r?\n/).map((l) => l.split(","));
    const col = (name: string) => head.indexOf(name);
    expect(col("주문상품번호")).toBeGreaterThan(0);
    expect(lines.map((l) => l[col("주문상품번호")])).toEqual(items.map((i) => String(i.id)));
    // 아직 안 나간 상품의 운송장 칸은 비어 있다 (다시 올릴 때 먼저 나간 운송장으로 출고되지 않게)
    expect(lines.map((l) => l[col("송장번호")])).toEqual(["JJJJ1010", "", ""]);

    // 남은 두 상품에 서로 다른 운송장을 채워 올린다 (먼저 나간 줄은 그대로 둔다)
    const upload = ["주문번호,택배사,송장번호,주문상품번호", `${orderNo},CJ대한통운,JJJJ1010,${items[0].id}`, `${orderNo},한진택배,KKKK2020,${items[1].id}`, `${orderNo},롯데택배,LLLL3030,${items[2].id}`].join("\n");
    const result = await importTracking(owner, Buffer.from(upload, "utf8"));
    expect(result.results.filter((x) => !x.ok)).toEqual([]);
    expect((await orderOf(orderNo)).status).toBe("shipped");
    const its = await itemsOf(order.id);
    expect(its.map((i) => [i.carrier, i.trackingNo])).toEqual([
      ["CJ대한통운", "JJJJ1010"],
      ["한진", "KKKK2020"],
      ["롯데", "LLLL3030"],
    ]);
  });

  it("주문상품 목록: 상품 상태·상품명으로 거르고 상품별 운송장을 보여 준다", async () => {
    const { orderNo, items } = await threeItemOrder();
    await bulkOrderAction(owner, { to: "shipped", orderNos: [orderNo], thenPrepare: false, shipments: { [orderNo]: { carrier: "CJ대한통운", trackingNo: "MMMM4040", itemIds: [items[1].id] } } });
    const shipped = await listOrderItems({ q: orderNo, field: "orderNo", itemStatus: "shipped" });
    expect(shipped.rows.map((r) => r.id)).toEqual([items[1].id]);
    expect(shipped.rows[0]).toMatchObject({ carrier: "CJ대한통운", trackingNo: "MMMM4040", orderStatus: "preparing" });
    expect(shipped.sums).toEqual({ qty: 2, amount: 60000 });
    const byName = await listOrderItems({ q: orderNo, field: "orderNo", product: items[2].productName });
    expect(byName.rows.map((r) => r.id)).toEqual([items[2].id]);
    expect(byName.rows[0].trackingNo).toBeNull();
    // 모르는 상태 값은 조건으로 쓰지 않는다
    expect((await listOrderItems({ q: orderNo, field: "orderNo", itemStatus: "nope" })).total).toBe(3);
  });
});

describe("취소 철회", () => {
  it("③ 미입금 자동 취소 → 철회하면 재고·쿠폰·적립금이 취소 전과 같다", async () => {
    const customer = await makeCustomer();
    const p = await makeProduct(`코트 ${++seq}`, 120000, [["L", 3]]);
    const v = p.variants[0].id;
    const [coupon] = await db.insert(coupons).values({ name: "3천원 할인", kind: "amount", value: 3000, issueType: "target" }).returning();
    const [cc] = await db
      .insert(customerCoupons)
      .values({ couponId: coupon.id, customerId: customer.id, expiresAt: new Date(Date.now() + 30 * 86_400_000) })
      .returning();
    await db.insert(pointLedger).values({ customerId: customer.id, delta: 5000, kind: "admin", memo: "테스트 지급" });

    const { orderNo } = await placeOrder([[v, 2]], { customerId: customer.id, input: { pointsToUse: 2000, coupons: { order: cc.id, items: {} } } });
    const placed = await orderOf(orderNo);
    expect(placed).toMatchObject({ status: "pending_payment", couponDiscount: 3000, pointsUsed: 2000, total: 240000 - 3000 - 2000, misu: 235000 });
    const snapshot = async () => ({
      available: await availOf(v),
      stock: await stockOf(v),
      points: (await pointBalance(customer.id)).available,
      coupon: (await db.select().from(customerCoupons).where(eq(customerCoupons.id, cc.id))).map((c) => ({ usedOrderId: c.usedOrderId, usedDiscount: c.usedDiscount, usedProductId: c.usedProductId }))[0],
      order: await orderOf(orderNo).then((o) => ({ status: o.status, misu: o.misu, total: o.total, receiptPrice: o.receiptPrice, cancelPrice: o.cancelPrice })),
      items: (await itemsOf(placed.id)).map((i) => i.status),
    });
    const before = await snapshot();
    expect(before).toMatchObject({ available: 1, stock: 3, points: 3000, coupon: { usedOrderId: placed.id, usedDiscount: 3000 } });

    // 입금기한을 지나게 하고 자동 취소를 돌린다
    await db.update(orders).set({ expiresAt: new Date(Date.now() - 60_000) }).where(eq(orders.id, placed.id));
    expect(await expireBankOrders()).toBe(1);
    const cancelled = await snapshot();
    expect(cancelled).toMatchObject({ available: 3, points: 5000, coupon: { usedOrderId: null }, order: { status: "cancelled" }, items: ["cancelled"] });
    expect((await orderOf(orderNo)).cancelSnapshot).toMatchObject({ status: "pending_payment", coupons: [{ id: cc.id, discount: 3000, productId: null }] });

    // 미리보기: 취소할 때의 기록으로 되돌린다
    const plan = await previewCancelWithdraw(orderNo);
    expect(plan).toMatchObject({ blockers: [], exact: true, toStatus: "pending_payment", points: 2000 });
    expect(plan?.stock).toEqual([{ name: expect.stringContaining("코트"), quantity: 2, kind: "reserve" }]);
    expect(plan?.coupons.map((c) => c.id)).toEqual([cc.id]);
    expect(plan?.warnings).toEqual([]);

    const done = await withdrawOrderCancel(owner, orderNo);
    expect(done.exact).toBe(true);
    expect(await snapshot()).toEqual(before);
    const revived = await orderOf(orderNo);
    expect(revived).toMatchObject({ cancelledAt: null, cancelReason: null, cancelSnapshot: null });
    // 입금기한을 지금부터 다시 준다 (그대로면 다음 자동 취소가 바로 다시 취소한다)
    expect(revived.expiresAt.getTime()).toBeGreaterThan(Date.now() + 23 * 3600_000);
    expect(await expireBankOrders()).toBe(0);
    // 고객 메일은 보내지 않는다. 구매 전환도 보내지 않는다
    expect(mail.mock.calls.filter(([kind]) => kind !== "bank_pending")).toEqual([]);
    expect(purchase).not.toHaveBeenCalled();
    // 관리자 작업 기록
    const logs = await db.select().from(adminLogs).where(and(eq(adminLogs.target, `order:${orderNo}`), eq(adminLogs.action, "order.cancel_withdraw")));
    expect(logs).toHaveLength(1);

    // 두 번 누르면 막힌다 (재고·적립금이 두 번 움직이지 않는다)
    await expect(withdrawOrderCancel(owner, orderNo)).rejects.toMatchObject({ status: 409, code: "NOT_WITHDRAWABLE" });
    expect(await snapshot()).toEqual(before);

    // 다시 취소해도 적립금·쿠폰이 한 번만 돌아온다
    await bulkOrderAction(owner, { to: "cancelled", orderNos: [orderNo], thenPrepare: false });
    expect(await snapshot()).toMatchObject({ available: 3, points: 5000, coupon: { usedOrderId: null } });
  });

  it("그 사이 재고가 팔렸거나 고객이 적립금·쿠폰을 써 버렸으면 철회를 막는다", async () => {
    const customer = await makeCustomer();
    const p = await makeProduct(`가방 ${++seq}`, 150000, [["ONE", 1]]);
    const v = p.variants[0].id;
    await db.insert(pointLedger).values({ customerId: customer.id, delta: 3000, kind: "admin", memo: "테스트 지급" });
    const { orderNo } = await placeOrder([[v, 1]], { customerId: customer.id, input: { pointsToUse: 3000 } });
    await bulkOrderAction(owner, { to: "cancelled", orderNos: [orderNo], thenPrepare: false });
    // 다른 고객이 마지막 1개를 주문하고, 이 고객은 돌려받은 적립금을 써 버렸다
    await placeOrder([[v, 1]]);
    await db.insert(pointLedger).values({ customerId: customer.id, delta: -3000, kind: "admin", memo: "테스트 차감" });

    const plan = await previewCancelWithdraw(orderNo);
    expect(plan?.blockers.join(" ")).toContain("재고가 부족합니다");
    expect(plan?.blockers.join(" ")).toContain("고객 적립금이 부족합니다");
    await expect(withdrawOrderCancel(owner, orderNo)).rejects.toBeInstanceOf(AppError);
    expect((await orderOf(orderNo)).status).toBe("cancelled");
  });

  it("고객이 직접 취소해 장바구니로 되돌린 주문은 철회 미리보기에서 알린다", async () => {
    const p = await makeProduct(`모자 ${++seq}`, 20000, [["FREE", 4]]);
    const { orderNo, cartId } = await placeOrder([[p.variants[0].id, 1]]);
    expect(await cancelByCustomer(orderNo, cartId)).toBe("cancelled");
    expect(await db.select().from(cartItems).where(eq(cartItems.cartId, cartId))).toHaveLength(1);
    const plan = await previewCancelWithdraw(orderNo);
    expect(plan?.blockers).toEqual([]);
    expect(plan?.warnings.join(" ")).toContain("장바구니");
  });

  it("환불액이 입력된 주문·취소가 아닌 주문은 철회할 수 없다", async () => {
    const { orderNo, items } = await threeItemOrder();
    expect((await previewCancelWithdraw(orderNo))?.blockers.join(" ")).toContain("취소된 주문이 아닙니다");
    await applyOrderAction(owner, orderNo, { action: "items", itemIds: items.map((i) => i.id), to: "cancelled" });
    const cancelled = await orderOf(orderNo);
    expect(cancelled.status).toBe("cancelled");
    // 환불 전: 준비 상태로 되돌릴 수 있다
    expect(await previewCancelWithdraw(orderNo)).toMatchObject({ blockers: [], toStatus: "preparing", exact: true });
    await applyOrderAction(owner, orderNo, { action: "receipt", depositorName: "", receiptPrice: cancelled.receiptPrice, paidAt: cancelled.paidAt, refundPrice: cancelled.receiptPrice, carrier: "", trackingNo: "", shippedAt: null });
    expect((await previewCancelWithdraw(orderNo))?.blockers.join(" ")).toContain("환불한 주문은 철회할 수 없습니다");
    expect(await previewCancelWithdraw("NO-SUCH-ORDER")).toBeNull();
  });

  it("결제된 주문의 전체 취소를 철회하면 준비 상태와 재고 예약이 돌아오고 구매 전환을 다시 보내지 않는다", async () => {
    const { orderNo, order, items, variants } = await threeItemOrder();
    await applyOrderAction(owner, orderNo, { action: "items", itemIds: items.map((i) => i.id), to: "cancelled" });
    expect(await availOf(variants[1].id)).toBe(5);
    purchase.mockClear();
    await withdrawOrderCancel(owner, orderNo);
    expect((await orderOf(orderNo)).status).toBe("preparing");
    expect((await itemsOf(order.id)).map((i) => i.status)).toEqual(["preparing", "preparing", "preparing"]);
    expect(await availOf(variants[1].id)).toBe(3);
    expect((await orderOf(orderNo)).misu).toBe(0);
    expect(purchase).not.toHaveBeenCalled();
  });

  it("카드 주문을 입금 전으로 되돌리면 결제 기한을 넉넉히 준다", async () => {
    const p = await makeProduct(`장갑 ${++seq}`, 20000, [["FREE", 4]]);
    const { orderNo } = await placeOrder([[p.variants[0].id, 1]]);
    // 카드 주문으로 바꿔 둔다 (카드 결제수단은 외부 결제 설정이 있어야 주문서에서 고를 수 있다)
    await db.update(orders).set({ paymentMethod: "card_simple", cardAttempts: {}, bankAccount: null }).where(eq(orders.orderNo, orderNo));
    await db.transaction(async (tx) => {
      const { cancelUnpaid, lockOrder } = await import("./order-flow");
      await cancelUnpaid(tx, await lockOrder(tx, { orderNo }), { type: "system" }, "카드 결제 기한 경과 자동취소 (장바구니로 되돌림)");
    });
    const plan = await previewCancelWithdraw(orderNo);
    // 결제 전 카드 주문은 재고를 잡지 않는다
    expect(plan?.stock).toEqual([]);
    expect(plan?.warnings.join(" ")).toContain("카드 결제 기한");
    const hours = (new Date(plan!.expiresAt!).getTime() - Date.now()) / 3600_000;
    expect(hours).toBeGreaterThan(WITHDRAW_CARD_HOLD_HOURS - 0.1);
    expect(hours).toBeLessThanOrEqual(WITHDRAW_CARD_HOLD_HOURS);
  });
});

describe("구매 전환 시점", () => {
  it("④ 무통장 주문 접수 때는 0회, 입금 확인 때 1회", async () => {
    const p = await makeProduct(`셔츠 ${++seq}`, 60000, [["M", 3]]);
    const { orderNo } = await placeOrder([[p.variants[0].id, 1]]);
    const order = await orderOf(orderNo);
    expect(purchase).not.toHaveBeenCalled();
    // 접수 때는 입금 안내 메일만
    expect(mail.mock.calls).toEqual([["bank_pending", order.id]]);

    await bulkOrderAction(owner, { to: "paid", orderNos: [orderNo], thenPrepare: true });
    expect(purchase).toHaveBeenCalledTimes(1);
    expect(purchase).toHaveBeenCalledWith(order.id);

    // 그 뒤의 단계 이동으로는 다시 보내지 않는다
    await bulkOrderAction(owner, { to: "shipped", orderNos: [orderNo], thenPrepare: false, shipments: { [orderNo]: { carrier: "CJ대한통운", trackingNo: "PPPP5050" } } });
    await bulkOrderAction(owner, { to: "delivered", orderNos: [orderNo], thenPrepare: false });
    expect(purchase).toHaveBeenCalledTimes(1);
  });

  it("입금 전에 취소된 주문은 구매로 세지 않는다", async () => {
    const p = await makeProduct(`니트 ${++seq}`, 60000, [["M", 3]]);
    const { orderNo } = await placeOrder([[p.variants[0].id, 1]]);
    await bulkOrderAction(owner, { to: "cancelled", orderNos: [orderNo], thenPrepare: false });
    expect(purchase).not.toHaveBeenCalled();
  });
});

describe("옵션 변경", () => {
  it("⑤ 가격이 다른 옵션으로 바꾸면 미수금과 입금 안내 금액이 같이 바뀐다", async () => {
    const p = await makeProduct(`자켓 ${++seq}`, 80000, [
      ["M", 5, 0],
      ["XL", 5, 2000],
      ["XXL", 0, 2000],
    ]);
    const [m, xl, xxl] = p.variants;
    const { orderNo } = await placeOrder([[m.id, 2]]);
    const before = await orderOf(orderNo);
    const [item] = await itemsOf(before.id);
    expect(bankTransferOf(before)?.amount).toBe(160000);
    expect(await availOf(m.id)).toBe(3);

    const r = await changeOrderItemOption(owner, orderNo, { itemId: item.id, fromVariantId: m.id, toVariantId: xl.id });
    expect(r.priceDiff).toBe(4000);
    const after = await orderOf(orderNo);
    expect(after.misu).toBe(164000);
    expect(bankTransferOf(after)?.amount).toBe(164000);
    expect((await toOrderDetail(after)).bankTransfer?.amount).toBe(164000);
    const [changed] = await itemsOf(before.id);
    expect(changed).toMatchObject({ variantId: xl.id, optionName: "XL", unitPrice: 82000, lineTotal: 164000 });
    // 재고 예약이 새 옵션으로 옮겨진다
    expect(await availOf(m.id)).toBe(5);
    expect(await availOf(xl.id)).toBe(3);
    // 목록의 '옵션 변경' 표시와 작업 기록
    expect((await listAdminOrders({ q: orderNo, field: "orderNo" })).rows[0].optionChanged).toBe(true);
    expect(after.adminMemo).toContain("옵션 변경: ");

    // 입금 처리하면 바뀐 금액이 받은 금액이 된다
    await bulkOrderAction(owner, { to: "paid", orderNos: [orderNo], thenPrepare: false });
    expect(await orderOf(orderNo)).toMatchObject({ status: "paid", receiptPrice: 164000, misu: 0 });

    // 품절 옵션·이미 바뀐 옵션은 막는다
    await expect(changeOrderItemOption(owner, orderNo, { itemId: item.id, fromVariantId: xl.id, toVariantId: xxl.id })).rejects.toMatchObject({ code: "OPTION_NOT_CHANGEABLE" });
    await expect(changeOrderItemOption(owner, orderNo, { itemId: item.id, fromVariantId: m.id, toVariantId: xl.id })).rejects.toMatchObject({ code: "OPTION_CHANGED" });
  });

  it("고객은 같은 가격의 옵션으로만, 주문·입금 상태에서만 바꿀 수 있다", async () => {
    const { optionChoices, changeItemOption } = await import("./order-option");
    const { lockOrder } = await import("./order-flow");
    const p = await makeProduct(`스웨터 ${++seq}`, 50000, [
      ["S", 5, 0],
      ["M", 5, 0],
      ["L", 5, 3000],
    ]);
    const [s, m, l] = p.variants;
    // 옵션 목록에서 지운 옵션은 고를 수 없다
    const [gone] = await db.insert(productVariants).values({ productId: p.product.id, optionName: "XS", stock: 5, deletedAt: new Date(), sort: 9 }).returning();
    const { orderNo } = await placeOrder([[s.id, 1]]);
    const order = await orderOf(orderNo);
    const [item] = await itemsOf(order.id);
    expect((await toOrderDetail(order)).items[0].optionChangeable).toBe(true);

    const info = await optionChoices(db, order, item.id, false);
    expect(info.blocked).toBeNull();
    expect(info.choices.find((c) => c.variantId === m.id)?.disabled).toBeNull();
    expect(info.choices.find((c) => c.variantId === l.id)?.disabled).toContain("고객센터");
    expect(info.choices.some((c) => c.variantId === gone.id)).toBe(false);

    const change = (to: number, from = s.id) => db.transaction(async (tx) => changeItemOption(tx, await lockOrder(tx, { orderNo }), { itemId: item.id, fromVariantId: from, toVariantId: to }, { type: "customer" }, "고객"));
    await expect(change(l.id)).rejects.toMatchObject({ code: "OPTION_NOT_CHANGEABLE" });
    await change(m.id);
    expect((await itemsOf(order.id))[0]).toMatchObject({ variantId: m.id, unitPrice: 50000 });
    expect((await orderOf(orderNo)).misu).toBe(order.misu);

    // 준비부터는 고객이 바꿀 수 없다
    await bulkOrderAction(owner, { to: "paid", orderNos: [orderNo], thenPrepare: true });
    const prepared = await orderOf(orderNo);
    expect((await optionChoices(db, prepared, item.id, false)).blocked).toContain("상품 준비 중");
    expect((await toOrderDetail(prepared)).items[0].optionChangeable).toBe(false);
    await expect(change(s.id, m.id)).rejects.toMatchObject({ code: "OPTION_NOT_CHANGEABLE" });
    // 관리자는 배송 전이면 바꿀 수 있다
    expect((await optionChoices(db, prepared, item.id, true)).blocked).toBeNull();
  });
});

describe("환불액 권한", () => {
  it("⑥ 직원 계정이 환불액을 바꾸면 403, 그대로 두고 저장하는 것은 된다. 대표는 바꿀 수 있다", async () => {
    const { orderNo } = await threeItemOrder();
    const o = await orderOf(orderNo);
    const receipt = { action: "receipt" as const, depositorName: "홍길동", receiptPrice: o.receiptPrice, paidAt: o.paidAt, carrier: "", trackingNo: "", shippedAt: null };

    await expect(applyOrderAction(staff, orderNo, { ...receipt, refundPrice: 1000 })).rejects.toMatchObject({ status: 403, code: "OWNER_ONLY" });
    expect((await orderOf(orderNo)).refundPrice).toBe(0);

    await applyOrderAction(staff, orderNo, { ...receipt, refundPrice: 0 });
    expect((await orderOf(orderNo)).depositorName).toBe("홍길동");

    await applyOrderAction(owner, orderNo, { ...receipt, refundPrice: 1000 });
    expect(await orderOf(orderNo)).toMatchObject({ refundPrice: 1000, misu: 1000 });
  });
});

describe("단계별 건수", () => {
  it("부분 출고 주문은 배송준비중과 배송중 양쪽에 센다", async () => {
    const before = await orderTabCounts();
    const { orderNo, items } = await threeItemOrder();
    await bulkOrderAction(owner, { to: "shipped", orderNos: [orderNo], thenPrepare: false, shipments: { [orderNo]: { carrier: "CJ대한통운", trackingNo: "QQQQ6060", itemIds: [items[0].id] } } });
    const after = await orderTabCounts();
    expect(after.ready - before.ready).toBe(1);
    expect(after.shipping - before.shipping).toBe(1);
    // 상품 상태 합계와 주문 수가 어긋나지 않는지 (같은 주문이 두 번 세어지지 않는다)
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(orders).where(eq(orders.orderNo, orderNo));
    expect(n).toBe(1);
  });
});
