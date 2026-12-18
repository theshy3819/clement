// 관리자 교환 처리 확인: 차액·미수금, 다른 상품 교환(수량 일부), 중복 접수, 교환 전 줄 숨김, 부분 출고 주문, 취소·취소 철회.
// 실제 SQL 을 메모리 PGlite 에서 돌린다 (금액·재고는 DB 값으로 따지는 규칙).
import { eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/server/meta-purchase", () => ({ queuePurchaseEvent: vi.fn(), purchased: () => true }));
// 설정·혜택은 한 번만 읽는다 (연결이 하나뿐인 테스트 DB 에서 트랜잭션 안 조회가 멈추지 않게. src/test/memo.ts)
vi.mock("@/lib/server/settings", async (orig) => (await import("@/test/memo")).memoSettings(await orig()));
vi.mock("@/lib/server/benefits", async (orig) => (await import("@/test/memo")).memoBenefits(await orig()));
vi.mock("@/lib/server/mail/order-mails", async (orig) => ({ ...(await orig<typeof import("../mail/order-mails")>()), queueOrderMail: vi.fn() }));

import { db, schema } from "@/lib/db";
import { migrateTestDb } from "@/test/db";
import { getBenefitRules } from "../benefits";
import { buildOrderMail } from "../mail/order-mails";
import { createOrder, toOrderDetail, type OrderInput } from "../orders";
import { getSettings } from "../settings";
import { availableStock } from "../stock";
import type { Admin } from "./auth";
import { exchangeShortages, exchangeSubmitSchema, getExchangeContext, submitExchange, type ExchangeSubmit } from "./exchange";
import { applyOrderAction, bulkOrderAction, getAdminOrder, listAdminOrders, listOrderItems, previewCancelWithdraw, withdrawOrderCancel } from "./orders";

const { orders, orderItems, categories, products, productVariants, carts, cartItems, adminUsers, shopSettings, orderExchanges, orderExchangeItems, adminLogs, orderStatusHistory } = schema;

const ACCOUNT = "테스트은행 123-456-7890 상점";
let owner: Admin;
let seq = 0;

beforeAll(async () => {
  await migrateTestDb();
  await db.insert(shopSettings).values({
    id: 1,
    data: {
      shopName: "테스트 상점",
      pay: { cardSimple: false, cardManual: false, bank: true, bankAccounts: [ACCOUNT], bankDeadlineHours: 24, cardHoldMinutes: 30, demoMode: false },
      shipping: { baseFee: 3000, freeThreshold: 50000, returnFee: 3000, defaultCarrier: "CJ대한통운", autoCompleteDays: 7 },
    },
  });
  await db.insert(categories).values({ id: "test", name: "테스트 분류" });
  const [o] = await db.insert(adminUsers).values({ email: "owner@example.test", name: "대표", passwordHash: "x", role: "owner" }).returning();
  // 설정·혜택을 트랜잭션 밖에서 미리 읽어 둔다
  await getSettings();
  await getBenefitRules();
  owner = { id: o.id, email: o.email, name: o.name, role: "owner", permissions: {} };
});

/** 상품 하나 + 옵션들. 옵션: [이름, 재고, 추가금] */
async function makeProduct(name: string, price: number, options: [string, number, number?][]) {
  const [p] = await db.insert(products).values({ name: `${name} ${++seq}`, price, status: "active", categoryId: "test" }).returning();
  const vs = await db
    .insert(productVariants)
    .values(options.map(([optionName, stock, priceDelta], sort) => ({ productId: p.id, optionName, stock, priceDelta: priceDelta ?? 0, sort })))
    .returning();
  return { product: p, variants: vs };
}

const input: OrderInput = {
  orderer: { name: "홍길동", phone: "010-1234-5678", email: "buyer@example.test" },
  shipping: { name: "홍길동", phone: "010-1234-5678", zipcode: "04524", address1: "서울 중구 세종대로 110", address2: "1층" },
  paymentMethod: "bank",
  bankAccount: ACCOUNT,
};

/** 장바구니에 담아 무통장 주문을 만든다. lines: [옵션 id, 수량] */
async function placeOrder(lines: [number, number][]) {
  const [cart] = await db.insert(carts).values({}).returning();
  await db.insert(cartItems).values(lines.map(([variantId, quantity]) => ({ cartId: cart.id, variantId, quantity })));
  return (await createOrder(cart.id, input, null)).orderNo;
}

const orderOf = async (orderNo: string) => (await db.select().from(orders).where(eq(orders.orderNo, orderNo)))[0];
const itemsOf = async (orderId: number) => db.select().from(orderItems).where(eq(orderItems.orderId, orderId)).orderBy(orderItems.id);
const stockOf = async (variantId: number) => (await db.select({ stock: productVariants.stock }).from(productVariants).where(eq(productVariants.id, variantId)))[0].stock;
const availOf = async (variantId: number) => (await availableStock(db, [variantId])).get(variantId);
const exchangesOf = async (orderId: number) => db.select().from(orderExchanges).where(eq(orderExchanges.orderId, orderId)).orderBy(orderExchanges.id);

const pay = (orderNo: string) => bulkOrderAction(owner, { to: "paid", orderNos: [orderNo], thenPrepare: true });
const ship = (orderNo: string, trackingNo: string, itemIds?: number[]) =>
  bulkOrderAction(owner, { to: "shipped", orderNos: [orderNo], thenPrepare: false, shipments: { [orderNo]: { carrier: "CJ대한통운", trackingNo, ...(itemIds ? { itemIds } : {}) } } });
/** 화면이 보내는 값 그대로 검증을 거쳐 접수한다 */
const submit = (orderNo: string, body: Partial<ExchangeSubmit> & Pick<ExchangeSubmit, "olds" | "news">) =>
  submitExchange(owner, orderNo, exchangeSubmitSchema.parse({ requestKey: randomUUID(), ...body }));

describe("교환 접수", () => {
  it("① 동일상품 옵션 교환: 옵션 추가금 차이 + 교환 배송비만큼만 미수금이 늘고, 주문은 준비로 돌아간다", async () => {
    const p = await makeProduct("니트", 20000, [
      ["M", 5, 0],
      ["L", 5, 2000],
    ]);
    const [m, l] = p.variants;
    const orderNo = await placeOrder([[m.id, 1]]);
    await pay(orderNo);
    expect(await ship(orderNo, "OLD-11112222")).toEqual({ done: 1, failed: [] });
    const before = await orderOf(orderNo);
    const [item] = await itemsOf(before.id);
    // 주문: 20,000 + 배송비 3,000, 다 받음. 주문할 때의 옵션 추가금이 남는다
    expect(before).toMatchObject({ status: "shipped", total: 23000, receiptPrice: 23000, misu: 0, trackingNo: "OLD-11112222" });
    expect(item).toMatchObject({ optionPrice: 0, stockUsed: true });
    expect(await stockOf(m.id)).toBe(4);

    const ctx = await getExchangeContext(orderNo);
    expect(ctx?.blocked).toBeNull();
    expect(ctx?.items[0]).toMatchObject({ exchangeable: true, base: 20000, surcharge: 0, estimated: false });

    const r = await submit(orderNo, {
      olds: [{ itemId: item.id, qty: 1 }],
      news: [{ fromItemId: item.id, productId: p.product.id, variantId: l.id, quantity: 1 }],
      fee: 3000,
      restock: true,
      memo: "사이즈 교환",
    });
    expect(r).toMatchObject({ diff: 5000, misu: 5000, duplicate: false });

    const after = await orderOf(orderNo);
    // 상품 차액 2,000 + 교환 배송비 3,000. 기본 배송비는 교환 전 금액 기준 그대로 (새로 붙거나 빠지지 않는다)
    expect(after).toMatchObject({ status: "preparing", misu: 5000, extraFee: 3000, exchangeAdjust: -2000, receiptPrice: 23000 });
    // 나간 상품이 더 없으므로 주문의 운송장 칸은 비운다 (교환 상품은 새 운송장으로)
    expect(after).toMatchObject({ carrier: null, trackingNo: null, shippedAt: null });

    const its = await itemsOf(after.id);
    expect(its).toHaveLength(2);
    // 교환 전 줄: 지우지 않고 '교환' + old. 나갔던 운송장은 그 줄에 남고, 재고는 돌아왔다
    expect(its[0]).toMatchObject({ id: item.id, status: "exchanged", exchangeRole: "old", exchangeId: r.exchangeId, trackingNo: "OLD-11112222", stockUsed: false });
    // 교환 상품 줄: 준비, 운송장 없음, 주문 당시 판매가 + 새 옵션 추가금
    expect(its[1]).toMatchObject({ variantId: l.id, status: "preparing", exchangeRole: "new", exchangeId: r.exchangeId, unitPrice: 22000, optionPrice: 2000, quantity: 1, trackingNo: null, stockUsed: false });
    expect(await stockOf(m.id)).toBe(5);
    expect(await availOf(m.id)).toBe(5);
    // 교환 상품은 예약으로 잡힌다 (창고재고는 출고 때 빠진다)
    expect(await stockOf(l.id)).toBe(5);
    expect(await availOf(l.id)).toBe(4);

    const [ex] = await exchangesOf(after.id);
    expect(ex).toMatchObject({ mode: "same", beforeAmount: 20000, afterAmount: 22000, fee: 3000, diff: 5000, restock: true, prevCarrier: "CJ대한통운", prevTrackingNo: "OLD-11112222", memo: "사이즈 교환", adminId: owner.id });
    const lines = await db.select().from(orderExchangeItems).where(eq(orderExchangeItems.exchangeId, ex.id)).orderBy(orderExchangeItems.id);
    expect(lines.map((x) => [x.role, x.orderItemId, x.unitPrice, x.quantity, x.trackingNo])).toEqual([
      ["old", its[0].id, 20000, 1, "OLD-11112222"],
      ["new", its[1].id, 22000, 1, null],
    ]);

    // 관리자 주문 상세: 금액과 교환 내역
    const admin = await getAdminOrder(orderNo);
    expect(admin?.amounts).toMatchObject({ itemsPrice: 22000, shippingNow: 3000, extraFee: 3000, misu: 5000 });
    expect(admin?.exchanges).toHaveLength(1);
    expect(admin?.exchanges[0].olds[0]).toMatchObject({ optionName: "M", quantity: 1 });
    expect(admin?.exchanges[0].news[0]).toMatchObject({ optionName: "L", sameProduct: true });

    // 교환 상품을 새 운송장으로 보내면 주문이 다시 배송이 된다
    expect(await ship(orderNo, "NEW-33334444")).toEqual({ done: 1, failed: [] });
    const sent = await orderOf(orderNo);
    expect(sent).toMatchObject({ status: "shipped", trackingNo: "NEW-33334444" });
    expect((await itemsOf(sent.id)).map((i) => [i.status, i.trackingNo])).toEqual([
      ["exchanged", "OLD-11112222"],
      ["shipped", "NEW-33334444"],
    ]);
    expect(await stockOf(l.id)).toBe(4);
    // 고객에게는 새 운송장만 보인다
    const detail = await toOrderDetail(sent);
    expect(detail.shipments.map((s) => s.trackingNo)).toEqual(["NEW-33334444"]);
  });

  it("② 다른 상품으로 수량 일부만 교환: 줄을 나누고 차액은 환불(음수 미수금), 재고는 복원하지 않으면 그대로", async () => {
    const a = await makeProduct("코트", 30000, [["FREE", 5]]);
    const b = await makeProduct("자켓", 25000, [["FREE", 5]]);
    const orderNo = await placeOrder([[a.variants[0].id, 2]]);
    await pay(orderNo);
    await ship(orderNo, "AAAA-0001");
    const before = await orderOf(orderNo);
    const [item] = await itemsOf(before.id);
    // 60,000 은 무료배송
    expect(before).toMatchObject({ total: 60000, misu: 0 });
    expect(await stockOf(a.variants[0].id)).toBe(3);

    const r = await submit(orderNo, {
      olds: [{ itemId: item.id, qty: 1 }],
      news: [{ fromItemId: null, productId: b.product.id, variantId: b.variants[0].id, quantity: 1 }],
      restock: false,
    });
    // 30,000 → 25,000. 상품 금액이 55,000 이 되어도 배송비 기준은 교환 전 금액이라 배송비가 새로 붙지 않는다
    expect(r).toMatchObject({ diff: -5000, misu: -5000 });

    const after = await orderOf(orderNo);
    expect(after).toMatchObject({ status: "preparing", misu: -5000, extraFee: 0, exchangeAdjust: 5000 });
    // 나간 상품(남은 1개)이 있으므로 주문의 운송장 칸은 그 운송장 그대로
    expect(after.trackingNo).toBe("AAAA-0001");

    const its = await itemsOf(after.id);
    expect(its.map((i) => [i.productId, i.quantity, i.lineTotal, i.status, i.exchangeRole])).toEqual([
      [a.product.id, 1, 30000, "shipped", null],
      [a.product.id, 1, 30000, "exchanged", "old"],
      [b.product.id, 1, 25000, "preparing", "new"],
    ]);
    // 나눈 교환 전 줄에도 나갔던 운송장·재고 차감 표시가 남는다. 복원하지 않았으므로 창고재고는 그대로
    expect(its[1]).toMatchObject({ trackingNo: "AAAA-0001", stockUsed: true });
    expect(await stockOf(a.variants[0].id)).toBe(3);
    expect(await availOf(b.variants[0].id)).toBe(4);
    const [ex] = await exchangesOf(after.id);
    expect(ex).toMatchObject({ mode: "other", beforeAmount: 30000, afterAmount: 25000, diff: -5000, restock: false });

    // 접수할 수 없는 값
    await expect(submit(orderNo, { olds: [{ itemId: its[1].id, qty: 1 }], news: [{ fromItemId: null, productId: b.product.id, variantId: b.variants[0].id, quantity: 1 }] })).rejects.toMatchObject({
      code: "NOT_EXCHANGEABLE",
    });
    await expect(submit(orderNo, { olds: [{ itemId: its[0].id, qty: 2 }], news: [{ fromItemId: null, productId: b.product.id, variantId: b.variants[0].id, quantity: 1 }] })).rejects.toMatchObject({
      status: 400,
    });
    // 상태 버튼으로는 '교환'으로 바꿀 수 없고, 교환 전 줄은 건드릴 수 없다
    await expect(applyOrderAction(owner, orderNo, { action: "items", itemIds: [its[0].id], to: "exchanged" })).rejects.toMatchObject({ status: 400 });
    await expect(applyOrderAction(owner, orderNo, { action: "items", itemIds: [its[1].id], to: "cancelled" })).rejects.toMatchObject({ status: 400 });
    expect((await orderOf(orderNo)).misu).toBe(-5000);
  });

  it("③ 같은 접수 키로 두 번 보내면 한 번만 접수되고, 처음 결과를 돌려준다", async () => {
    const p = await makeProduct("셔츠", 60000, [
      ["화이트", 5, 0],
      ["블랙", 5, 0],
    ]);
    const orderNo = await placeOrder([[p.variants[0].id, 1]]);
    await pay(orderNo);
    const order = await orderOf(orderNo);
    const [item] = await itemsOf(order.id);
    const body = exchangeSubmitSchema.parse({
      requestKey: randomUUID(),
      olds: [{ itemId: item.id, qty: 1 }],
      news: [{ fromItemId: item.id, productId: p.product.id, variantId: p.variants[1].id, quantity: 1 }],
      fee: 2500,
    });

    const first = await submitExchange(owner, orderNo, body);
    expect(first).toMatchObject({ diff: 2500, misu: 2500, duplicate: false });
    const again = await submitExchange(owner, orderNo, body);
    expect(again).toEqual({ ...first, duplicate: true });

    expect(await exchangesOf(order.id)).toHaveLength(1);
    expect(await itemsOf(order.id)).toHaveLength(2);
    expect(await orderOf(orderNo)).toMatchObject({ misu: 2500, extraFee: 2500 });
    // 아직 안 나간 상품의 교환: 예약만 옵션을 옮긴다 (창고재고는 그대로)
    expect([await stockOf(p.variants[0].id), await availOf(p.variants[0].id)]).toEqual([5, 5]);
    expect([await stockOf(p.variants[1].id), await availOf(p.variants[1].id)]).toEqual([5, 4]);

    // 다른 주문에 쓴 키는 받지 않는다
    const other = await placeOrder([[p.variants[0].id, 1]]);
    const [otherItem] = await itemsOf((await orderOf(other)).id);
    await expect(submitExchange(owner, other, { ...body, olds: [{ itemId: otherItem.id, qty: 1 }], news: [{ ...body.news[0], fromItemId: otherItem.id }] })).rejects.toMatchObject({
      status: 409,
      code: "ALREADY_SUBMITTED",
    });
    expect(await exchangesOf((await orderOf(other)).id)).toHaveLength(0);
  });

  it("④ 교환 전 상품은 고객 화면·목록·메일에서 빠지고, 고객 주문 상세에 교환 금액이 보인다", async () => {
    const p = await makeProduct("원피스", 40000, [
      ["S", 5, 0],
      ["M", 5, 0],
    ]);
    const keep = await makeProduct("양말", 5000, [["FREE", 5]]);
    const orderNo = await placeOrder([
      [p.variants[0].id, 1],
      [keep.variants[0].id, 1],
    ]);
    await pay(orderNo);
    await ship(orderNo, "CCCC-0001");
    await bulkOrderAction(owner, { to: "delivered", orderNos: [orderNo], thenPrepare: false });
    const order = await orderOf(orderNo);
    expect(order.status).toBe("delivered");
    const [item] = await itemsOf(order.id);

    await submit(orderNo, { olds: [{ itemId: item.id, qty: 1 }], news: [{ fromItemId: item.id, productId: p.product.id, variantId: p.variants[1].id, quantity: 1 }], fee: 6000, restock: true });
    const after = await orderOf(orderNo);
    const its = await itemsOf(after.id);
    const newItem = its.find((i) => i.exchangeRole === "new")!;
    expect(its.map((i) => i.exchangeRole)).toEqual(["old", null, "new"]);

    // 고객 주문 상세: 교환 전 줄 없음, 교환 상품은 보통 상품처럼, 교환 금액·더 낼 금액 표시
    const detail = await toOrderDetail(after);
    expect(detail.items.map((i) => i.id)).toEqual([its[1].id, newItem.id]);
    expect(detail.items.map((i) => i.optionName)).toEqual(["FREE", "M"]);
    expect(detail).toMatchObject({ status: "preparing", misu: 6000, exchange: { itemDiff: 0, fee: 6000 }, total: order.total });
    // 먼저 받은 상품의 운송장만 남고, 교환 상품은 준비 중으로 안내된다
    expect(detail.shipments.map((s) => [s.trackingNo, s.items.length])).toEqual([["CCCC-0001", 1]]);
    expect(detail.partialShipped).toBe(true);
    // 고객이 직접 옵션을 바꾸는 기능은 기본으로 꺼져 있다
    expect(detail.customerOptionChange).toBe(false);
    expect(detail.items.every((i) => !i.optionChangeable)).toBe(true);

    // 관리자 목록: 교환 전 줄은 내려보내지 않고, 교환 상품에 표시가 붙는다. 취소·교환 화면에도 잡힌다
    const list = await listAdminOrders({ q: orderNo, field: "orderNo" });
    expect(list.rows[0].items.map((x) => [x.id, x.role])).toEqual([
      [its[1].id, null],
      [newItem.id, "new"],
    ]);
    expect(list.rows[0].itemCount).toBe(2);
    expect((await listAdminOrders({ tab: "cancel", q: orderNo, field: "orderNo" })).rows).toHaveLength(1);
    // 주문상품 목록: 교환 전 줄은 '교환' 상태로 찾을 때만
    expect((await listOrderItems({ q: orderNo, field: "orderNo" })).rows.map((x) => x.id)).toEqual([its[1].id, newItem.id]);
    expect((await listOrderItems({ q: orderNo, field: "orderNo", itemStatus: "exchanged" })).rows.map((x) => x.id)).toEqual([item.id]);

    // 메일에도 교환 전 상품은 나오지 않는다
    await ship(orderNo, "CCCC-0002", [newItem.id]);
    const m = await buildOrderMail("shipped", after.id);
    expect(m?.text).toContain(`${item.productName} (M)`);
    expect(m?.text).not.toContain(`${item.productName} (S)`);
    expect(m?.text).toContain("CCCC-0002");
  });

  it("⑤ 부분 출고 주문: 먼저 나간 상품을 교환해도 남은 상품과 교환 상품이 함께 준비로 남아 새 운송장으로 나간다", async () => {
    const a = await makeProduct("티셔츠", 20000, [["블랙", 5]]);
    const b = await makeProduct("바지", 30000, [["M", 5]]);
    const c = await makeProduct("모자", 5000, [["FREE", 5]]);
    const orderNo = await placeOrder([
      [a.variants[0].id, 1],
      [b.variants[0].id, 2],
      [c.variants[0].id, 1],
    ]);
    await pay(orderNo);
    const order = await orderOf(orderNo);
    const items = await itemsOf(order.id);
    // 티셔츠·모자만 따로따로 먼저 출고
    await ship(orderNo, "T1-00000001", [items[0].id]);
    await ship(orderNo, "T2-00000002", [items[2].id]);
    expect(await orderOf(orderNo)).toMatchObject({ status: "preparing", trackingNo: "T2-00000002" });

    // (가) 가장 최근에 나간 모자를 같은 옵션으로 교환 (불량 → 새 상품, 재고 복원 안 함)
    const r1 = await submit(orderNo, { olds: [{ itemId: items[2].id, qty: 1 }], news: [{ fromItemId: items[2].id, productId: c.product.id, variantId: c.variants[0].id, quantity: 1 }], restock: false });
    expect(r1).toMatchObject({ diff: 0, misu: 0 });
    let now = await orderOf(orderNo);
    // 주문은 준비 그대로. 주문의 운송장 칸은 남은 상품 중 가장 최근에 나간 것(티셔츠)으로 돌아간다
    expect(now).toMatchObject({ status: "preparing", carrier: "CJ대한통운", trackingNo: "T1-00000001", misu: 0 });
    let its = await itemsOf(order.id);
    expect(its.map((i) => [i.status, i.exchangeRole, i.trackingNo])).toEqual([
      ["shipped", null, "T1-00000001"],
      ["preparing", null, null],
      ["exchanged", "old", "T2-00000002"],
      ["preparing", "new", null],
    ]);
    // 불량이라 복원하지 않은 1개는 창고재고에서 빠진 채, 새로 보낼 1개는 예약
    expect([await stockOf(c.variants[0].id), await availOf(c.variants[0].id)]).toEqual([4, 3]);
    expect((await exchangesOf(order.id))[0]).toMatchObject({ prevTrackingNo: "T2-00000002", restock: false });
    let detail = await toOrderDetail(now);
    expect(detail.shipments.map((s) => s.trackingNo)).toEqual(["T1-00000001"]);
    expect(detail.partialShipped).toBe(true);

    // (나) 아직 안 나간 바지 2개 중 1개를 다른 상품으로 교환 → 남은 1개는 준비 그대로, 예약이 줄어든다
    const d = await makeProduct("치마", 30000, [["S", 5]]);
    const r2 = await submit(orderNo, { olds: [{ itemId: items[1].id, qty: 1 }], news: [{ fromItemId: null, productId: d.product.id, variantId: d.variants[0].id, quantity: 1 }] });
    expect(r2).toMatchObject({ diff: 0, misu: 0 });
    now = await orderOf(orderNo);
    expect(now).toMatchObject({ status: "preparing", trackingNo: "T1-00000001" });
    expect([await stockOf(b.variants[0].id), await availOf(b.variants[0].id)]).toEqual([5, 4]);
    expect(await availOf(d.variants[0].id)).toBe(4);

    // 남은 것(바지 1 · 새 모자 · 치마)만 골라 출고할 수 있고, 전부 나가면 주문이 배송이 된다
    its = await itemsOf(order.id);
    const waiting = its.filter((i) => i.status === "preparing");
    expect(waiting).toHaveLength(3);
    const list = await listAdminOrders({ tab: "ready", q: orderNo, field: "orderNo" });
    expect(list.rows[0].items.map((x) => x.status)).toEqual(["shipped", "preparing", "preparing", "preparing"]);
    await ship(orderNo, "T3-00000003", [waiting[1].id]);
    expect((await orderOf(orderNo)).status).toBe("preparing");
    await ship(orderNo, "T4-00000004", [waiting[0].id, waiting[2].id]);
    now = await orderOf(orderNo);
    expect(now).toMatchObject({ status: "shipped", trackingNo: "T4-00000004", misu: 0 });
    detail = await toOrderDetail(now);
    expect(detail.shipments.map((s) => s.trackingNo)).toEqual(["T1-00000001", "T3-00000003", "T4-00000004"]);
    expect(detail.partialShipped).toBe(false);
  });

  it("⑥ 교환한 주문을 전체 취소했다가 취소 철회하면 교환 상품이 취소 직전 상태로 돌아오고 미수금도 같다", async () => {
    const p = await makeProduct("가방", 70000, [
      ["브라운", 5, 0],
      ["블랙", 5, 5000],
    ]);
    const orderNo = await placeOrder([[p.variants[0].id, 1]]);
    await pay(orderNo);
    const order = await orderOf(orderNo);
    const [item] = await itemsOf(order.id);
    await submit(orderNo, { olds: [{ itemId: item.id, qty: 1 }], news: [{ fromItemId: item.id, productId: p.product.id, variantId: p.variants[1].id, quantity: 1 }] });
    const exchanged = await orderOf(orderNo);
    expect(exchanged).toMatchObject({ status: "preparing", misu: 5000 });
    const newItem = (await itemsOf(order.id)).find((i) => i.exchangeRole === "new")!;

    // 교환 상품까지 취소되면 주문 취소 (교환 전 줄은 그대로 '교환')
    await applyOrderAction(owner, orderNo, { action: "items", itemIds: [newItem.id], to: "cancelled" });
    const cancelled = await orderOf(orderNo);
    expect(cancelled.status).toBe("cancelled");
    expect(cancelled.cancelSnapshot).toMatchObject({ status: "preparing", items: [{ id: newItem.id, status: "preparing" }] });
    expect(await availOf(p.variants[1].id)).toBe(5);
    // 취소된 주문은 교환할 수 없다
    expect((await getExchangeContext(orderNo))?.blocked).toContain("취소된 주문");
    await expect(submit(orderNo, { olds: [{ itemId: newItem.id, qty: 1 }], news: [{ fromItemId: null, productId: p.product.id, variantId: p.variants[0].id, quantity: 1 }] })).rejects.toMatchObject({
      status: 409,
      code: "ORDER_CLOSED",
    });

    const plan = await previewCancelWithdraw(orderNo);
    expect(plan?.blockers).toEqual([]);
    expect(plan?.items.map((i) => [i.id, i.to])).toEqual([[newItem.id, "preparing"]]);
    await withdrawOrderCancel(owner, orderNo);
    const back = await orderOf(orderNo);
    expect(back).toMatchObject({ status: "preparing", misu: 5000, extraFee: 0, exchangeAdjust: -5000 });
    expect((await itemsOf(order.id)).map((i) => [i.status, i.exchangeRole])).toEqual([
      ["exchanged", "old"],
      ["preparing", "new"],
    ]);
    expect(await availOf(p.variants[1].id)).toBe(4);

    // 취소할 때의 기록이 없는(이력으로 추정해야 하는) 교환 주문은 철회를 막는다
    await applyOrderAction(owner, orderNo, { action: "items", itemIds: [newItem.id], to: "cancelled" });
    await db.update(orders).set({ cancelSnapshot: null }).where(eq(orders.orderNo, orderNo));
    const blocked = await previewCancelWithdraw(orderNo);
    expect(blocked?.blockers.join(" ")).toContain("교환 처리한 주문");
    await expect(withdrawOrderCancel(owner, orderNo)).rejects.toMatchObject({ status: 409, code: "NOT_WITHDRAWABLE" });
  });
});

describe("교환 상품 재고 확인", () => {
  const overrideLogs = async (orderNo: string) =>
    (await db.select().from(adminLogs).where(eq(adminLogs.target, `order:${orderNo}`))).filter((l) => l.action === "order.exchange.stock_override");

  it("⑦ 가용재고보다 많은 수량은 접수하지 않는다: 409 에 상품 이름과 남은 재고가 담기고 아무것도 바뀌지 않는다", async () => {
    const p = await makeProduct("셔츠", 20000, [
      ["M", 5],
      ["L", 5],
    ]);
    const [m, l] = p.variants;
    const orderNo = await placeOrder([[m.id, 1]]);
    await pay(orderNo);
    const order = await orderOf(orderNo);
    const [item] = await itemsOf(order.id);
    const body = { olds: [{ itemId: item.id, qty: 1 }], news: [{ fromItemId: null, productId: p.product.id, variantId: l.id, quantity: 99 }] };

    const err = await submit(orderNo, body).catch((e) => e);
    expect(err).toMatchObject({ status: 409, code: "STOCK_SHORT", details: { shortages: [{ variantId: l.id, productName: p.product.name, optionName: "L", requested: 99, available: 5 }] } });
    expect(err.message).toContain(`${p.product.name} [L] 99개 (남은 재고 5개)`);
    // 전부 되돌아간다: 주문·상품 줄·재고·접수 기록
    expect(await orderOf(orderNo)).toMatchObject({ status: "preparing", misu: 0, exchangeAdjust: 0 });
    expect((await itemsOf(order.id)).map((i) => [i.status, i.exchangeRole])).toEqual([["preparing", null]]);
    expect(await availOf(l.id)).toBe(5);
    expect(await availOf(m.id)).toBe(4);
    expect(await exchangesOf(order.id)).toHaveLength(0);
    expect(await overrideLogs(orderNo)).toHaveLength(0);

    // 딱 맞는 수량은 접수된다
    await expect(submit(orderNo, { ...body, news: [{ ...body.news[0], quantity: 5 }] })).resolves.toMatchObject({ duplicate: false });
    expect(await availOf(l.id)).toBe(0);
  });

  it("⑧ '재고 부족이어도 접수'를 켜면 접수되고, 작업 기록과 주문 처리 이력에 남는다", async () => {
    const p = await makeProduct("바지", 20000, [
      ["M", 5],
      ["L", 2],
    ]);
    const [m, l] = p.variants;
    const orderNo = await placeOrder([[m.id, 1]]);
    await pay(orderNo);
    const order = await orderOf(orderNo);
    const [item] = await itemsOf(order.id);
    const body = { olds: [{ itemId: item.id, qty: 1 }], news: [{ fromItemId: null, productId: p.product.id, variantId: l.id, quantity: 3 }] };
    await expect(submit(orderNo, body)).rejects.toMatchObject({ code: "STOCK_SHORT" });

    const r = await submit(orderNo, { ...body, allowShortage: true });
    expect(r.duplicate).toBe(false);
    expect(await availOf(l.id)).toBe(-1);
    const logs = await overrideLogs(orderNo);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ adminId: owner.id, detail: { exchangeId: r.exchangeId, shortages: [{ variantId: l.id, requested: 3, available: 2 }] } });
    const history = await db.select().from(orderStatusHistory).where(eq(orderStatusHistory.orderId, order.id));
    expect(history.some((h) => h.note?.includes("재고 부족 확인 후 접수") && h.note.includes("[L] 3개 (남은 재고 2개)"))).toBe(true);

    // 재고가 충분한 접수는 플래그를 켜도 따로 기록하지 않는다
    const q = await makeProduct("양말", 5000, [["F", 10]]);
    const other = await placeOrder([[q.variants[0].id, 1]]);
    await pay(other);
    const [otherItem] = await itemsOf((await orderOf(other)).id);
    await submit(other, { olds: [{ itemId: otherItem.id, qty: 1 }], news: [{ fromItemId: otherItem.id, productId: q.product.id, variantId: q.variants[0].id, quantity: 1 }], allowShortage: true });
    expect(await overrideLogs(other)).toHaveLength(0);
  });

  it("⑨ 교환 전 상품이 잡고 있던 재고는 가용재고로 친다: 마지막 1개를 같은 옵션으로, 돌아온 재고를 더해 다른 주문 몫 없이 교환", async () => {
    // 출고 전: 예약 1개가 풀리므로 재고 1개짜리 옵션을 같은 옵션 1개로 바꿀 수 있다
    const p = await makeProduct("모자", 10000, [["F", 1]]);
    const [f] = p.variants;
    const orderNo = await placeOrder([[f.id, 1]]);
    await pay(orderNo);
    const [item] = await itemsOf((await orderOf(orderNo)).id);
    expect(await availOf(f.id)).toBe(0);
    await expect(submit(orderNo, { olds: [{ itemId: item.id, qty: 1 }], news: [{ fromItemId: item.id, productId: p.product.id, variantId: f.id, quantity: 1 }] })).resolves.toMatchObject({ duplicate: false });
    expect(await availOf(f.id)).toBe(0);

    // 출고 뒤: 돌아온 상품을 재고에 더하면 그 1개로 교환할 수 있고, 더하지 않으면 막힌다
    const q = await makeProduct("장갑", 10000, [["F", 1]]);
    const [g] = q.variants;
    const sentNo = await placeOrder([[g.id, 1]]);
    await pay(sentNo);
    await ship(sentNo, "OLD-55556666");
    const [sent] = await itemsOf((await orderOf(sentNo)).id);
    expect(await stockOf(g.id)).toBe(0);
    const body = { olds: [{ itemId: sent.id, qty: 1 }], news: [{ fromItemId: sent.id, productId: q.product.id, variantId: g.id, quantity: 1 }] };
    await expect(submit(sentNo, { ...body, restock: false })).rejects.toMatchObject({ code: "STOCK_SHORT", details: { shortages: [{ requested: 1, available: 0 }] } });
    await expect(submit(sentNo, { ...body, restock: true })).resolves.toMatchObject({ duplicate: false });
    expect(await availOf(g.id)).toBe(0);
  });

  it("재고를 따지지 않는 옵션은 수량과 상관없이 접수된다", async () => {
    const p = await makeProduct("주문 제작", 10000, [
      ["A", 1],
      ["B", 0],
    ]);
    const [a, b] = p.variants;
    await db.update(productVariants).set({ trackStock: false }).where(eq(productVariants.id, b.id));
    const orderNo = await placeOrder([[a.id, 1]]);
    await pay(orderNo);
    const [item] = await itemsOf((await orderOf(orderNo)).id);
    await expect(submit(orderNo, { olds: [{ itemId: item.id, qty: 1 }], news: [{ fromItemId: null, productId: p.product.id, variantId: b.id, quantity: 50 }] })).resolves.toMatchObject({ duplicate: false });
  });

  it("exchangeShortages: 같은 옵션은 수량을 더해 따지고, 음수 가용재고는 0 으로 알린다", () => {
    const line = (variantId: number, quantity: number, trackStock = true) => ({ variantId, productName: "상품", optionName: "M", trackStock, quantity });
    expect(exchangeShortages([line(1, 2), line(1, 2)], new Map([[1, 3]]))).toEqual([{ variantId: 1, productName: "상품", optionName: "M", requested: 4, available: 3 }]);
    expect(exchangeShortages([line(1, 3)], new Map([[1, 3]]))).toEqual([]);
    expect(exchangeShortages([line(2, 1)], new Map([[2, -4]]))).toMatchObject([{ requested: 1, available: 0 }]);
    expect(exchangeShortages([line(3, 100, false)], new Map([[3, 0]]))).toEqual([]);
  });
});
