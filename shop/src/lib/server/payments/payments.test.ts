// 결제 구조 (실제 라우트 핸들러와 service 를 메모리 DB 위에서 부른다):
// 데모 결제 흐름(결제 → 입금 → 부분 환불) · 금액이 다르면 승인하지 않음 · 같은 웹훅은 한 번만 · 부분 환불 합계와 한도 · 비밀 키 보관.
import { createHash, createHmac } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (k: string) => (jar.has(k) ? { value: jar.get(k)! } : undefined), has: (k: string) => jar.has(k), set: (k: string, v: string) => void jar.set(k, v), delete: (k: string) => void jar.delete(k) }),
  headers: async () => new Headers(),
}));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), connection: async () => {}, after: (fn: () => unknown) => void fn }));
vi.mock("@/lib/server/meta-purchase", () => ({ queuePurchaseEvent: vi.fn(), purchased: () => true }));
vi.mock("@/lib/server/mail/order-mails", async (orig) => ({ ...(await orig<typeof import("../mail/order-mails")>()), queueOrderMail: vi.fn() }));

import { GET as getRefunds, POST as postRefund } from "@/app/api/admin/orders/[orderNo]/refund/route";
import { PATCH as patchOrder } from "@/app/api/admin/orders/[orderNo]/route";
import { GET as getSecrets, PUT as putSecret } from "@/app/api/admin/payments/secrets/route";
import { POST as postPay } from "@/app/api/orders/[orderNo]/pay/route";
import { POST as postOrder } from "@/app/api/orders/route";
import { GET as tossFail } from "@/app/api/payments/toss/fail/route";
import { GET as tossSuccess } from "@/app/api/payments/toss/success/route";
import { POST as tossWebhook } from "@/app/api/payments/toss/webhook/route";
import { COOKIES } from "@/lib/app-keys";
import { db, schema } from "@/lib/db";
import { PAY_SERIES, paySeriesOf } from "@/lib/sales-series";
import { migrateTestDb } from "@/test/db";
import { DEFAULT_SETTINGS, type ShopSettings } from "../settings";
import { availableStock } from "../stock";
import { availableMethods } from "./config";
import { setProviderForTest } from "./index";
import { approvalMismatch, fail, refundableAmount, type PaymentProvider, type PgPayment } from "./provider";
import { noteOfFailCode, pathAfterConfirm } from "./return-url";
import { decryptSecret, encryptSecret, getSecret } from "./secrets";
import { confirmPayment, handleWebhook, hasOpenAttempt, listOrderPayments, refundPayment, startPayment } from "./service";
import { toPgPayment, tossProvider, verifyTossSignature } from "./toss";

const { orders, categories, products, productVariants, carts, cartItems, adminUsers, adminSessions, shopSettings, payments, paymentAttempts, paymentCancels, paymentEvents, shopSecrets, orderStatusHistory } = schema;

const HOST = "shop.test";
const ORIGIN = `https://${HOST}`;
let seq = 0;
let ownerId = 0;
let staffId = 0;

