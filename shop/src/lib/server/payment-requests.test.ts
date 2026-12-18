// 추가 결제 요청 확인 (실제 라우트 핸들러와 service 를 메모리 DB 위에서 부른다):
// 만들 수 있는 조건 · 열린 요청은 하나 · 취소 · 토큰 조회에 개인정보가 없음 · 금액은 미수금까지만 · 미수금이 없어지면 스스로 닫힘 ·
// 데모 카드 결제로 미수금이 줄고 요청이 닫힘 · 두 번 결제되지 않음 · 화면이 보낸 금액을 믿지 않음 · 무통장 입금 확인 · 섞인 주문의 환불액.
import { createHash } from "node:crypto";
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
vi.mock("@/lib/server/mail/order-mails", async (orig) => ({ ...(await orig<typeof import("./mail/order-mails")>()), queueOrderMail: vi.fn() }));
// 안내 메일은 '보내라고 했는지'만 본다. 내용은 buildPaymentRequestMail 을 직접 불러 확인한다
vi.mock("@/lib/server/mail/payment-request-mail", async (orig) => ({ ...(await orig<typeof import("./mail/payment-request-mail")>()), queuePaymentRequestMail: vi.fn() }));

import { DELETE as deleteRequest, POST as postRequest } from "@/app/api/admin/orders/[orderNo]/payment-request/route";
import { PATCH as patchOrder } from "@/app/api/admin/orders/[orderNo]/route";
import { POST as postPay } from "@/app/api/orders/[orderNo]/pay/route";
import { POST as postOrder } from "@/app/api/orders/route";
import { POST as postExtra } from "@/app/api/payment-requests/[token]/route";
import { GET as tossFail } from "@/app/api/payments/toss/fail/route";
import { GET as tossSuccess } from "@/app/api/payments/toss/success/route";
import { COOKIES } from "@/lib/app-keys";
import { db, schema } from "@/lib/db";
import { migrateTestDb } from "@/test/db";
import { buildPaymentRequestMail, queuePaymentRequestMail } from "./mail/payment-request-mail";
import { toOrderDetail } from "./orders";
import { cancelPaymentRequest, createPaymentRequest, listPaymentRequests, paymentRequestByToken, paymentRequestPath } from "./payment-requests";
import { confirmPayment, listOrderPayments, refundPayment, startExtraPayment } from "./payments/service";
import { setProviderForTest } from "./payments/index";
import { mockPaymentKey } from "./payments/mock";
import type { PgPayment } from "./payments/provider";
import { DEFAULT_SETTINGS, type ShopSettings } from "./settings";

const { orders, categories, products, productVariants, carts, cartItems, adminUsers, adminSessions, adminLogs, shopSettings, payments, paymentAttempts, paymentRequests, orderStatusHistory } = schema;

const HOST = "shop.test";
const ORIGIN = `https://${HOST}`;
const ACCOUNT = "테스트은행 123-456-7890 상점";
const mail = vi.mocked(queuePaymentRequestMail);
let seq = 0;
let ownerId = 0;

