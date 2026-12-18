// 주문서·결제·내 주문 확인 (실제 라우트 핸들러를 메모리 DB 위에서 부른다):
// 비회원 주문 설정 · 통관부호 설정 · 결제 전 고객 취소와 장바구니 복원 · 주문조회 인증 · 주문 내역에 남는 취소 주문 · 부분 출고 상세.
import { eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (k: string) => (jar.has(k) ? { value: jar.get(k)! } : undefined), has: (k: string) => jar.has(k), set: (k: string, v: string) => void jar.set(k, v), delete: (k: string) => void jar.delete(k) }),
  headers: async () => new Headers(),
}));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), connection: async () => {}, after: (fn: () => unknown) => void fn }));
vi.mock("@/lib/server/meta-purchase", () => ({ queuePurchaseEvent: vi.fn(), purchased: () => true }));
vi.mock("@/lib/server/mail/order-mails", async (orig) => ({ ...(await orig<typeof import("./mail/order-mails")>()), queueOrderMail: vi.fn() }));
// 화면 조각을 글자로 그려 볼 때: 링크는 <a> 로, 브라우저 전용 훅은 빈 값으로
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: unknown }) => createElement("a", { href }, children as never) }));
vi.mock("next/navigation", async (orig) => ({ ...(await orig<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {}, replace() {}, push() {} }) }));

import CheckoutPage from "@/app/(shop)/checkout/page";
import { GET as getOption } from "@/app/api/orders/[orderNo]/option/route";
import { POST as postPay } from "@/app/api/orders/[orderNo]/pay/route";
import { POST as postLookup } from "@/app/api/orders/lookup/route";
import { POST as postOrder } from "@/app/api/orders/route";
import { OrderDetailView } from "@/components/shop/OrderDetailView";
import { COOKIES } from "@/lib/app-keys";
import type { OrderDetail } from "@/lib/shop-types";
import { db, schema } from "@/lib/db";
import { migrateTestDb } from "@/test/db";
import type { Admin } from "./admin/auth";
import { bulkOrderAction } from "./admin/orders";
import { startSession } from "./customer/auth";
import { CUSTOMER_ORDER_PAGE_SIZE, listCustomerOrders, orderPageOf, pageCustomerOrders, UNPAID_CANCEL_PREVIEW } from "./customer/orders";
import { toOrderDetail } from "./orders";
import { DEFAULT_SETTINGS, type ShopSettings } from "./settings";
import { availableStock } from "./stock";

const { orders, orderItems, categories, products, productVariants, customers, carts, cartItems, adminUsers, shopSettings } = schema;

const HOST = "shop.test";
const ACCOUNT = "테스트은행 123-456-7890 상점";
let seq = 0;
let owner: Admin;

const req = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  new NextRequest(`https://${HOST}${path}`, {
    method: "POST",
    // 주문 생성은 IP 당 건수 제한이 있어 요청마다 다른 주소를 쓴다
    headers: { host: HOST, origin: `https://${HOST}`, "content-type": "application/json", "x-forwarded-for": `203.0.113.${(++seq % 250) + 1}`, ...headers },
    body: JSON.stringify(body),
  });
const json = async (res: Response) => ({ status: res.status, body: (await res.json()) as Record<string, never> });
const payCtx = (orderNo: string) => ({ params: Promise.resolve({ orderNo }) });

async function setSettings(over: { checkout?: Partial<ShopSettings["checkout"]>; pay?: ShopSettings["pay"] }) {
  const data = {
    ...DEFAULT_SETTINGS,
    shopName: "테스트 상점",
    // 카드결제는 데모 결제로 연다 (결제 키 없이 주문 → 결제 화면까지 간다)
    pay: { ...DEFAULT_SETTINGS.pay, card: true, demoMode: true, bank: true, bankAccounts: [ACCOUNT] },
    shipping: { ...DEFAULT_SETTINGS.shipping, baseFee: 3000, freeThreshold: 50000 },
    ...over,
    // 고르지 않은 주문서 항목은 기본값
    checkout: { ...DEFAULT_SETTINGS.checkout, ...over.checkout },
  };
  await db.insert(shopSettings).values({ id: 1, data }).onConflictDoUpdate({ target: shopSettings.id, set: { data } });
}