const req = (path: string, body?: unknown, method = body === undefined ? "GET" : "POST") =>
  new NextRequest(`${ORIGIN}${path}`, {
    method,
    headers: { host: HOST, origin: ORIGIN, "content-type": "application/json", "x-forwarded-for": `203.0.113.${(++seq % 250) + 1}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const json = async (res: Response) => ({ status: res.status, body: (await res.json()) as Record<string, never> });
const ctx = (orderNo: string) => ({ params: Promise.resolve({ orderNo }) });

async function setPay(pay: Partial<ShopSettings["pay"]>) {
  const data = { ...DEFAULT_SETTINGS, shopName: "테스트 상점", pay: { ...DEFAULT_SETTINGS.pay, ...pay }, shipping: { ...DEFAULT_SETTINGS.shipping, baseFee: 3000, freeThreshold: 50000 } };
  await db.insert(shopSettings).values({ id: 1, data }).onConflictDoUpdate({ target: shopSettings.id, set: { data } });
}
const DEMO = { card: true, demoMode: true } as const;
const TOSS = { card: true, demoMode: false, tossClientKey: "test_ck_abc" } as const;

async function makeVariant(stock = 5, price = 20000) {
  seq += 1;
  const [p] = await db.insert(products).values({ name: `상품 ${seq}`, price, status: "active", categoryId: "pay" }).returning();
  const [v] = await db.insert(productVariants).values({ productId: p.id, optionName: "기본", stock, sort: 0 }).returning();
  return v;
}

/** 새 브라우저로 카드 주문을 넣는다 (20,000원 + 배송비 3,000원 = 23,000원) */
async function cardOrder(variantId?: number) {
  const v = variantId ?? (await makeVariant()).id;
  jar.clear();
  const [cart] = await db.insert(carts).values({ customerId: null }).returning();
  await db.insert(cartItems).values({ cartId: cart.id, variantId: v, quantity: 1 });
  jar.set(COOKIES.cart, cart.id);
  const { status, body } = await json(
    await postOrder(
      req("/api/orders", {
        orderer: { name: "홍길동", phone: "010-1234-5678", email: "buyer@example.test" },
        shipping: { name: "홍길동", phone: "010-1234-5678", zipcode: "04524", address1: "서울 중구 세종대로 110", address2: "1층" },
        paymentMethod: "card",
        agree: { purchase: true, privacy: true },
      }),
    ),
  );
  expect(status).toBe(201);
  return { orderNo: body.order["orderNo"] as string, variantId: v };
}
const orderOf = async (orderNo: string) => (await db.select().from(orders).where(eq(orders.orderNo, orderNo)))[0];
const paymentsOf = async (orderId: number) => db.select().from(payments).where(eq(payments.orderId, orderId));
const cancelsOf = async (paymentId: number) => db.select().from(paymentCancels).where(eq(paymentCancels.paymentId, paymentId)).orderBy(paymentCancels.id);
const attemptsOf = async (orderId: number) => db.select().from(paymentAttempts).where(eq(paymentAttempts.orderId, orderId)).orderBy(paymentAttempts.id);
/** 관리자로 로그인한 브라우저 (세션을 바로 만들어 쿠키에 넣는다) */
const asAdmin = async (id: number) => {
  jar.clear();
  const token = `admin-token-${id}-${++seq}`;
  await db.insert(adminSessions).values({ tokenHash: createHash("sha256").update(token).digest("hex"), adminId: id, expiresAt: new Date(Date.now() + 3_600_000) });
  jar.set(COOKIES.admin, token);
};
const code = async (p: Promise<unknown>) =>
  p.then(
    () => "resolved",
    (e: { code?: string }) => e.code ?? "error",
  );
type Start = { kind: string; pgOrderId: string; amount: number };
const openPay = async (orderNo: string) =>
  (await json(await postPay(req(`/api/orders/${orderNo}/pay`, { action: "start", mobile: false, fromList: false }), ctx(orderNo)))).body.start as unknown as Start;
const demoApprove = async (orderNo: string, pgOrderId: string, amount: number) => json(await postPay(req(`/api/orders/${orderNo}/pay`, { action: "mock", pgOrderId, amount }), ctx(orderNo)));

// ---- 바깥 결제사를 흉내 낸 공급자 (결제사 쪽 원장을 메모리에 둔다)
const ledger = new Map<string, PgPayment>();
const calls = { confirm: 0, cancel: [] as { paymentKey: string; amount: number; idempotencyKey: string }[] };
const behave = { approveExtra: 0, cancel: "ok" as "ok" | "unknown" | "reject" };
const seenCancelKeys = new Map<string, string>();
/** 취소 거래 키는 결제사 전체에서 하나뿐이다 */
let txSeq = 0;

function pgCancel(paymentKey: string, amount: number, transactionKey: string) {
  const p = ledger.get(paymentKey)!;
  p.cancels.push({ transactionKey, amount, canceledAt: new Date(), reason: "취소" });
  p.balanceAmount -= amount;
  p.status = p.balanceAmount === 0 ? "canceled" : "partial_canceled";
}
function pgApprove(pgOrderId: string, paymentKey: string, amount: number) {
  const p: PgPayment = { paymentKey, pgOrderId, totalAmount: amount, balanceAmount: amount, status: "done", method: "카드", approvedAt: new Date(), cancels: [], raw: { fake: true } };
  ledger.set(paymentKey, p);
  return p;
}
const copy = (p: PgPayment): PgPayment => ({ ...p, cancels: p.cancels.map((c) => ({ ...c })) });

const fakeToss: PaymentProvider = {
  id: "toss",
  label: "토스페이먼츠",
  manual: false,
  async start(i) {
    return { ok: true, client: { kind: "mock", pgOrderId: i.pgOrderId, amount: i.amount } };
  },
  async confirm(i) {
    calls.confirm++;
    const p = ledger.get(i.paymentKey) ?? pgApprove(i.pgOrderId, i.paymentKey, i.amount + behave.approveExtra);
    return { ok: true, payment: copy(p) };
  },
  async lookup(pgOrderId) {
    const p = [...ledger.values()].find((x) => x.pgOrderId === pgOrderId);
    return { ok: true, payment: p ? copy(p) : null };
  },
  async fetch(paymentKey) {
    const p = ledger.get(paymentKey);
    return { ok: true, payment: p ? copy(p) : null };
  },
  async cancel(i) {
    calls.cancel.push({ paymentKey: i.paymentKey, amount: i.amount, idempotencyKey: i.idempotencyKey });
    if (behave.cancel === "reject") return fail("NOT_CANCELABLE_AMOUNT", "취소할 수 없는 금액입니다.", true);
    // 같은 요청 키는 한 번만 취소한다 (결제사의 멱등 처리)
    let tx = seenCancelKeys.get(i.idempotencyKey);
    if (!tx) {
      tx = `tx_${++txSeq}`;
      seenCancelKeys.set(i.idempotencyKey, tx);
      pgCancel(i.paymentKey, i.amount, tx);
    }
    if (behave.cancel === "unknown") return fail("UNKNOWN", "시간 초과", false);
    return { ok: true, transactionKey: tx, canceledAt: new Date() };
  },
  parseWebhook: tossProvider.parseWebhook,
};

const webhookBody = (paymentKey: string, pgOrderId: string, status: string, n = 0) =>
  JSON.stringify({ eventType: "PAYMENT_STATUS_CHANGED", createdAt: `2026-12-16T10:00:0${n}.000000`, data: { paymentKey, orderId: pgOrderId, status } });

/** 토스 주문을 만들고 결제창을 연다 */
async function tossCheckout() {
  await setPay(TOSS);
  const { orderNo, variantId } = await cardOrder();
  const order = await orderOf(orderNo);
  const start = await startPayment(order.id, { origin: ORIGIN, fromList: false });
  if (start.kind !== "mock") throw new Error("결제창 값이 아님");
  return { orderNo, variantId, orderId: order.id, pgOrderId: start.pgOrderId, amount: start.amount };
}
/** 승인까지 끝낸 토스 결제 */
async function tossPaid() {
  const c = await tossCheckout();
  const paymentKey = `pk_${c.pgOrderId}`;
  expect(await confirmPayment({ provider: "toss", pgOrderId: c.pgOrderId, paymentKey, amount: c.amount })).toEqual({ state: "paid", orderNo: c.orderNo });
  const [payment] = await paymentsOf(c.orderId);
  return { ...c, paymentKey, paymentId: payment.id };
}

const savedEnv = { ...process.env };
beforeAll(async () => {
  process.env.TOSS_SECRET_KEY = "test_sk_from_env";
  delete process.env.TOSS_WEBHOOK_SECRET;
  delete process.env.TOSS_CLIENT_KEY;
  process.env.APP_SECRET = "app-secret-for-tests-0123456789abcdef";
  await migrateTestDb();
  await setPay(DEMO);
  await db.insert(categories).values({ id: "pay", name: "결제 테스트" });
  const [o] = await db.insert(adminUsers).values({ email: "owner@pay.test", name: "대표", passwordHash: "x", role: "owner" }).returning();
  const [s] = await db
    .insert(adminUsers)
    .values({ email: "staff@pay.test", name: "직원", passwordHash: "x", role: "staff", permissions: { orders: "write" } })
    .returning();
  ownerId = o.id;
  staffId = s.id;
  setProviderForTest("toss", fakeToss);
});
afterAll(() => {
  setProviderForTest("toss", null);
  process.env = savedEnv;
});
beforeEach(async () => {
  jar.clear();
  ledger.clear();
  seenCancelKeys.clear();
  calls.confirm = 0;
  calls.cancel = [];
  Object.assign(behave, { approveExtra: 0, cancel: "ok" });
  await db.delete(shopSecrets);
  await setPay(DEMO);
});

describe("결제수단 노출", () => {
  it("카드결제는 키가 다 있거나 데모 결제가 켜져 있을 때만 주문서에 나온다. 선택 어댑터의 수단은 기본으로 나오지 않는다", async () => {
    const base = { ...DEFAULT_SETTINGS.pay, bank: true, bankAccounts: ["테스트은행 1 상점"], cardSimple: true, cardManual: true };
    expect(await availableMethods(base)).toEqual(["bank"]);
    expect(await availableMethods({ ...base, card: true })).toEqual(["bank"]); // 클라이언트 키 없음
    expect(await availableMethods({ ...base, card: true, tossClientKey: "test_ck_x" })).toEqual(["card", "bank"]);
    expect(await availableMethods({ ...base, demoMode: true })).toEqual(["card", "bank"]);
    const kept = process.env.TOSS_SECRET_KEY;
    delete process.env.TOSS_SECRET_KEY;
    expect(await availableMethods({ ...base, card: true, tossClientKey: "test_ck_x" })).toEqual(["bank"]); // 시크릿 키 없음
    process.env.TOSS_SECRET_KEY = kept;
  });

  it("받을 수 없는 결제수단으로는 주문이 만들어지지 않는다", async () => {
    await setPay({ card: true, demoMode: false }); // 키 없음
    const v = await makeVariant();
    const [cart] = await db.insert(carts).values({ customerId: null }).returning();
    await db.insert(cartItems).values({ cartId: cart.id, variantId: v.id, quantity: 1 });
    jar.set(COOKIES.cart, cart.id);
    const body = { orderer: { name: "홍길동", phone: "010-1234-5678", email: "b@example.test" }, shipping: { name: "홍길동", phone: "010-1234-5678", zipcode: "04524", address1: "서울 중구 세종대로 110", address2: "" }, agree: { purchase: true, privacy: true } };
    const before = (await db.select().from(orders)).length;
    for (const paymentMethod of ["card", "card_simple", "card_manual"]) {
      expect((await postOrder(req("/api/orders", { ...body, paymentMethod }))).status).toBeGreaterThanOrEqual(400);
    }
    expect((await db.select().from(orders)).length).toBe(before);
  });
});

describe("데모 결제: 결제 → 입금 → 부분 환불", () => {
  it("결제창을 열어 승인하면 주문이 결제 완료가 되고, 부분 환불을 나눠 해도 합계가 결제 금액과 맞는다", async () => {
    const { orderNo, variantId } = await cardOrder();
    const before = await orderOf(orderNo);
    expect(before).toMatchObject({ status: "pending_payment", paymentMethod: "card", total: 23000 });
    // 결제 전 카드 주문은 재고를 잡지 않는다
    expect((await availableStock(db, [variantId])).get(variantId)).toBe(5);

    const start = await openPay(orderNo);
    expect(start).toMatchObject({ kind: "mock", amount: 23000 });
    expect(start.pgOrderId.startsWith(`${orderNo}-`)).toBe(true);
    expect(await hasOpenAttempt(before.id)).toBe(true);

    // 금액을 바꿔 보낸 승인 요청은 받지 않는다
    const tampered = await demoApprove(orderNo, start.pgOrderId, 100);
    expect(tampered.body["state"]).not.toBe("paid");
    expect((await orderOf(orderNo)).status).toBe("pending_payment");
    expect(await paymentsOf(before.id)).toHaveLength(0);

    const start2 = await openPay(orderNo);
    expect(await demoApprove(orderNo, start2.pgOrderId, start2.amount)).toEqual({ status: 200, body: { state: "paid" } });

    const order = await orderOf(orderNo);
    expect(order).toMatchObject({ status: "paid", receiptPrice: 23000, misu: 0, paymentProvider: "mock" });
    expect((await availableStock(db, [variantId])).get(variantId)).toBe(4);
    const [payment] = await paymentsOf(order.id);
    expect(payment).toMatchObject({ provider: "mock", amount: 23000, status: "DONE", cancelledAmount: 0 });
    // 같은 승인 요청을 다시 보내도 결제는 하나다
    expect((await demoApprove(orderNo, start2.pgOrderId, start2.amount)).body["state"]).toBe("paid");
    expect(await paymentsOf(order.id)).toHaveLength(1);

    // 부분 환불 (관리자 화면의 API): 직원은 못 하고 대표만 한다
    const refund = (amount: number, key: string) => postRefund(req(`/api/admin/orders/${orderNo}/refund`, { paymentId: payment.id, amount, reason: "부분 반품", idempotencyKey: key }), ctx(orderNo));
    jar.clear();
    expect((await refund(5000, "rf_aaaaaaaaaaaaaaaa")).status).toBe(401);
    await asAdmin(staffId);
    expect((await refund(5000, "rf_aaaaaaaaaaaaaaaa")).status).toBe(403);
    await asAdmin(ownerId);
    const first = await json(await refund(5000, "rf_aaaaaaaaaaaaaaaa"));
    expect(first.status).toBe(200);
    expect(first.body.result).toMatchObject({ state: "done", amount: 5000 });
    expect(await orderOf(orderNo)).toMatchObject({ status: "paid", refundPrice: 5000, receiptPrice: 23000 });

    // 같은 요청을 다시 보내도(두 번 누름) 한 번만 환불된다
    expect((await json(await refund(5000, "rf_aaaaaaaaaaaaaaaa"))).body.result).toMatchObject({ state: "done", amount: 5000 });
    expect((await orderOf(orderNo)).refundPrice).toBe(5000);
    // 같은 키로 금액만 바꾼 요청은 거절
    expect((await json(await refund(6000, "rf_aaaaaaaaaaaaaaaa"))).body.error["code"]).toBe("IDEMPOTENCY_MISMATCH");
    // 남은 금액(18,000원)을 넘는 환불은 거절
    const over = await json(await refund(18001, "rf_bbbbbbbbbbbbbbbb"));
    expect(over.status).toBe(409);
    expect(over.body.error["code"]).toBe("REFUND_TOO_MUCH");
    expect((await refund(0, "rf_cccccccccccccccc")).status).toBe(400);

    expect((await json(await refund(8000, "rf_dddddddddddddddd"))).body.result).toMatchObject({ state: "done" });
    expect((await json(await refund(10000, "rf_eeeeeeeeeeeeeeee"))).body.result).toMatchObject({ state: "done" });
    const done = (await cancelsOf(payment.id)).filter((c) => c.status === "done");
    expect(done.map((c) => c.amount)).toEqual([5000, 8000, 10000]);
    expect(done.reduce((a, c) => a + c.amount, 0)).toBe(23000);
    const [after] = await paymentsOf(order.id);
    expect(after).toMatchObject({ status: "CANCELED", cancelledAmount: 23000 });
    expect((await orderOf(orderNo)).refundPrice).toBe(23000);
    // 전액 환불된 결제는 더 환불할 수 없다
    expect((await refund(1, "rf_ffffffffffffffff")).status).toBe(409);
    expect((await orderOf(orderNo)).refundPrice).toBe(23000);

    const listed = await json(await getRefunds(req(`/api/admin/orders/${orderNo}/refund`), ctx(orderNo)));
    expect(listed.body.payments[0]).toMatchObject({ demo: true, manual: false, applied: true, amount: 23000, cancelledAmount: 23000, refundable: 0 });
    // 환불 이력이 주문 상태 이력에 남는다
    const history = await db.select().from(orderStatusHistory).where(eq(orderStatusHistory.orderId, order.id));
    expect(history.filter((h) => (h.note ?? "").startsWith("환불 ")).length).toBe(3);
  });

  it("결제사로 받은 주문의 환불액은 결제상세에서 숫자로 고칠 수 없다", async () => {
    const { orderNo } = await cardOrder();
    const start = await openPay(orderNo);
    await demoApprove(orderNo, start.pgOrderId, start.amount);
    await asAdmin(ownerId);
    const res = await json(
      await patchOrder(
        req(`/api/admin/orders/${orderNo}`, { action: "receipt", depositorName: "", receiptPrice: 23000, paidAt: null, refundPrice: 3000, carrier: "", trackingNo: "", shippedAt: null }, "PATCH"),
        ctx(orderNo),
      ),
    );
    expect(res.status).toBe(400);
    expect((await orderOf(orderNo)).refundPrice).toBe(0);
  });

  it("데모 결제를 끈 뒤에는 남아 있던 연습용 결제창으로 승인되지 않는다", async () => {
    const { orderNo } = await cardOrder();
    const start = await openPay(orderNo);
    await setPay({ card: true, demoMode: false });
    const res = await demoApprove(orderNo, start.pgOrderId, start.amount);
    expect(res.body["state"]).not.toBe("paid");
    expect((await orderOf(orderNo)).status).toBe("pending_payment");
  });

  it("다른 브라우저는 남의 주문의 결제창을 열거나 승인할 수 없다", async () => {
    const { orderNo } = await cardOrder();
    const start = await openPay(orderNo);
    jar.clear();
    expect((await demoApprove(orderNo, start.pgOrderId, start.amount)).status).toBe(404);
    expect((await orderOf(orderNo)).status).toBe("pending_payment");
  });
});

describe("금액이 다르면 승인하지 않는다", () => {
  it("돌아온 주소의 금액이 결제창을 연 금액과 다르면 결제사에 승인을 요청하지 않는다", async () => {
    const c = await tossCheckout();
    const out = await confirmPayment({ provider: "toss", pgOrderId: c.pgOrderId, paymentKey: "pk_1", amount: c.amount - 1 });
    expect(out).toMatchObject({ state: "rejected", code: "AMOUNT_MISMATCH" });
    expect(calls.confirm).toBe(0);
    expect(await orderOf(c.orderNo)).toMatchObject({ status: "pending_payment", receiptPrice: 0 });
    expect(await paymentsOf(c.orderId)).toHaveLength(0);
    expect(pathAfterConfirm(out)).toBe(`/order/pay/${c.orderNo}?retry=1&pg=amount`);
  });

  it("결제창을 연 뒤 주문 금액이 바뀌었으면 승인을 요청하지 않는다", async () => {
    const c = await tossCheckout();
    await db
      .update(orders)
      .set({ shippingFee: 4000, total: c.amount + 1000, misu: c.amount + 1000 })
      .where(eq(orders.id, c.orderId));
    const out = await confirmPayment({ provider: "toss", pgOrderId: c.pgOrderId, paymentKey: "pk_2", amount: c.amount });
    expect(out.state).toBe("rejected");
    expect(calls.confirm).toBe(0);
    expect(await paymentsOf(c.orderId)).toHaveLength(0);
    expect((await orderOf(c.orderNo)).status).toBe("pending_payment");
  });

  it("결제사가 다른 금액으로 승인했으면 입금 처리하지 않고 승인된 결제를 바로 전액 취소한다", async () => {
    const c = await tossCheckout();
    behave.approveExtra = 500;
    const out = await confirmPayment({ provider: "toss", pgOrderId: c.pgOrderId, paymentKey: "pk_3", amount: c.amount });
    expect(out.state).toBe("voided");
    expect(calls.cancel).toHaveLength(1);
    expect(calls.cancel[0]).toMatchObject({ paymentKey: "pk_3", amount: c.amount + 500 });
    expect(ledger.get("pk_3")).toMatchObject({ status: "canceled", balanceAmount: 0 });
    const order = await orderOf(c.orderNo);
    expect(order).toMatchObject({ status: "pending_payment", receiptPrice: 0, refundPrice: 0, refundNeeded: false });
    const [p] = await paymentsOf(c.orderId);
    expect(p).toMatchObject({ amount: c.amount + 500, status: "CANCELED", cancelledAmount: c.amount + 500 });
    expect((await attemptsOf(c.orderId)).at(-1)).toMatchObject({ status: "failed" });
    // 같은 승인 주소를 다시 열어도 결제되지 않는다
    expect((await confirmPayment({ provider: "toss", pgOrderId: c.pgOrderId, paymentKey: "pk_3", amount: c.amount })).state).not.toBe("paid");
    expect((await orderOf(c.orderNo)).status).toBe("pending_payment");
  });

  it("다른 금액으로 승인됐는데 취소도 실패하면 주문에 표시를 남기고, 환불 전에는 주문을 닫을 수 없다", async () => {
    const c = await tossCheckout();
    behave.approveExtra = 500;
    behave.cancel = "reject";
    const out = await confirmPayment({ provider: "toss", pgOrderId: c.pgOrderId, paymentKey: "pk_4", amount: c.amount });
    expect(out.state).toBe("review");
    const order = await orderOf(c.orderNo);
    expect(order.status).toBe("pending_payment");
    expect(order.receiptPrice).toBe(0);
    expect(order.refundNeeded || !!order.payIssue).toBe(true);
    const [view] = await listOrderPayments(c.orderId);
    expect(view).toMatchObject({ applied: false, refundable: c.amount + 500 });

    await asAdmin(ownerId);
    const action = order.refundNeeded ? { action: "refund_done" } : { action: "pay_issue", resolve: "cancel" };
    const blocked = await json(await patchOrder(req(`/api/admin/orders/${c.orderNo}`, action, "PATCH"), ctx(c.orderNo)));
    expect(blocked.body.error["code"]).toBe("REFUND_FIRST");
    // 반영되지 않은 결제의 환불은 주문의 환불액을 건드리지 않는다
    behave.cancel = "ok";
    expect((await refundPayment({ paymentId: view.id, amount: c.amount + 500, reason: "잘못 승인된 결제", idempotencyKey: "rf_orphan_0000000001", adminId: ownerId })).state).toBe("done");
    expect((await orderOf(c.orderNo)).refundPrice).toBe(0);
    expect((await patchOrder(req(`/api/admin/orders/${c.orderNo}`, action, "PATCH"), ctx(c.orderNo))).status).toBe(200);
    expect((await orderOf(c.orderNo)).status).toBe("cancelled");
  });

  it("승인 주소(successUrl): 금액이 맞으면 주문 완료로, 다르면 결제 화면으로 보낸다. 같은 주소를 다시 열어도 결제는 하나다", async () => {
    const c = await tossCheckout();
    const url = (amount: number | string) => `/api/payments/toss/success?paymentKey=pk_5&orderId=${c.pgOrderId}&amount=${amount}`;
    const bad = await tossSuccess(req(url(c.amount + 1)));
    expect(bad.status).toBe(303);
    expect(bad.headers.get("location")).toBe(`${ORIGIN}/order/pay/${c.orderNo}?retry=1&pg=amount`);
    for (const junk of ["-1", "1.5", "abc", ""]) expect((await tossSuccess(req(url(junk)))).headers.get("location")).toBe(`${ORIGIN}/`);
    expect(calls.confirm).toBe(0);

    // 다시 열어 결제한다
    const start = await startPayment(c.orderId, { origin: ORIGIN, fromList: false });
    if (start.kind !== "mock") throw new Error("결제창 값이 아님");
    const ok = `/api/payments/toss/success?paymentKey=pk_6&orderId=${start.pgOrderId}&amount=${start.amount}`;
    expect((await tossSuccess(req(ok))).headers.get("location")).toBe(`${ORIGIN}/order/complete?orderNo=${c.orderNo}`);
    expect((await tossSuccess(req(ok))).headers.get("location")).toBe(`${ORIGIN}/order/complete?orderNo=${c.orderNo}`);
    expect(calls.confirm).toBe(1);
    expect(await paymentsOf(c.orderId)).toHaveLength(1);
    expect(await orderOf(c.orderNo)).toMatchObject({ status: "paid", receiptPrice: c.amount, paymentProvider: "toss" });
  });

  it("실패 주소(failUrl)는 아무것도 바꾸지 않고 정해진 안내 코드만 붙여 결제 화면으로 보낸다", async () => {
    const c = await tossCheckout();
    const res = await tossFail(req(`/api/payments/toss/fail?code=PAY_PROCESS_CANCELED&message=${encodeURIComponent("<script>alert(1)</script>")}&orderId=${c.pgOrderId}`));
    expect(res.headers.get("location")).toBe(`${ORIGIN}/order/pay/${c.orderNo}?retry=1&pg=canceled`);
    expect((await tossFail(req(`/api/payments/toss/fail?code=X&orderId=unknown-order-01`))).headers.get("location")).toBe(`${ORIGIN}/`);
    expect((await attemptsOf(c.orderId)).at(-1)).toMatchObject({ status: "ready" });
    expect(noteOfFailCode("REJECT_CARD_COMPANY")).toBe("declined");
    expect(noteOfFailCode("anything")).toBe("failed");
  });

  it("승인 결과 대조: 금액·주문번호·상태가 하나라도 다르면 맞지 않는 결제다", () => {
    const pg: PgPayment = { paymentKey: "k", pgOrderId: "A-01", totalAmount: 1000, balanceAmount: 1000, status: "done", method: null, approvedAt: null, cancels: [], raw: null };
    expect(approvalMismatch({ pgOrderId: "A-01", amount: 1000 }, pg)).toBeNull();
    expect(approvalMismatch({ pgOrderId: "A-01", amount: 999 }, pg)).not.toBeNull();
    expect(approvalMismatch({ pgOrderId: "A-02", amount: 1000 }, pg)).not.toBeNull();
    expect(approvalMismatch({ pgOrderId: "A-01", amount: 1000 }, { ...pg, status: "pending" })).not.toBeNull();
  });
});

describe("웹훅", () => {
  it("결제창을 닫아 버린 고객의 결제를 웹훅으로 반영하고, 같은 웹훅이 다시 와도 한 번만 처리한다", async () => {
    const c = await tossCheckout();
    pgApprove(c.pgOrderId, "pk_w1", c.amount); // 결제사에서는 승인됐지만 고객이 돌아오지 않았다
    const raw = webhookBody("pk_w1", c.pgOrderId, "DONE");
    expect(await handleWebhook("toss", raw, new Headers())).toMatchObject({ status: 200, result: "processed" });
    expect(await orderOf(c.orderNo)).toMatchObject({ status: "paid", receiptPrice: c.amount });

    for (let i = 0; i < 3; i++) expect(await handleWebhook("toss", raw, new Headers())).toMatchObject({ status: 200, result: "duplicate" });
    expect(await paymentsOf(c.orderId)).toHaveLength(1);
    expect(await orderOf(c.orderNo)).toMatchObject({ receiptPrice: c.amount });
    const events = await db.select().from(paymentEvents).where(eq(paymentEvents.orderId, c.orderId));
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ provider: "toss", status: "processed", eventType: "PAYMENT_STATUS_CHANGED" });
    // 입금 이력도 한 번만 남는다
    const history = await db
      .select()
      .from(orderStatusHistory)
      .where(and(eq(orderStatusHistory.orderId, c.orderId), eq(orderStatusHistory.toStatus, "paid")));
    expect(history).toHaveLength(1);
  });

  it("같은 웹훅이 동시에 여러 번 와도 결제와 입금은 하나다", async () => {
    const c = await tossCheckout();
    pgApprove(c.pgOrderId, "pk_w2", c.amount);
    const raw = webhookBody("pk_w2", c.pgOrderId, "DONE");
    const results = await Promise.all([1, 2, 3, 4].map(() => handleWebhook("toss", raw, new Headers())));
    expect(results.filter((r) => r.result === "processed")).toHaveLength(1);
    expect(results.filter((r) => r.result === "duplicate")).toHaveLength(3);
    expect(await paymentsOf(c.orderId)).toHaveLength(1);
    expect((await orderOf(c.orderNo)).receiptPrice).toBe(c.amount);
  });

  it("본문에 적힌 금액·상태는 믿지 않는다: 결제사에 승인 기록이 없으면 '결제됨'이라는 웹훅이 와도 입금 처리하지 않는다", async () => {
    const c = await tossCheckout();
    const forged = JSON.stringify({ eventType: "PAYMENT_STATUS_CHANGED", data: { paymentKey: "pk_forged", orderId: c.pgOrderId, status: "DONE", totalAmount: c.amount } });
    const post = (body: string) => tossWebhook(new NextRequest(`${ORIGIN}/api/payments/toss/webhook`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.7" }, body }));
    expect((await post(forged)).status).toBe(200);
    expect(await orderOf(c.orderNo)).toMatchObject({ status: "pending_payment", receiptPrice: 0 });
    expect(await paymentsOf(c.orderId)).toHaveLength(0);
    // 이 상점의 결제창에서 나오지 않은 주문번호는 조회하지도 않는다
    expect(await handleWebhook("toss", webhookBody("pk_x", "someone-else-01", "DONE"), new Headers())).toMatchObject({ status: 200, result: "ignored" });
    expect((await post("not json")).status).toBe(400);
  });

  it("웹훅이 알린 결제 금액이 주문 금액과 다르면 입금 처리하지 않고 취소한다", async () => {
    const c = await tossCheckout();
    pgApprove(c.pgOrderId, "pk_w3", c.amount - 1000);
    expect((await handleWebhook("toss", webhookBody("pk_w3", c.pgOrderId, "DONE"), new Headers())).status).toBe(200);
    expect(await orderOf(c.orderNo)).toMatchObject({ status: "pending_payment", receiptPrice: 0 });
    expect(ledger.get("pk_w3")).toMatchObject({ status: "canceled", balanceAmount: 0 });
  });

  it("결제사 화면에서 한 부분 취소가 웹훅으로 오면 환불로 한 번만 반영된다", async () => {
    const p = await tossPaid();
    pgCancel(p.paymentKey, 3000, "tx_console_1");
    const raw = webhookBody(p.paymentKey, p.pgOrderId, "PARTIAL_CANCELED", 1);
    expect(await handleWebhook("toss", raw, new Headers())).toMatchObject({ result: "processed" });
    expect(await handleWebhook("toss", raw, new Headers())).toMatchObject({ result: "duplicate" });
    // 본문이 다른(다시 만든) 웹훅이 같은 취소를 또 알려도 취소 거래 키로 걸러진다
    expect((await handleWebhook("toss", webhookBody(p.paymentKey, p.pgOrderId, "PARTIAL_CANCELED", 2), new Headers())).status).toBe(200);
    expect((await cancelsOf(p.paymentId)).map((c) => [c.amount, c.status, c.pgCancelKey])).toEqual([[3000, "done", "tx_console_1"]]);
    expect(await orderOf(p.orderNo)).toMatchObject({ refundPrice: 3000, status: "paid" });
    expect((await paymentsOf(p.orderId))[0]).toMatchObject({ status: "PARTIAL_CANCELED", cancelledAmount: 3000 });
  });

  it("보안 키를 넣은 상점은 서명이 맞는 웹훅만 받는다", async () => {
    await asAdmin(ownerId);
    expect((await putSecret(req("/api/admin/payments/secrets", { key: "pay.toss.webhookSecret", value: "whsec_test_value_1234" }, "PUT"))).status).toBe(200);
    const c = await tossCheckout();
    pgApprove(c.pgOrderId, "pk_w4", c.amount);
    const raw = webhookBody("pk_w4", c.pgOrderId, "DONE");
    const time = new Date().toISOString();
    const sign = (secret: string, t = time) => `v1:${createHmac("sha256", secret).update(`${raw}:${t}`).digest("base64")}`;
    const send = (signature: string, t = time) => handleWebhook("toss", raw, new Headers({ "tosspayments-webhook-signature": signature, "tosspayments-webhook-transmission-time": t }));
    expect(await handleWebhook("toss", raw, new Headers())).toMatchObject({ status: 401, result: "rejected" });
    expect(await send(sign("wrong-secret"))).toMatchObject({ status: 401 });
    const old = new Date(Date.now() - 10 * 60_000).toISOString();
    expect(await send(sign("whsec_test_value_1234", old), old)).toMatchObject({ status: 401 });
    expect((await orderOf(c.orderNo)).status).toBe("pending_payment");
    expect(await send(`v1:AAAA,${sign("whsec_test_value_1234")}`)).toMatchObject({ status: 200, result: "processed" });
    expect((await orderOf(c.orderNo)).status).toBe("paid");
  });
});

describe("부분 환불", () => {
  it("나눠 환불한 합계가 맞고, 결제 금액을 넘는 환불은 결제사에 요청하지도 않는다", async () => {
    const p = await tossPaid();
    const refund = (amount: number, key: string) => refundPayment({ paymentId: p.paymentId, amount, reason: "부분 환불", idempotencyKey: key, adminId: ownerId });
    expect(await refund(7000, "rf_k1_000000000001")).toMatchObject({ state: "done", amount: 7000 });
    expect(await refund(6000, "rf_k2_000000000002")).toMatchObject({ state: "done", amount: 6000 });
    expect(await code(refund(10001, "rf_k3_000000000003"))).toBe("REFUND_TOO_MUCH");
    expect(await code(refund(0, "rf_k4_000000000004"))).not.toBe("resolved");
    expect(await code(refund(-5, "rf_k5_000000000005"))).not.toBe("resolved");
    expect(calls.cancel).toHaveLength(2);
    expect(await refund(10000, "rf_k6_000000000006")).toMatchObject({ state: "done" });
    expect(await code(refund(1, "rf_k7_000000000007"))).not.toBe("resolved");
    expect(calls.cancel).toHaveLength(3);

    const [pay] = await paymentsOf(p.orderId);
    expect(pay).toMatchObject({ amount: 23000, cancelledAmount: 23000, status: "CANCELED" });
    expect((await cancelsOf(p.paymentId)).filter((c) => c.status === "done").reduce((a, c) => a + c.amount, 0)).toBe(23000);
    expect(ledger.get(p.paymentKey)).toMatchObject({ balanceAmount: 0 });
    expect(await orderOf(p.orderNo)).toMatchObject({ refundPrice: 23000, receiptPrice: 23000 });
  });

  it("동시에 들어온 환불도 합계가 결제 금액을 넘지 않는다", async () => {
    const p = await tossPaid();
    const results = await Promise.all([1, 2, 3].map((n) => code(refundPayment({ paymentId: p.paymentId, amount: 10000, reason: "동시 환불", idempotencyKey: `rf_race_00000000000${n}`, adminId: ownerId }))));
    expect(results.filter((r) => r === "resolved")).toHaveLength(2);
    expect(results.filter((r) => r === "REFUND_TOO_MUCH")).toHaveLength(1);
    expect((await paymentsOf(p.orderId))[0].cancelledAmount).toBe(20000);
    expect((await orderOf(p.orderNo)).refundPrice).toBe(20000);
    expect(ledger.get(p.paymentKey)!.balanceAmount).toBe(3000);
  });

  it("결과를 모르는 환불은 한도에 계속 잡아 두고, 같은 키로 다시 확인하면 한 번만 환불된 채로 끝난다", async () => {
    const p = await tossPaid();
    behave.cancel = "unknown";
    const first = await refundPayment({ paymentId: p.paymentId, amount: 15000, reason: "응답 없음", idempotencyKey: "rf_pending_000000001", adminId: ownerId });
    expect(first.state).toBe("pending");
    expect(await orderOf(p.orderNo)).toMatchObject({ refundPrice: 0 });
    expect(refundableAmount(23000, await cancelsOf(p.paymentId))).toBe(8000);
    behave.cancel = "ok";
    // 확인 중인 15,000원 때문에 8,000원까지만 더 환불할 수 있다
    expect(await code(refundPayment({ paymentId: p.paymentId, amount: 9000, reason: "초과", idempotencyKey: "rf_pending_000000002", adminId: ownerId }))).toBe("REFUND_TOO_MUCH");

    const again = await refundPayment({ paymentId: p.paymentId, amount: 15000, reason: "응답 없음", idempotencyKey: "rf_pending_000000001", adminId: ownerId });
    expect(again).toMatchObject({ state: "done", cancelId: first.cancelId });
    // 결제사에는 같은 키로 두 번 갔지만 취소는 한 번이다
    expect(calls.cancel.filter((c) => c.idempotencyKey === "rf_pending_000000001")).toHaveLength(2);
    expect(ledger.get(p.paymentKey)).toMatchObject({ balanceAmount: 8000 });
    expect(await orderOf(p.orderNo)).toMatchObject({ refundPrice: 15000 });
    expect((await cancelsOf(p.paymentId)).map((c) => [c.amount, c.status])).toEqual([[15000, "done"]]);
  });

  it("결과를 모르던 환불을 웹훅이 먼저 알려 오면 그 줄이 완료로 바뀌고 두 번 반영되지 않는다", async () => {
    const p = await tossPaid();
    behave.cancel = "unknown";
    const first = await refundPayment({ paymentId: p.paymentId, amount: 4000, reason: "응답 없음", idempotencyKey: "rf_hook_00000000001", adminId: ownerId });
    expect(first.state).toBe("pending");
    behave.cancel = "ok";
    expect(await handleWebhook("toss", webhookBody(p.paymentKey, p.pgOrderId, "PARTIAL_CANCELED", 3), new Headers())).toMatchObject({ result: "processed" });
    expect((await cancelsOf(p.paymentId)).map((c) => [c.amount, c.status])).toEqual([[4000, "done"]]);
    expect((await orderOf(p.orderNo)).refundPrice).toBe(4000);
    expect(await refundPayment({ paymentId: p.paymentId, amount: 4000, reason: "응답 없음", idempotencyKey: "rf_hook_00000000001", adminId: ownerId })).toMatchObject({ state: "done" });
    expect((await orderOf(p.orderNo)).refundPrice).toBe(4000);
    expect((await paymentsOf(p.orderId))[0].cancelledAmount).toBe(4000);
  });

  it("결제사가 거절한 환불은 실패로 남고 한도를 잡지 않는다", async () => {
    const p = await tossPaid();
    behave.cancel = "reject";
    expect(await code(refundPayment({ paymentId: p.paymentId, amount: 5000, reason: "거절", idempotencyKey: "rf_reject_0000000001", adminId: ownerId }))).toBe("REFUND_REJECTED");
    expect((await cancelsOf(p.paymentId)).map((c) => c.status)).toEqual(["failed"]);
    expect(await orderOf(p.orderNo)).toMatchObject({ refundPrice: 0 });
    behave.cancel = "ok";
    expect(await refundPayment({ paymentId: p.paymentId, amount: 23000, reason: "전액", idempotencyKey: "rf_reject_0000000002", adminId: ownerId })).toMatchObject({ state: "done" });
  });

  it("다른 주문의 결제는 환불할 수 없다", async () => {
    const a = await tossPaid();
    const b = await tossPaid();
    await asAdmin(ownerId);
    const res = await postRefund(req(`/api/admin/orders/${a.orderNo}/refund`, { paymentId: b.paymentId, amount: 1000, reason: "잘못된 주문", idempotencyKey: "rf_cross_00000000001" }), ctx(a.orderNo));
    expect(res.status).toBe(404);
    expect((await paymentsOf(b.orderId))[0].cancelledAmount).toBe(0);
  });
});

describe("비밀 키 보관", () => {
  it("암호화해 저장하고, 화면에는 끝 4글자만 내려간다. 저장한 값이 환경변수보다 먼저다", async () => {
    expect(await getSecret("pay.toss.secretKey")).toBe("test_sk_from_env");
    expect((await getSecrets(req("/api/admin/payments/secrets"))).status).toBe(401);
    await asAdmin(staffId);
    expect((await putSecret(req("/api/admin/payments/secrets", { key: "pay.toss.secretKey", value: "test_sk_abcdefgh1234" }, "PUT"))).status).toBe(403);
    await asAdmin(ownerId);
    expect((await putSecret(req("/api/admin/payments/secrets", { key: "nope", value: "x" }, "PUT"))).status).toBe(400);
    expect((await putSecret(req("/api/admin/payments/secrets", { key: "pay.toss.secretKey", value: "has space" }, "PUT"))).status).toBe(400);
    const saved = await json(await putSecret(req("/api/admin/payments/secrets", { key: "pay.toss.secretKey", value: "test_sk_abcdefgh1234" }, "PUT")));
    expect(saved.status).toBe(200);
    expect(JSON.stringify(saved.body)).not.toContain("test_sk_abcdefgh1234");
    expect((saved.body.secrets as unknown as { key: string; source: string; tail: string }[]).find((s) => s.key === "pay.toss.secretKey")).toMatchObject({ source: "saved", tail: "1234" });
    const [row] = await db.select().from(shopSecrets).where(eq(shopSecrets.key, "pay.toss.secretKey"));
    expect(row.value).not.toContain("test_sk_abcdefgh1234");
    expect(row.value.startsWith("v1.")).toBe(true);
    expect(await getSecret("pay.toss.secretKey")).toBe("test_sk_abcdefgh1234");

    // APP_SECRET 이 바뀌면 저장한 값은 풀리지 않고 환경변수 값으로 돌아간다
    const kept = process.env.APP_SECRET;
    process.env.APP_SECRET = "another-app-secret-0123456789abcdef";
    expect(await getSecret("pay.toss.secretKey")).toBe("test_sk_from_env");
    process.env.APP_SECRET = "";
    expect((await putSecret(req("/api/admin/payments/secrets", { key: "pay.toss.secretKey", value: "test_sk_zzzzzzzz9999" }, "PUT"))).status).toBe(409);
    process.env.APP_SECRET = kept;
    expect((await putSecret(req("/api/admin/payments/secrets", { key: "pay.toss.secretKey", value: "" }, "PUT"))).status).toBe(200);
    expect(await getSecret("pay.toss.secretKey")).toBe("test_sk_from_env");
  });

  it("암호문은 매번 다르고, 다른 키나 손상된 값은 풀리지 않는다", () => {
    const key = "k".repeat(32);
    const a = encryptSecret("live_sk_value", key);
    expect(a).not.toBe(encryptSecret("live_sk_value", key));
    expect(decryptSecret(a, key)).toBe("live_sk_value");
    expect(decryptSecret(a, "x".repeat(32))).toBeNull();
    expect(decryptSecret(`${a.slice(0, -4)}AAAA`, key)).toBeNull();
    expect(decryptSecret("plain-text", key)).toBeNull();
  });
});

describe("토스페이먼츠 응답 해석", () => {
  it("Payment 객체: 상태·금액·끝난 취소만 읽고, 꼭 있어야 할 값이 없으면 버린다", () => {
    const raw = {
      paymentKey: "pk",
      orderId: "A-01",
      status: "PARTIAL_CANCELED",
      totalAmount: 10000,
      balanceAmount: 7000,
      method: "카드",
      approvedAt: "2026-12-16T10:00:00+09:00",
      cancels: [
        { transactionKey: "t1", cancelAmount: 3000, cancelStatus: "DONE", canceledAt: "2026-12-16T11:00:00+09:00", cancelReason: "부분" },
        { transactionKey: "t2", cancelAmount: 1000, cancelStatus: "IN_PROGRESS" },
        { cancelAmount: 500, cancelStatus: "DONE" },
      ],
    };
    const p = toPgPayment(raw)!;
    expect(p).toMatchObject({ paymentKey: "pk", pgOrderId: "A-01", status: "partial_canceled", totalAmount: 10000, balanceAmount: 7000 });
    expect(p.cancels.map((c) => [c.transactionKey, c.amount])).toEqual([["t1", 3000]]);
    expect(toPgPayment({ ...raw, totalAmount: "10000" })).toBeNull();
    expect(toPgPayment({ ...raw, status: "SOMETHING_NEW" })).toBeNull();
    expect(toPgPayment({ ...raw, paymentKey: "" })).toBeNull();
    expect(toPgPayment(null)).toBeNull();
  });

  it("웹훅 서명: 본문:전송시각 의 HMAC-SHA256 과 같을 때만 통과한다", () => {
    const raw = '{"eventType":"PAYMENT_STATUS_CHANGED"}';
    const time = "2026-12-16T10:00:00+09:00";
    const good = `v1:${createHmac("sha256", "secret").update(`${raw}:${time}`).digest("base64")}`;
    expect(verifyTossSignature(raw, time, good, "secret")).toBe(true);
    expect(verifyTossSignature(raw, time, `v1:xxxx,${good}`, "secret")).toBe(true);
    expect(verifyTossSignature(`${raw} `, time, good, "secret")).toBe(false);
    expect(verifyTossSignature(raw, "2026-12-16T10:00:01+09:00", good, "secret")).toBe(false);
    expect(verifyTossSignature(raw, time, good, "other")).toBe(false);
    expect(verifyTossSignature(raw, time, good.slice(3), "secret")).toBe(false);
    expect(verifyTossSignature(raw, time, "", "secret")).toBe(false);
  });
});

describe("매출 통계의 결제수단 계열", () => {
  it("목록 하나로 묶는다: 카드 수단은 모두 카드결제, 모르는 수단은 기타", () => {
    expect(PAY_SERIES.map((s) => s.key)).toEqual(["card", "bank", "etc"]);
    expect(["card", "card_simple", "card_manual"].map(paySeriesOf)).toEqual(["card", "card", "card"]);
    expect(paySeriesOf("bank")).toBe("bank");
    expect(paySeriesOf("naverpay")).toBe("etc");
  });
});