const req = (path: string, body?: unknown, method = body === undefined ? "GET" : "POST") =>
  new NextRequest(`${ORIGIN}${path}`, {
    method,
    headers: { host: HOST, origin: ORIGIN, "content-type": "application/json", "x-forwarded-for": `203.0.113.${(++seq % 250) + 1}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const json = async (res: Response) => ({ status: res.status, body: (await res.json()) as Record<string, never> });
const ctx = (orderNo: string) => ({ params: Promise.resolve({ orderNo }) });
const tctx = (token: string) => ({ params: Promise.resolve({ token }) });
const code = async (p: Promise<unknown>) =>
  p.then(
    () => "resolved",
    (e: { code?: string }) => e.code ?? "error",
  );

async function setPay(pay: Partial<ShopSettings["pay"]>) {
  const data = { ...DEFAULT_SETTINGS, shopName: "테스트 상점", pay: { ...DEFAULT_SETTINGS.pay, ...pay }, shipping: { ...DEFAULT_SETTINGS.shipping, baseFee: 3000, freeThreshold: 50000 } };
  await db.insert(shopSettings).values({ id: 1, data }).onConflictDoUpdate({ target: shopSettings.id, set: { data } });
}
const DEMO: Partial<ShopSettings["pay"]> = { card: true, demoMode: true, bank: true, bankAccounts: [ACCOUNT] };

const asAdmin = async (id: number) => {
  jar.clear();
  const token = `admin-token-${id}-${++seq}`;
  await db.insert(adminSessions).values({ tokenHash: createHash("sha256").update(token).digest("hex"), adminId: id, expiresAt: new Date(Date.now() + 3_600_000) });
  jar.set(COOKIES.admin, token);
};

/** 새 브라우저로 카드 주문을 넣는다 (20,000원 + 배송비 3,000원 = 23,000원). pay: 데모 결제로 결제까지 마친다 */
async function cardOrder(pay = true) {
  seq += 1;
  const [p] = await db.insert(products).values({ name: `상품 ${seq}`, price: 20000, status: "active", categoryId: "pay" }).returning();
  const [v] = await db.insert(productVariants).values({ productId: p.id, optionName: "기본", stock: 5, sort: 0 }).returning();
  jar.clear();
  const [cart] = await db.insert(carts).values({ customerId: null }).returning();
  await db.insert(cartItems).values({ cartId: cart.id, variantId: v.id, quantity: 1 });
  jar.set(COOKIES.cart, cart.id);
  const made = await json(
    await postOrder(
      req("/api/orders", {
        orderer: { name: "홍길동", phone: "010-1234-5678", email: "buyer@example.test" },
        shipping: { name: "김받는", phone: "010-9876-5432", zipcode: "04524", address1: "서울 중구 세종대로 110", address2: "1층" },
        paymentMethod: "card",
        agree: { purchase: true, privacy: true },
      }),
    ),
  );
  expect(made.status).toBe(201);
  const orderNo = made.body.order["orderNo"] as string;
  if (pay) {
    const start = (await json(await postPay(req(`/api/orders/${orderNo}/pay`, { action: "start", mobile: false, fromList: false }), ctx(orderNo)))).body.start as unknown as { pgOrderId: string; amount: number };
    const done = await json(await postPay(req(`/api/orders/${orderNo}/pay`, { action: "mock", pgOrderId: start.pgOrderId, amount: start.amount }), ctx(orderNo)));
    expect(done.body.state).toBe("paid");
  }
  jar.clear();
  return orderNo;
}
const orderOf = async (orderNo: string) => (await db.select().from(orders).where(eq(orders.orderNo, orderNo)))[0];
const requestsOf = async (orderId: number) => db.select().from(paymentRequests).where(eq(paymentRequests.orderId, orderId)).orderBy(paymentRequests.id);
const paymentsOf = async (orderId: number) => db.select().from(payments).where(eq(payments.orderId, orderId)).orderBy(payments.id);

/** 교환 배송비 등으로 더 받을 금액이 생긴 것처럼 만든다 (추가 배송비 = 미수금) */
async function owe(orderNo: string, fee: number) {
  const o = await orderOf(orderNo);
  await db.update(orders).set({ extraFee: fee, misu: fee - (o.receiptPrice - o.total - o.refundPrice) }).where(eq(orders.id, o.id));
}
/** 결제를 마쳤고 미수금 5,000원이 있는 주문 + 열린 요청 */
async function owing(fee = 5000, message = "교환 배송비입니다.") {
  const orderNo = await cardOrder();
  await owe(orderNo, fee);
  const { request } = await createPaymentRequest(ownerId, orderNo, message);
  return { orderNo, orderId: request.orderId, token: request.token, requestId: request.id };
}
const extra = async (token: string, body: unknown) => json(await postExtra(req(`/api/payment-requests/${token}`, body), tctx(token)));
type Start = { kind: string; pgOrderId: string; amount: number };

beforeAll(async () => {
  process.env.APP_SECRET = "app-secret-for-tests-0123456789abcdef";
  await migrateTestDb();
  await setPay(DEMO);
  await db.insert(categories).values({ id: "pay", name: "결제 테스트" });
  const [o] = await db.insert(adminUsers).values({ email: "owner@extra.test", name: "대표", passwordHash: "x", role: "owner" }).returning();
  ownerId = o.id;
});
afterAll(() => {
  delete process.env.APP_SECRET;
});
beforeEach(async () => {
  jar.clear();
  mail.mockClear();
  await setPay(DEMO);
});

describe("추가 결제 요청 만들기·취소", () => {
  it("결제 전 주문, 미수금이 없는 주문에는 만들 수 없다", async () => {
    const unpaid = await cardOrder(false);
    expect(await code(createPaymentRequest(ownerId, unpaid, ""))).toBe("NOT_PAID");
    const paid = await cardOrder();
    expect(await code(createPaymentRequest(ownerId, paid, ""))).toBe("NO_OUTSTANDING");
    expect(await requestsOf((await orderOf(paid)).id)).toHaveLength(0);
    expect(mail).not.toHaveBeenCalled();
  });

  it("관리자가 보내면 금액은 지금 미수금으로 정해지고, 메일을 보내고, 작업 기록이 남는다. 열린 요청은 하나뿐이다", async () => {
    const orderNo = await cardOrder();
    await owe(orderNo, 5000);
    await asAdmin(ownerId);
    // 화면이 금액을 같이 보내도 쓰지 않는다
    const made = await json(await postRequest(req(`/api/admin/orders/${orderNo}/payment-request`, { message: " 교환 배송비입니다. ", amount: 1 }), ctx(orderNo)));
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({ amount: 5000, mailed: true });
    const order = await orderOf(orderNo);
    const [r] = await requestsOf(order.id);
    expect(r).toMatchObject({ amount: 5000, message: "교환 배송비입니다.", status: "open", adminId: ownerId, receiptBefore: 23000 });
    expect(r.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(mail).toHaveBeenCalledWith(r.id);
    const logs = await db.select().from(adminLogs).where(and(eq(adminLogs.target, `order:${orderNo}`), eq(adminLogs.action, "order.payment_request")));
    expect(logs).toHaveLength(1);

    // 한 번 더 보내면 거절
    const again = await json(await postRequest(req(`/api/admin/orders/${orderNo}/payment-request`, { message: "" }), ctx(orderNo)));
    expect(again.status).toBe(409);
    expect(again.body.error["code"]).toBe("REQUEST_OPEN");
    expect(await requestsOf(order.id)).toHaveLength(1);

    // 취소하면 다시 보낼 수 있다. 취소한 요청은 내역에 남는다
    const cancelled = await json(await deleteRequest(req(`/api/admin/orders/${orderNo}/payment-request`, { id: r.id }, "DELETE"), ctx(orderNo)));
    expect(cancelled.status).toBe(200);
    expect((await requestsOf(order.id))[0]).toMatchObject({ status: "cancelled", closeNote: "관리자가 취소함" });
    expect(await code(cancelPaymentRequest(orderNo, r.id))).toBe("REQUEST_CLOSED");
    expect((await json(await postRequest(req(`/api/admin/orders/${orderNo}/payment-request`, { message: "" }), ctx(orderNo)))).status).toBe(201);
    const list = await listPaymentRequests(order.id);
    expect(list.map((x) => x.status)).toEqual(["open", "cancelled"]);
    expect(list[0].path).toBe(paymentRequestPath((await requestsOf(order.id))[1].token));
    expect(list[1].path).toBeNull();
  });

  it("로그인하지 않았으면 만들 수 없다", async () => {
    const orderNo = await cardOrder();
    await owe(orderNo, 5000);
    expect((await postRequest(req(`/api/admin/orders/${orderNo}/payment-request`, { message: "" }), ctx(orderNo))).status).toBe(401);
  });

  it("안내 메일에는 결제 링크와 금액이 들어가고, 닫힌 요청은 보내지 않는다", async () => {
    const { orderNo, requestId, token } = await owing();
    const m = await buildPaymentRequestMail(requestId);
    expect(m).toMatchObject({ to: "buyer@example.test", subject: `[추가 결제 안내] 주문번호 ${orderNo}` });
    expect(m!.html).toContain(`/order/extra/${token}`);
    expect(m!.text).toContain("5,000원");
    expect(m!.text).toContain("교환 배송비입니다.");
    expect(m!.html).not.toContain("세종대로");
    await cancelPaymentRequest(orderNo, requestId);
    expect(await buildPaymentRequestMail(requestId)).toBeNull();
  });
});

describe("토큰으로 여는 결제 화면", () => {
  it("주문번호·금액·안내만 내보낸다. 이름·연락처·주소는 없다. 모르는 토큰은 찾지 못한다", async () => {
    const { orderNo, token } = await owing();
    const view = await paymentRequestByToken(token);
    expect(view).toMatchObject({ orderNo, state: "open", amount: 5000, message: "교환 배송비입니다." });
    const dump = JSON.stringify(view);
    for (const secret of ["홍길동", "김받는", "01012345678", "01098765432", "세종대로", "04524", "buyer@example.test"]) expect(dump).not.toContain(secret);
    expect(Object.keys(view!).sort()).toEqual(["amount", "message", "orderBankAccount", "orderId", "orderNo", "requestId", "state"]);

    expect(await paymentRequestByToken("x".repeat(43))).toBeNull();
    expect(await paymentRequestByToken("short")).toBeNull();
    expect((await extra("y".repeat(43), { action: "start" })).status).toBe(404);
  });

  it("받는 금액은 요청 금액과 지금 미수금 가운데 작은 쪽이다", async () => {
    const { orderNo, token } = await owing(5000);
    // 미수금이 줄었다 → 줄어든 만큼만 받는다
    await owe(orderNo, 3000);
    expect((await paymentRequestByToken(token))!.amount).toBe(3000);
    const started = await extra(token, { action: "start" });
    expect(started.body.start as unknown as Start).toMatchObject({ kind: "mock", amount: 3000 });
    // 미수금이 늘어도 요청한 금액까지만 받는다
    await owe(orderNo, 9000);
    expect((await paymentRequestByToken(token))!.amount).toBe(5000);
    expect((await toOrderDetail(await orderOf(orderNo))).extraPayment).toMatchObject({ amount: 5000, href: `/order/extra/${token}` });
  });

  it("미수금이 0 이하가 되면 요청이 스스로 닫히고, 결제창을 열지 않는다", async () => {
    const { orderNo, orderId, token } = await owing();
    await owe(orderNo, 0);
    expect(await paymentRequestByToken(token)).toMatchObject({ state: "closed", amount: 0 });
    expect((await requestsOf(orderId))[0]).toMatchObject({ status: "cancelled", closeNote: "더 받을 금액이 없어 자동으로 닫힘" });
    expect((await extra(token, { action: "start" })).body.state).toBe("closed");
    expect(await db.select().from(paymentAttempts).where(eq(paymentAttempts.paymentRequestId, (await requestsOf(orderId))[0].id))).toHaveLength(0);
    expect((await toOrderDetail(await orderOf(orderNo))).extraPayment).toBeNull();
  });

  it("결제창을 열어 둔 사이 미수금이 없어지면 그 결제창으로는 승인되지 않는다", async () => {
    const { orderNo, orderId, token, requestId } = await owing();
    const start = (await extra(token, { action: "start" })).body.start as unknown as Start;
    await owe(orderNo, 0);
    const out = await extra(token, { action: "mock", pgOrderId: start.pgOrderId, amount: start.amount });
    expect(out.body.state).toBe("unpaid");
    expect(await paymentsOf(orderId)).toHaveLength(1);
    expect(await orderOf(orderNo)).toMatchObject({ receiptPrice: 23000 });
    expect((await requestsOf(orderId)).find((r) => r.id === requestId)!.status).toBe("cancelled");
  });
});

describe("데모 카드로 추가 결제", () => {
  it("승인되면 결제 기록이 한 줄 더 생기고, 미수금이 없어지고, 요청이 결제됨으로 닫힌다. 다시 보내도 한 번만 결제된다", async () => {
    const { orderNo, orderId, token, requestId } = await owing();
    const started = await extra(token, { action: "start" });
    expect(started.body.state).toBe("start");
    const start = started.body.start as unknown as Start;
    expect(start).toMatchObject({ kind: "mock", amount: 5000 });
    const [attempt] = await db.select().from(paymentAttempts).where(eq(paymentAttempts.pgOrderId, start.pgOrderId));
    expect(attempt).toMatchObject({ orderId, amount: 5000, status: "ready", paymentRequestId: requestId, provider: "mock" });

    const done = await extra(token, { action: "mock", pgOrderId: start.pgOrderId, amount: start.amount });
    expect(done.body.state).toBe("paid");
    const order = await orderOf(orderNo);
    expect(order).toMatchObject({ status: "paid", receiptPrice: 28000, misu: 0 });
    const pays = await paymentsOf(orderId);
    expect(pays.map((p) => p.amount)).toEqual([23000, 5000]);
    expect(pays[1]).toMatchObject({ provider: "mock", status: "DONE", paymentAttemptId: attempt.id, paymentKey: mockPaymentKey(start.pgOrderId) });
    expect((await requestsOf(orderId))[0]).toMatchObject({ status: "paid", paidAmount: 5000 });
    expect((await requestsOf(orderId))[0].paidAt).toBeInstanceOf(Date);
    const history = await db.select().from(orderStatusHistory).where(eq(orderStatusHistory.orderId, orderId));
    expect(history.some((h) => h.note?.includes("추가 결제 5,000원 승인"))).toBe(true);

    // 같은 승인 요청을 다시 보내도, 결제창을 다시 열려 해도 더 결제되지 않는다
    expect((await extra(token, { action: "mock", pgOrderId: start.pgOrderId, amount: start.amount })).body.state).toBe("paid");
    expect((await extra(token, { action: "start" })).body.state).toBe("paid");
    expect((await extra(token, { action: "check" })).body.state).toBe("paid");
    expect(await code(startExtraPayment(requestId, { origin: ORIGIN }).then((r) => (r.state === "closed" ? Promise.reject({ code: "CLOSED" }) : r)))).toBe("CLOSED");
    expect(await paymentsOf(orderId)).toHaveLength(2);
    expect((await orderOf(orderNo)).receiptPrice).toBe(28000);
    expect(await paymentRequestByToken(token)).toMatchObject({ state: "paid", amount: 5000 });
    expect((await toOrderDetail(order)).extraPayment).toBeNull();

    // 추가 결제도 주문에 반영된 결제다: 그 결제를 골라 환불하면 주문의 환불액이 는다
    const views = await listOrderPayments(orderId);
    expect(views.map((v) => v.applied)).toEqual([true, true]);
    expect(await refundPayment({ paymentId: pays[1].id, amount: 2000, reason: "일부 환불", idempotencyKey: `extra-refund-${orderNo}`, adminId: ownerId })).toMatchObject({ state: "done" });
    expect(await orderOf(orderNo)).toMatchObject({ refundPrice: 2000, receiptPrice: 28000 });
    expect(await code(refundPayment({ paymentId: pays[1].id, amount: 3001, reason: "한도 초과", idempotencyKey: `extra-refund-over-${orderNo}`, adminId: ownerId }))).toBe("REFUND_TOO_MUCH");
  });

  it("화면이 보낸 금액이 결제창 금액과 다르면 승인하지 않는다", async () => {
    const { orderNo, orderId, token } = await owing();
    const start = (await extra(token, { action: "start" })).body.start as unknown as Start;
    const out = await extra(token, { action: "mock", pgOrderId: start.pgOrderId, amount: 1 });
    expect(out.body.state).toBe("unpaid");
    expect(await paymentsOf(orderId)).toHaveLength(1);
    expect(await orderOf(orderNo)).toMatchObject({ receiptPrice: 23000 });
    expect((await requestsOf(orderId))[0].status).toBe("open");
    // 닫힌 결제창으로는 맞는 금액을 보내도 안 된다. 새로 열면 된다
    expect((await extra(token, { action: "mock", pgOrderId: start.pgOrderId, amount: 5000 })).body.state).toBe("unpaid");
    const next = (await extra(token, { action: "start" })).body.start as unknown as Start;
    expect((await extra(token, { action: "mock", pgOrderId: next.pgOrderId, amount: next.amount })).body.state).toBe("paid");
    expect(await paymentsOf(orderId)).toHaveLength(2);
  });

  it("다른 요청·다른 주문의 결제창 번호로는 승인 요청을 받지 않는다. 처음 결제 화면으로도 추가 결제를 승인할 수 없다", async () => {
    const a = await owing();
    const b = await owing();
    const startA = (await extra(a.token, { action: "start" })).body.start as unknown as Start;
    expect((await extra(b.token, { action: "mock", pgOrderId: startA.pgOrderId, amount: startA.amount })).status).toBe(400);
    expect(await paymentsOf(a.orderId)).toHaveLength(1);
    expect(await paymentsOf(b.orderId)).toHaveLength(1);
  });

  it("금액이 그 사이 바뀌면(미수금이 줄어듦) 앞서 연 결제창으로는 승인하지 않는다", async () => {
    const { orderNo, orderId, token } = await owing();
    const start = (await extra(token, { action: "start" })).body.start as unknown as Start;
    await owe(orderNo, 3000);
    expect(await confirmPayment({ provider: "mock", pgOrderId: start.pgOrderId, paymentKey: mockPaymentKey(start.pgOrderId), amount: start.amount })).toMatchObject({ state: "rejected", code: "AMOUNT_MISMATCH" });
    expect(await paymentsOf(orderId)).toHaveLength(1);
    const next = (await extra(token, { action: "start" })).body.start as unknown as Start;
    expect(next.amount).toBe(3000);
    expect((await extra(token, { action: "mock", pgOrderId: next.pgOrderId, amount: 3000 })).body.state).toBe("paid");
    expect(await orderOf(orderNo)).toMatchObject({ receiptPrice: 26000, misu: 0 });
    expect((await requestsOf(orderId))[0]).toMatchObject({ status: "paid", paidAmount: 3000 });
  });

  it("관리자가 요청을 취소하면 열어 둔 결제창도 닫힌다", async () => {
    const { orderNo, orderId, token, requestId } = await owing();
    const start = (await extra(token, { action: "start" })).body.start as unknown as Start;
    await cancelPaymentRequest(orderNo, requestId);
    expect((await extra(token, { action: "mock", pgOrderId: start.pgOrderId, amount: start.amount })).body.state).toBe("unpaid");
    expect((await extra(token, { action: "start" })).body.state).toBe("closed");
    expect(await paymentsOf(orderId)).toHaveLength(1);
    expect(await orderOf(orderNo)).toMatchObject({ receiptPrice: 23000 });
  });

  it("카드결제를 받지 않는 쇼핑몰에서는 결제창을 열지 않는다", async () => {
    const { token, requestId } = await owing();
    await setPay({ card: false, demoMode: false, bank: true, bankAccounts: [ACCOUNT] });
    expect((await extra(token, { action: "start" })).status).toBe(409);
    expect(await db.select().from(paymentAttempts).where(eq(paymentAttempts.paymentRequestId, requestId))).toHaveLength(0);
  });
});

describe("결제사 결제창으로 추가 결제 (돌아오는 주소)", () => {
  it("승인 주소로 돌아오면 추가 결제로 반영하고 추가 결제 화면으로 보낸다. 실패 주소도 그 화면으로 보낸다", async () => {
    const { orderNo, orderId, token, requestId } = await owing();
    await setPay({ card: true, demoMode: false, tossClientKey: "test_ck_abc" });
    process.env.TOSS_SECRET_KEY = "test_sk_from_env";
    // 바깥 결제사를 흉내 낸 공급자: 요청한 금액 그대로 승인한다
    const approved = new Map<string, PgPayment>();
    setProviderForTest("toss", {
      id: "toss",
      label: "토스페이먼츠",
      manual: false,
      async start(i) {
        return { ok: true, client: { kind: "mock", pgOrderId: i.pgOrderId, amount: i.amount } };
      },
      async confirm(i) {
        const p: PgPayment = { paymentKey: i.paymentKey, pgOrderId: i.pgOrderId, totalAmount: i.amount, balanceAmount: i.amount, status: "done", method: "카드", approvedAt: new Date(), cancels: [], raw: { fake: true } };
        approved.set(i.pgOrderId, p);
        return { ok: true, payment: p };
      },
      async lookup(pgOrderId) {
        return { ok: true, payment: approved.get(pgOrderId) ?? null };
      },
      async cancel() {
        return { ok: true, transactionKey: "tx_1", canceledAt: new Date() };
      },
    });
    try {
      const started = await startExtraPayment(requestId, { origin: ORIGIN });
      if (started.state !== "start" || started.client.kind !== "mock") throw new Error("결제창 값이 아님");
      const { pgOrderId } = started.client;
      const failed = await tossFail(req(`/api/payments/toss/fail?code=PAY_PROCESS_CANCELED&orderId=${pgOrderId}`));
      expect(new URL(failed.headers.get("location")!).pathname + new URL(failed.headers.get("location")!).search).toBe(`/order/extra/${token}?retry=1&pg=canceled`);
      // 주소의 금액을 고쳐 보내면 승인하지 않는다
      const forged = await tossSuccess(req(`/api/payments/toss/success?paymentKey=pk_1&orderId=${pgOrderId}&amount=100`));
      expect(new URL(forged.headers.get("location")!).search).toBe("?retry=1&pg=amount");
      expect(await paymentsOf(orderId)).toHaveLength(1);

      const again = await startExtraPayment(requestId, { origin: ORIGIN });
      if (again.state !== "start" || again.client.kind !== "mock") throw new Error("결제창 값이 아님");
      const ok = await tossSuccess(req(`/api/payments/toss/success?paymentKey=pk_2&orderId=${again.client.pgOrderId}&amount=5000`));
      expect(new URL(ok.headers.get("location")!).pathname).toBe(`/order/extra/${token}`);
      expect(await orderOf(orderNo)).toMatchObject({ receiptPrice: 28000, misu: 0 });
      expect((await paymentsOf(orderId)).map((p) => [p.provider, p.amount])).toEqual([
        ["mock", 23000],
        ["toss", 5000],
      ]);
      expect(await paymentRequestByToken(token)).toMatchObject({ state: "paid" });
    } finally {
      setProviderForTest("toss", null);
      delete process.env.TOSS_SECRET_KEY;
    }
  });
});

describe("무통장으로 추가 결제", () => {
  it("관리자가 결제상세에서 받은 금액을 올리면 요청이 결제됨으로 닫힌다. 직접 받은 금액만큼만 환불액을 손으로 적을 수 있다", async () => {
    const { orderNo, orderId, token } = await owing();
    await asAdmin(ownerId);
    const receipt = (receiptPrice: number, refundPrice: number) =>
      patchOrder(req(`/api/admin/orders/${orderNo}`, { action: "receipt", depositorName: "홍길동", receiptPrice, paidAt: null, refundPrice, carrier: "", trackingNo: "", shippedAt: null }, "PATCH"), ctx(orderNo));
    expect((await receipt(28000, 0)).status).toBe(200);
    expect(await orderOf(orderNo)).toMatchObject({ receiptPrice: 28000, misu: 0 });
    expect(await paymentRequestByToken(token)).toMatchObject({ state: "paid", amount: 5000 });
    expect((await requestsOf(orderId))[0]).toMatchObject({ status: "paid", paidAmount: 5000 });
    // 결제 기록은 카드 한 줄 그대로 (무통장으로 받은 5,000원은 받은 금액에만 있다)
    expect(await paymentsOf(orderId)).toHaveLength(1);

    // 카드 23,000원 + 직접 받은 5,000원: 환불액은 직접 받은 5,000원까지만 손으로 적는다
    expect((await receipt(28000, 5001)).status).toBe(400);
    expect((await receipt(28000, 5000)).status).toBe(200);
    expect(await orderOf(orderNo)).toMatchObject({ refundPrice: 5000 });
  });

  it("카드로만 받은 주문의 환불액은 여전히 손으로 고칠 수 없다", async () => {
    const orderNo = await cardOrder();
    await asAdmin(ownerId);
    const res = await patchOrder(req(`/api/admin/orders/${orderNo}`, { action: "receipt", depositorName: "", receiptPrice: 23000, paidAt: null, refundPrice: 3000, carrier: "", trackingNo: "", shippedAt: null }, "PATCH"), ctx(orderNo));
    expect(res.status).toBe(400);
    expect((await orderOf(orderNo)).refundPrice).toBe(0);
  });
});