async function makeVariant(stock = 5, price = 20000) {
  seq += 1;
  const [p] = await db.insert(products).values({ name: `상품 ${seq}`, price, status: "active", categoryId: "test" }).returning();
  const [v] = await db.insert(productVariants).values({ productId: p.id, optionName: "기본", stock, sort: 0 }).returning();
  return v;
}

async function makeCustomer() {
  seq += 1;
  const [c] = await db
    .insert(customers)
    .values({ email: `c${seq}@example.test`, passwordHash: "x", name: `고객${seq}`, phone: `0102222${String(seq).padStart(4, "0")}`, termsAgreedAt: new Date(), privacyAgreedAt: new Date() })
    .returning();
  return c;
}

/** 새 브라우저: 쿠키를 비우고 장바구니에 담는다 (회원이면 회원 장바구니) */
async function browserWithCart(lines: [number, number][], customerId: number | null = null) {
  jar.clear();
  if (customerId) await startSession(customerId);
  // 회원 장바구니는 회원마다 하나다
  const mine = customerId ? (await db.select().from(carts).where(eq(carts.customerId, customerId)))[0] : undefined;
  const cart = mine ?? (await db.insert(carts).values({ customerId }).returning())[0];
  await db.insert(cartItems).values(lines.map(([variantId, quantity]) => ({ cartId: cart.id, variantId, quantity })));
  jar.set(COOKIES.cart, cart.id);
  return cart.id;
}

const orderBody = (over: Record<string, unknown> = {}) => ({
  orderer: { name: "홍길동", phone: "010-1234-5678", email: "buyer@example.test" },
  shipping: { name: "홍길동", phone: "010-1234-5678", zipcode: "04524", address1: "서울 중구 세종대로 110", address2: "1층" },
  paymentMethod: "bank",
  bankAccount: ACCOUNT,
  // 주문서의 필수 체크 (구매 동의 + 비회원 개인정보 수집·이용 동의)
  agree: { purchase: true, privacy: true },
  ...over,
});

const placeOrder = async (over: Record<string, unknown> = {}) => json(await postOrder(req("/api/orders", orderBody(over))));
const orderOf = async (orderNo: string) => (await db.select().from(orders).where(eq(orders.orderNo, orderNo)))[0];
const availOf = async (variantId: number) => (await availableStock(db, [variantId])).get(variantId);
const cartOf = async (cartId: string) => db.select().from(cartItems).where(eq(cartItems.cartId, cartId));

beforeAll(async () => {
  await migrateTestDb();
  await setSettings({});
  await db.insert(categories).values({ id: "test", name: "테스트 분류" });
  const [o] = await db.insert(adminUsers).values({ email: "owner@example.test", name: "대표", passwordHash: "x", role: "owner" }).returning();
  owner = { id: o.id, email: o.email, name: o.name, role: "owner", permissions: {} };
});

beforeEach(async () => {
  jar.clear();
  await setSettings({});
});

/**
 * 주문서 화면(서버 컴포넌트)을 그려 본다. 로그인 화면으로 보내면 그 주소를, 주문서를 그리면 주문서에 넘긴 값을 돌려준다.
 * 화면은 <Suspense> 안의 비동기 컴포넌트 하나가 판정하므로 그 컴포넌트를 꺼내 직접 부른다.
 */
async function openCheckout(query: Record<string, string>) {
  type El = { type: unknown; props: { children?: unknown } & Record<string, unknown> };
  const props = { params: Promise.resolve({}), searchParams: Promise.resolve(query) };
  const find = (node: unknown): El | null => {
    if (!node || typeof node !== "object") return null;
    if (Array.isArray(node)) return node.map(find).find(Boolean) ?? null;
    const el = node as El;
    if (typeof el.type === "function" && el.type.constructor.name === "AsyncFunction") return el;
    return find(el.props?.children);
  };
  const inner = find(CheckoutPage(props as never));
  if (!inner) throw new Error("주문서 화면에서 판정 컴포넌트를 찾지 못했다");
  try {
    const out = (await (inner.type as (p: unknown) => Promise<El>)(inner.props)) as El;
    return { redirect: null, props: out.props };
  } catch (e) {
    const digest = (e as { digest?: string }).digest ?? "";
    if (!digest.startsWith("NEXT_REDIRECT")) throw e;
    return { redirect: digest.split(";")[2], props: null };
  }
}

describe("주문서 화면의 비회원 판정", () => {
  it("login_first(기본): 비회원은 바로구매·장바구니 어느 쪽으로 와도(/checkout) 같은 로그인 화면으로, '비회원으로 주문하기'(guest=1)면 주문서로", async () => {
    expect(await openCheckout({})).toMatchObject({ redirect: "/login?next=%2Fcheckout" });
    const guest = await openCheckout({ guest: "1" });
    expect(guest.redirect).toBeNull();
    expect(guest.props).toMatchObject({ guest: true, customsCode: "off", methods: ["card", "bank"] });
  });

  it("members_only: guest=1 을 직접 쳐도 로그인 화면으로 간다. 회원은 들어온다", async () => {
    await setSettings({ checkout: { guestOrder: "members_only", customsCode: "required" } });
    expect(await openCheckout({ guest: "1" })).toMatchObject({ redirect: "/login?next=%2Fcheckout" });
    await startSession((await makeCustomer()).id);
    expect((await openCheckout({})).props).toMatchObject({ guest: false, customsCode: "required" });
  });

  it("allow: 비회원도 로그인 화면 없이 주문서로", async () => {
    await setSettings({ checkout: { guestOrder: "allow", customsCode: "optional" } });
    expect((await openCheckout({})).props).toMatchObject({ guest: true, customsCode: "optional" });
  });
});

describe("비회원 주문 설정", () => {
  it("기본(login_first)·allow: 비회원 주문이 접수된다", async () => {
    const v = await makeVariant();
    await browserWithCart([[v.id, 1]]);
    const first = await placeOrder();
    expect(first.status).toBe(201);
    expect((await orderOf(first.body.order["orderNo"])).customerId).toBeNull();

    await setSettings({ checkout: { guestOrder: "allow", customsCode: "off" } });
    await browserWithCart([[v.id, 1]]);
    expect((await placeOrder()).status).toBe(201);
  });

  it("members_only: 주문서 화면을 거치지 않고 직접 부른 비회원 주문도 401 로 막고, 주문·재고는 그대로다", async () => {
    await setSettings({ checkout: { guestOrder: "members_only", customsCode: "off" } });
    const v = await makeVariant(3);
    const cartId = await browserWithCart([[v.id, 2]]);
    const res = await placeOrder();
    expect(res).toMatchObject({ status: 401, body: { error: { code: "LOGIN_REQUIRED" } } });
    expect(await cartOf(cartId)).toHaveLength(1);
    expect(await availOf(v.id)).toBe(3);

    const member = await makeCustomer();
    await browserWithCart([[v.id, 2]], member.id);
    const ok = await placeOrder();
    expect(ok.status).toBe(201);
    expect((await orderOf(ok.body.order["orderNo"])).customerId).toBe(member.id);
  });

  it("구매 동의 체크가 없으면 주문을 만들지 않는다 (400 CONSENT_REQUIRED)", async () => {
    const v = await makeVariant();
    await browserWithCart([[v.id, 1]]);
    const before = (await db.select().from(orders)).length;
    for (const agree of [undefined, {}, { purchase: false, privacy: true }]) {
      const res = await placeOrder({ agree });
      expect(res.status).toBe(400);
      expect(res.body["error"]["code"]).toBe("CONSENT_REQUIRED");
      expect(res.body["error"]["details"]).toEqual({ field: "purchase" });
    }
    expect(await db.select().from(orders)).toHaveLength(before);
    expect((await placeOrder()).status).toBe(201);
  });

  it("비회원은 개인정보 수집·이용 동의도 있어야 한다. 회원은 구매 동의만으로 주문된다", async () => {
    const v = await makeVariant();
    await browserWithCart([[v.id, 1]]);
    const guest = await placeOrder({ agree: { purchase: true } });
    expect(guest.status).toBe(400);
    expect(guest.body["error"]).toMatchObject({ code: "CONSENT_REQUIRED", details: { field: "privacy" } });
    expect((await placeOrder({ agree: { purchase: true, privacy: true } })).status).toBe(201);

    const member = await makeCustomer();
    await browserWithCart([[v.id, 1]], member.id);
    expect((await placeOrder({ agree: { purchase: true } })).status).toBe(201);
  });

  it("다른 사이트에서 보낸 주문 요청은 403", async () => {
    const v = await makeVariant();
    await browserWithCart([[v.id, 1]]);
    expect((await postOrder(req("/api/orders", orderBody(), { origin: "https://evil.test" }))).status).toBe(403);
  });
});

describe("통관부호 설정", () => {
  it("끔: 보내온 값을 저장하지 않는다", async () => {
    const v = await makeVariant();
    await browserWithCart([[v.id, 1]]);
    const res = await placeOrder({ customsCode: "P123456789012" });
    expect(res.status).toBe(201);
    expect((await orderOf(res.body.order["orderNo"])).customsCode).toBe("");
  });

  it("필수: 비어 있으면 그 칸의 오류로 400, 적으면 저장된다. 형식이 틀리면 어느 설정에서도 400", async () => {
    await setSettings({ checkout: { guestOrder: "login_first", customsCode: "required" } });
    const v = await makeVariant();
    const cartId = await browserWithCart([[v.id, 1]]);
    const empty = await placeOrder();
    expect(empty).toMatchObject({ status: 400, body: { error: { code: "VALIDATION_ERROR", details: [{ path: ["customsCode"] }] } } });
    expect(await cartOf(cartId)).toHaveLength(1);
    const bad = await placeOrder({ customsCode: "P12" });
    expect(bad).toMatchObject({ status: 400, body: { error: { code: "VALIDATION_ERROR" } } });
    const ok = await placeOrder({ customsCode: "p123456789012" });
    expect(ok.status).toBe(201);
    expect((await orderOf(ok.body.order["orderNo"])).customsCode).toBe("P123456789012");
  });
});

describe("결제 전 고객 취소", () => {
  it("입금 전 무통장 주문을 취소하면 상품이 장바구니로 돌아오고 잡아 둔 재고가 풀린다", async () => {
    const v = await makeVariant(4);
    const cartId = await browserWithCart([[v.id, 3]]);
    const { body } = await placeOrder();
    const orderNo = body.order["orderNo"] as string;
    expect(await cartOf(cartId)).toHaveLength(0);
    expect(await availOf(v.id)).toBe(1);

    const res = await json(await postPay(req(`/api/orders/${orderNo}/pay`, { action: "cancel" }), payCtx(orderNo)));
    expect(res).toEqual({ status: 200, body: { state: "cancelled" } });
    expect((await orderOf(orderNo)).status).toBe("cancelled");
    expect(await cartOf(cartId)).toMatchObject([{ variantId: v.id, quantity: 3 }]);
    expect(await availOf(v.id)).toBe(4);

    // 두 번 눌러도 장바구니에 두 번 담기지 않는다
    expect((await json(await postPay(req(`/api/orders/${orderNo}/pay`, { action: "cancel" }), payCtx(orderNo)))).body).toEqual({ state: "closed" });
    expect(await cartOf(cartId)).toMatchObject([{ quantity: 3 }]);
  });

  it("주문한 브라우저가 아니면 취소할 수 없다 (주문이 있는지도 알려 주지 않는다)", async () => {
    const v = await makeVariant();
    await browserWithCart([[v.id, 1]]);
    const { body } = await placeOrder();
    const orderNo = body.order["orderNo"] as string;
    jar.clear();
    expect((await postPay(req(`/api/orders/${orderNo}/pay`, { action: "cancel" }), payCtx(orderNo))).status).toBe(404);
    expect((await postPay(req("/api/orders/nope'--/pay", { action: "cancel" }), payCtx("nope'--"))).status).toBe(404);
    expect((await orderOf(orderNo)).status).toBe("pending_payment");
  });

  it("입금이 확인된 주문은 고객이 취소할 수 없다", async () => {
    const v = await makeVariant();
    await browserWithCart([[v.id, 1]]);
    const { body } = await placeOrder();
    const orderNo = body.order["orderNo"] as string;
    expect(await bulkOrderAction(owner, { to: "paid", orderNos: [orderNo], thenPrepare: false })).toEqual({ done: 1, failed: [] });
    const res = await json(await postPay(req(`/api/orders/${orderNo}/pay`, { action: "cancel" }), payCtx(orderNo)));
    expect(res).toMatchObject({ status: 409, body: { error: { code: "ALREADY_PAID" } } });
    expect((await orderOf(orderNo)).status).toBe("paid");
  });

  it("결제 전에 취소한 주문도 회원 주문 내역에 남고 '결제 전 취소'로 구분된다", async () => {
    const member = await makeCustomer();
    const v = await makeVariant();
    await browserWithCart([[v.id, 1]], member.id);
    const kept = (await placeOrder()).body.order["orderNo"] as string;
    await browserWithCart([[v.id, 1]], member.id);
    const cancelled = (await placeOrder()).body.order["orderNo"] as string;
    expect((await postPay(req(`/api/orders/${cancelled}/pay`, { action: "cancel" }), payCtx(cancelled))).status).toBe(200);

    const list = await listCustomerOrders(member.id);
    expect(list.map((o) => [o.orderNo, o.unpaidCancel]).sort()).toEqual([[kept, false], [cancelled, true]].sort());
    // 내부 값(취소 사유·결제 확인 사유)은 화면으로 내려가지 않는다
    expect(Object.keys(list[0])).not.toContain("cancelReason");
    expect(Object.keys(list[0])).not.toContain("payIssue");
  });

  it("회원 주문 내역은 쪽으로 나눠 끝까지 볼 수 있다: 100건이 넘어도 빠지는 주문이 없고, 결제 전 취소는 따로 센다", async () => {
    const member = await makeCustomer();
    const other = await makeCustomer();
    const base = { ordererName: "홍길동", ordererPhone: "01012345678", recipientName: "홍길동", recipientPhone: "01012345678", zipcode: "04524", address1: "서울", subtotal: 10000, shippingFee: 0, total: 10000, expiresAt: new Date() };
    const at = (i: number) => new Date(Date.UTC(2026, 0, 1) + i * 60_000);
    const TOTAL = 105;
    const CANCELLED = 7;
    await db.insert(orders).values([
      // 정상 주문 105건 (번호가 클수록 최근). 앞의 3건은 배송 진행 중
      ...Array.from({ length: TOTAL }, (_, i) => ({ ...base, orderNo: `PG${member.id}-${String(i).padStart(3, "0")}`, customerId: member.id, status: i < 3 ? ("shipped" as const) : ("delivered" as const), createdAt: at(i) })),
      // 결제 전 취소 7건, 결제 뒤 관리자 취소 1건(주 목록에 남는다)
      ...Array.from({ length: CANCELLED }, (_, i) => ({ ...base, orderNo: `PGC${member.id}-${i}`, customerId: member.id, status: "cancelled" as const, cancelReason: "고객 결제 전 취소 (장바구니로 되돌림)", createdAt: at(200 + i) })),
      { ...base, orderNo: `PGA${member.id}`, customerId: member.id, status: "cancelled" as const, cancelReason: "관리자 취소", createdAt: at(300) },
      // 다른 회원의 주문은 섞이지 않는다
      { ...base, orderNo: `PGO${other.id}`, customerId: other.id, status: "paid" as const, createdAt: at(400) },
    ]);

    const first = await pageCustomerOrders(member.id);
    expect(first).toMatchObject({ view: "main", page: 1, pages: Math.ceil((TOTAL + 1) / CUSTOMER_ORDER_PAGE_SIZE), total: TOTAL + 1, counts: { all: TOTAL + CANCELLED + 1, active: 3, unpaidCancel: CANCELLED } });
    expect(first.orders).toHaveLength(CUSTOMER_ORDER_PAGE_SIZE);
    expect(first.orders[0].orderNo).toBe(`PGA${member.id}`);
    expect(first.orders.every((o) => !o.unpaidCancel)).toBe(true);
    // 첫 쪽에는 최근 결제 전 취소 몇 건을 함께 준다
    expect(first.unpaidPreview.map((o) => o.orderNo)).toEqual(Array.from({ length: UNPAID_CANCEL_PREVIEW }, (_, i) => `PGC${member.id}-${CANCELLED - 1 - i}`));
    expect(Object.keys(first.orders[0])).not.toContain("cancelReason");

    // 모든 쪽을 넘기면 주문이 하나도 빠지거나 겹치지 않는다 (예전에는 100건에서 끊겼다)
    const seen: string[] = [];
    for (let p = 1; p <= first.pages; p++) {
      const r = await pageCustomerOrders(member.id, { page: p });
      seen.push(...r.orders.map((o) => o.orderNo));
      expect(r.unpaidPreview.length > 0).toBe(p === 1);
    }
    expect(seen).toHaveLength(TOTAL + 1);
    expect(new Set(seen).size).toBe(TOTAL + 1);
    expect(seen.at(-1)).toBe(`PG${member.id}-000`);

    // 결제 전 취소만 보기, 범위를 넘는 쪽 번호는 마지막 쪽
    const cancelled = await pageCustomerOrders(member.id, { view: "unpaidCancel", page: 99 });
    expect(cancelled).toMatchObject({ view: "unpaidCancel", page: 1, pages: 1, total: CANCELLED, unpaidPreview: [] });
    expect(cancelled.orders.every((o) => o.unpaidCancel)).toBe(true);
    expect((await pageCustomerOrders(member.id, { page: 99 })).page).toBe(first.pages);

    // 주문이 없는 회원
    expect(await pageCustomerOrders((await makeCustomer()).id)).toMatchObject({ page: 1, pages: 1, total: 0, orders: [], unpaidPreview: [], counts: { all: 0, active: 0, unpaidCancel: 0 } });
    // 관리자 회원 상세가 쓰는 목록은 그대로 최근 100건
    expect(await listCustomerOrders(member.id)).toHaveLength(100);
    expect([orderPageOf("3"), orderPageOf("0"), orderPageOf("x"), orderPageOf(undefined), orderPageOf(["2"]), orderPageOf("1.5")]).toEqual([3, 1, 1, 1, 1, 1]);
  });
});

describe("비회원 주문조회와 카드 결제 화면", () => {
  it("비회원 카드 주문: 조회에 성공한 다른 브라우저는 결제 화면 API 를 쓸 수 있고, 조회하지 않은 브라우저는 404", async () => {
    const v = await makeVariant();
    await browserWithCart([[v.id, 1]]);
    const { status, body } = await placeOrder({ paymentMethod: "card", bankAccount: undefined });
    expect(status).toBe(201);
    const orderNo = body.order["orderNo"] as string;

    jar.clear(); // 다른 기기
    expect((await postPay(req(`/api/orders/${orderNo}/pay`, { action: "confirm" }), payCtx(orderNo))).status).toBe(404);
    const wrong = await postLookup(req("/api/orders/lookup", { orderNo, phone: "010-0000-0000" }));
    expect(wrong.status).toBe(404);
    expect(jar.has(COOKIES.orderAccess)).toBe(false);

    const found = await json(await postLookup(req("/api/orders/lookup", { orderNo, phone: "01012345678" })));
    expect(found.status).toBe(200);
    expect(found.body.order["payable"]).toBe(true);
    expect(found.body["canCancel"]).toBe(true);
    expect(jar.has(COOKIES.orderAccess)).toBe(true);
    expect(await json(await postPay(req(`/api/orders/${orderNo}/pay`, { action: "confirm" }), payCtx(orderNo)))).toEqual({ status: 200, body: { state: "unpaid" } });
  });

  it("회원 카드 주문을 로그인 없이 조회하면 결제 버튼은 보이지만(결제 화면이 로그인으로 보낸다) 결제 권한은 생기지 않는다", async () => {
    const member = await makeCustomer();
    const v = await makeVariant();
    await browserWithCart([[v.id, 1]], member.id);
    const orderNo = (await placeOrder({ paymentMethod: "card", bankAccount: undefined })).body.order["orderNo"] as string;

    jar.clear(); // 로그아웃한 다른 기기
    const found = await json(await postLookup(req("/api/orders/lookup", { orderNo, phone: "010-1234-5678" })));
    expect(found.status).toBe(200);
    expect(found.body.order["payable"]).toBe(true);
    // 취소 권한도 생기지 않으므로 취소 버튼은 보이지 않는다
    expect(found.body["canCancel"]).toBe(false);
    expect(jar.has(COOKIES.orderAccess)).toBe(false);
    expect((await postPay(req(`/api/orders/${orderNo}/pay`, { action: "confirm" }), payCtx(orderNo))).status).toBe(404);

    await startSession(member.id);
    expect((await postPay(req(`/api/orders/${orderNo}/pay`, { action: "confirm" }), payCtx(orderNo))).status).toBe(200);
    // 로그인한 본인이 조회하면 취소 버튼이 보인다
    expect((await json(await postLookup(req("/api/orders/lookup", { orderNo, phone: "010-1234-5678" })))).body["canCancel"]).toBe(true);
  });

  it("비회원 무통장 주문: 다른 기기에서 조회한 뒤 결제 전 취소를 하면 주문이 취소되고 상품이 그 브라우저의 장바구니로 돌아온다", async () => {
    const v = await makeVariant();
    await browserWithCart([[v.id, 2]]);
    const orderNo = (await placeOrder()).body.order["orderNo"] as string;
    expect(await availOf(v.id)).toBe(3);

    jar.clear(); // 다른 기기
    expect((await postPay(req(`/api/orders/${orderNo}/pay`, { action: "cancel" }), payCtx(orderNo))).status).toBe(404);
    const found = await json(await postLookup(req("/api/orders/lookup", { orderNo, phone: "010-1234-5678" })));
    expect(found.body["canCancel"]).toBe(true);
    // 조회 화면이 그리는 주문 상세에 취소 버튼이 있다
    expect(renderToStaticMarkup(createElement(OrderDetailView, { order: found.body.order as unknown as OrderDetail, canCancel: true }))).toContain("주문 취소하고 장바구니로");
    expect(await json(await postPay(req(`/api/orders/${orderNo}/pay`, { action: "cancel" }), payCtx(orderNo)))).toEqual({ status: 200, body: { state: "cancelled" } });
    expect((await orderOf(orderNo)).status).toBe("cancelled");
    expect(await availOf(v.id)).toBe(5);
    const cartId = jar.get(COOKIES.cart);
    expect(cartId).toBeTruthy();
    expect((await cartOf(cartId!)).map((c) => [c.variantId, c.quantity])).toEqual([[v.id, 2]]);
  });
});

describe("부분 출고 주문의 상세 화면", () => {
  it("운송장 2개가 각각 어느 상품인지와 함께 보이고, 입금 전 주문에는 취소 버튼이 있다", async () => {
    const a = await makeVariant();
    const b = await makeVariant();
    await browserWithCart([
      [a.id, 1],
      [b.id, 1],
    ]);
    const orderNo = (await placeOrder()).body.order["orderNo"] as string;
    const before = renderToStaticMarkup(createElement(OrderDetailView, { order: await toOrderDetail(await orderOf(orderNo)), canCancel: true }));
    expect(before).toContain("주문 취소하고 장바구니로");
    expect(before).toContain("입금 안내");
    expect(before).not.toContain("배송 조회");

    expect(await bulkOrderAction(owner, { to: "paid", orderNos: [orderNo], thenPrepare: true })).toEqual({ done: 1, failed: [] });
    const items = await db.select().from(orderItems).where(eq(orderItems.orderId, (await orderOf(orderNo)).id)).orderBy(orderItems.id);
    const ship = (carrier: string, trackingNo: string, itemId: number) =>
      bulkOrderAction(owner, { to: "shipped", orderNos: [orderNo], thenPrepare: false, shipments: { [orderNo]: { carrier, trackingNo, itemIds: [itemId] } } });
    expect(await ship("CJ대한통운", "1111-2222-3333", items[0].id)).toEqual({ done: 1, failed: [] });
    const partial = await toOrderDetail(await orderOf(orderNo));
    expect(partial.partialShipped).toBe(true);
    expect(renderToStaticMarkup(createElement(OrderDetailView, { order: partial, canCancel: true }))).toContain("남은 상품은 준비 중입니다");

    expect(await ship("한진택배", "9999-8888-7777", items[1].id)).toEqual({ done: 1, failed: [] });
    const view = await toOrderDetail(await orderOf(orderNo));
    expect(view.shipments).toHaveLength(2);
    const html = renderToStaticMarkup(createElement(OrderDetailView, { order: view, canCancel: true }));
    expect(html).toContain("송장 1");
    expect(html).toContain("송장 2");
    expect(html).toContain("1111-2222-3333");
    expect(html).toContain("9999-8888-7777");
    expect(html).toContain(items[0].productName);
    expect(html).toContain(items[1].productName);
    expect(html.match(/배송조회/g)).toHaveLength(2);
    // 결제된 주문에는 고객 취소 버튼이 없다
    expect(html).not.toContain("주문 취소하고 장바구니로");
  });
});

describe("주문 상세의 옵션 변경 설정과 교환 금액", () => {
  /** 옵션이 둘인 상품을 무통장으로 주문하고 입금 확인까지 */
  async function paidOrderWithOptions() {
    const m = await makeVariant();
    await db.insert(productVariants).values({ productId: m.productId, optionName: "다른 옵션", stock: 5, sort: 1 });
    await browserWithCart([[m.id, 1]]);
    const orderNo = (await placeOrder()).body.order["orderNo"] as string;
    expect(await bulkOrderAction(owner, { to: "paid", orderNos: [orderNo], thenPrepare: false })).toEqual({ done: 1, failed: [] });
    const [item] = await db.select().from(orderItems).where(eq(orderItems.orderId, (await orderOf(orderNo)).id));
    return { orderNo, item };
  }
  const optionReq = (orderNo: string, itemId: number) => new NextRequest(`https://${HOST}/api/orders/${orderNo}/option?itemId=${itemId}`, { headers: { host: HOST } });

  it("고객 옵션 변경을 끈 상점(기본): 버튼이 없고, API 를 직접 불러도 409", async () => {
    const { orderNo, item } = await paidOrderWithOptions();
    const view = await toOrderDetail(await orderOf(orderNo));
    expect(view.customerOptionChange).toBe(false);
    expect(renderToStaticMarkup(createElement(OrderDetailView, { order: view }))).not.toContain("옵션 변경");
    const res = await json(await getOption(optionReq(orderNo, item.id), payCtx(orderNo)));
    expect(res.status).toBe(409);
    expect(res.body["error"]["code"]).toBe("OPTION_CHANGE_OFF");
  });

  it("고객 옵션 변경을 켠 상점: 배송 전 상품에 버튼이 보이고, 고를 옵션을 내려 준다", async () => {
    await setSettings({ checkout: { customerOptionChange: true } });
    const { orderNo, item } = await paidOrderWithOptions();
    const view = await toOrderDetail(await orderOf(orderNo));
    expect(renderToStaticMarkup(createElement(OrderDetailView, { order: view }))).toContain("옵션 변경");
    const res = await json(await getOption(optionReq(orderNo, item.id), payCtx(orderNo)));
    expect(res.status).toBe(200);
    expect((res.body["info"]["choices"] as unknown[]).length).toBe(2);
  });

  it("교환한 주문: 교환 상품 차액·교환 배송비·더 낼 금액(또는 돌려받을 금액)이 결제 금액 아래에 보인다", async () => {
    const { orderNo } = await paidOrderWithOptions();
    const view = await toOrderDetail(await orderOf(orderNo));
    const more = renderToStaticMarkup(createElement(OrderDetailView, { order: { ...view, exchange: { itemDiff: 2000, fee: 3000 }, misu: 5000 } }));
    expect(more).toContain("교환 상품 차액");
    expect(more).toContain("교환 배송비");
    expect(more).toContain("추가 결제할 금액");
    const back = renderToStaticMarkup(createElement(OrderDetailView, { order: { ...view, exchange: { itemDiff: -5000, fee: 0 }, misu: -5000 } }));
    expect(back).toContain("돌려받을 금액");
    expect(back).not.toContain("교환 배송비");
    expect(renderToStaticMarkup(createElement(OrderDetailView, { order: view }))).not.toContain("교환 상품 차액");
  });
});
