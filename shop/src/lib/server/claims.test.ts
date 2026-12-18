// 고객 취소·반품·교환 신청 확인: 신청 가능 조건 · 중복 신청 · 철회 · 승인(취소)·완료(반품)가 주문에 미치는 일 · 거절 · 본인 확인.
// 실제 SQL 을 메모리 PGlite 에서 돌린다 (재고·주문 상태는 DB 값으로 따지는 규칙이다).
import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/server/meta-purchase", () => ({ queuePurchaseEvent: vi.fn(), purchased: () => true }));
// 설정·혜택은 한 번만 읽는다 (연결이 하나뿐인 테스트 DB 에서 트랜잭션 안 조회가 멈추지 않게. src/test/memo.ts)
vi.mock("@/lib/server/settings", async (orig) => (await import("@/test/memo")).memoSettings(await orig()));
vi.mock("@/lib/server/benefits", async (orig) => (await import("@/test/memo")).memoBenefits(await orig()));
vi.mock("@/lib/server/mail/order-mails", async (orig) => ({ ...(await orig<typeof import("./mail/order-mails")>()), queueOrderMail: vi.fn() }));
// 신청 처리 메일은 '보내라고 했는지'만 본다. 내용은 buildClaimMail 을 직접 불러 확인한다
vi.mock("@/lib/server/mail/claim-mails", async (orig) => ({ ...(await orig<typeof import("./mail/claim-mails")>()), queueClaimMail: vi.fn() }));

import { claimableTypes } from "@/lib/claims";
import { db, schema } from "@/lib/db";
import { migrateTestDb } from "@/test/db";
import type { Admin } from "./admin/auth";
import { applyOrderAction, bulkOrderAction } from "./admin/orders";
import { getBenefitRules } from "./benefits";
import { claimActionSchema, claimCreateSchema, createClaim, handleClaim, listAdminClaims, listCustomerClaims, openClaimsOfOrder, orderClaimView, pendingClaimCount, withdrawClaim, type ClaimCreate } from "./claims";
import { AppError } from "./errors";
import { buildClaimMail, queueClaimMail } from "./mail/claim-mails";
import { createOrder, findOwnOrder, type OrderInput } from "./orders";
import { getSettings } from "./settings";
import { availableStock } from "./stock";

const { orders, orderItems, categories, products, productVariants, customers, carts, cartItems, adminUsers, shopSettings, claims, adminLogs } = schema;

const mail = vi.mocked(queueClaimMail);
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
      claims: { enabled: true, returnDays: 7 },
    },
  });
  await db.insert(categories).values({ id: "test", name: "테스트 분류" });
  const [o] = await db.insert(adminUsers).values({ email: "owner@example.test", name: "대표", passwordHash: "x", role: "owner" }).returning();
  await getSettings();
  await getBenefitRules();
  owner = { id: o.id, email: o.email, name: o.name, role: "owner", permissions: {} };
});

beforeEach(() => mail.mockClear());

async function makeProduct(name: string, price: number, stock: number) {
  const [p] = await db.insert(products).values({ name, price, status: "active", categoryId: "test" }).returning();
  const [v] = await db.insert(productVariants).values({ productId: p.id, optionName: "FREE", stock, sort: 0 }).returning();
  return v;
}

async function makeCustomer() {
  seq += 1;
  const [c] = await db
    .insert(customers)
    .values({ email: `c${seq}@example.test`, passwordHash: "x", name: `고객${seq}`, phone: `0101111${String(seq).padStart(4, "0")}`, termsAgreedAt: new Date(), privacyAgreedAt: new Date() })
    .returning();
  return c;
}

const orderInput = (): OrderInput => ({
  orderer: { name: "홍길동", phone: "010-1234-5678", email: "buyer@example.test" },
  shipping: { name: "홍길동", phone: "010-1234-5678", zipcode: "04524", address1: "서울 중구 세종대로 110", address2: "1층" },
  paymentMethod: "bank",
  bankAccount: ACCOUNT,
});

const orderOf = async (orderNo: string) => (await db.select().from(orders).where(eq(orders.orderNo, orderNo)))[0];
const itemsOf = async (orderId: number) => db.select().from(orderItems).where(eq(orderItems.orderId, orderId)).orderBy(orderItems.id);
const claimOf = async (id: number) => (await db.select().from(claims).where(eq(claims.id, id)))[0];
const stockOf = async (variantId: number) => (await db.select({ stock: productVariants.stock }).from(productVariants).where(eq(productVariants.id, variantId)))[0].stock;
const availOf = async (variantId: number) => (await availableStock(db, [variantId])).get(variantId);

type Stage = "pending" | "paid" | "shipped" | "delivered";

/** 상품 2개(2개·1개)를 주문해 원하는 단계까지 보낸다 */
async function order(stage: Stage, customerId?: number) {
  const a = await makeProduct(`티셔츠 ${++seq}`, 20000, 5);
  const b = await makeProduct(`바지 ${++seq}`, 30000, 5);
  const [cart] = await db.insert(carts).values({}).returning();
  await db.insert(cartItems).values([
    { cartId: cart.id, variantId: a.id, quantity: 2 },
    { cartId: cart.id, variantId: b.id, quantity: 1 },
  ]);
  const { orderNo } = await createOrder(cart.id, orderInput(), customerId ?? null);
  if (stage !== "pending") expect(await bulkOrderAction(owner, { to: "paid", orderNos: [orderNo], thenPrepare: true })).toEqual({ done: 1, failed: [] });
  if (stage === "shipped" || stage === "delivered") {
    expect(await bulkOrderAction(owner, { to: "shipped", orderNos: [orderNo], thenPrepare: false, shipments: { [orderNo]: { carrier: "CJ대한통운", trackingNo: `1234-${seq}` } } })).toEqual({ done: 1, failed: [] });
  }
  if (stage === "delivered") expect(await bulkOrderAction(owner, { to: "delivered", orderNos: [orderNo], thenPrepare: false })).toEqual({ done: 1, failed: [] });
  const o = await orderOf(orderNo);
  return { orderNo, order: o, items: await itemsOf(o.id), variants: [a, b], cartId: cart.id };
}

const claimInput = (over: Partial<ClaimCreate> & Pick<ClaimCreate, "type" | "items">): ClaimCreate => claimCreateSchema.parse({ reasonCode: "change_of_mind", reason: "사유", ...over });

const codeOf = async (p: Promise<unknown>) =>
  p.then(
    () => "OK",
    (e) => (e instanceof AppError ? e.code : `?${String(e)}`),
  );

describe("신청할 수 있는 상품", () => {
  it("상태별 신청 종류 (순수 규칙)", () => {
    const now = new Date("2026-12-20T00:00:00Z");
    const o = (status: string, deliveredAt: Date | null = null) => ({ status, deliveredAt, shippedAt: null });
    const i = (status: string, exchangeRole: string | null = null) => ({ status, exchangeRole, shippedAt: null });
    expect(claimableTypes(o("pending_payment"), i("pending_payment"), 7, now)).toEqual([]);
    expect(claimableTypes(o("paid"), i("paid"), 7, now)).toEqual(["cancel"]);
    expect(claimableTypes(o("preparing"), i("preparing"), 7, now)).toEqual(["cancel"]);
    expect(claimableTypes(o("shipped"), i("shipped"), 7, now)).toEqual(["return", "exchange"]);
    // 부분 출고: 먼저 나간 상품은 반품·교환, 남은 상품은 취소
    expect(claimableTypes(o("preparing"), i("shipped"), 7, now)).toEqual(["return", "exchange"]);
    expect(claimableTypes(o("delivered", new Date("2026-12-14T00:00:00Z")), i("delivered"), 7, now)).toEqual(["return", "exchange"]);
    // 배송 완료 후 7일이 지났다
    expect(claimableTypes(o("delivered", new Date("2026-12-12T23:00:00Z")), i("delivered"), 7, now)).toEqual([]);
    expect(claimableTypes(o("delivered", new Date("2026-12-12T23:00:00Z")), i("delivered"), 14, now)).toEqual(["return", "exchange"]);
    expect(claimableTypes(o("paid"), i("cancelled"), 7, now)).toEqual([]);
    expect(claimableTypes(o("cancelled"), i("cancelled"), 7, now)).toEqual([]);
    // 교환 전 줄은 신청할 수 없다
    expect(claimableTypes(o("shipped"), i("exchanged", "old"), 7, now)).toEqual([]);
  });

  it("결제 전 주문은 신청할 수 없다 (바로 취소하는 길이 따로 있다)", async () => {
    const { order: o, items } = await order("pending");
    expect((await orderClaimView(o, null)).items).toEqual([]);
    expect(await codeOf(createClaim(o, null, claimInput({ type: "cancel", items: [{ orderItemId: items[0].id, quantity: 1 }] })))).toBe("NOT_CLAIMABLE");
  });

  it("입금·준비 상품은 취소만, 나간 상품은 반품·교환만", async () => {
    const paid = await order("paid");
    expect((await orderClaimView(paid.order, null)).items.map((i) => i.types)).toEqual([["cancel"], ["cancel"]]);
    expect(await codeOf(createClaim(paid.order, null, claimInput({ type: "return", items: [{ orderItemId: paid.items[0].id, quantity: 1 }] })))).toBe("NOT_CLAIMABLE");

    const shipped = await order("shipped");
    expect((await orderClaimView(shipped.order, null)).items.map((i) => i.types)).toEqual([
      ["return", "exchange"],
      ["return", "exchange"],
    ]);
    expect(await codeOf(createClaim(shipped.order, null, claimInput({ type: "cancel", items: [{ orderItemId: shipped.items[0].id, quantity: 1 }] })))).toBe("NOT_CLAIMABLE");
    expect(await codeOf(createClaim(shipped.order, null, claimInput({ type: "return", items: [{ orderItemId: shipped.items[0].id, quantity: 1 }] })))).toBe("OK");
  });

  it("배송 완료 후 기간(7일)이 지나면 반품·교환 신청을 받지 않는다", async () => {
    const d = await order("delivered");
    expect((await orderClaimView(d.order, null)).items).toHaveLength(2);
    await db
      .update(orders)
      .set({ deliveredAt: new Date(Date.now() - 8 * 86_400_000) })
      .where(eq(orders.id, d.order.id));
    const late = await orderOf(d.orderNo);
    expect((await orderClaimView(late, null)).items).toEqual([]);
    expect(await codeOf(createClaim(late, null, claimInput({ type: "return", items: [{ orderItemId: d.items[0].id, quantity: 1 }] })))).toBe("NOT_CLAIMABLE");
  });

  it("수량·상품·사진·내용 검사", async () => {
    const a = await order("paid");
    const other = await order("paid");
    const line = (orderItemId: number, quantity: number) => ({ orderItemId, quantity });
    // 주문 수량보다 많이
    expect(await codeOf(createClaim(a.order, null, claimInput({ type: "cancel", items: [line(a.items[0].id, 3)] })))).toBe("BAD_REQUEST");
    // 다른 주문의 상품
    expect(await codeOf(createClaim(a.order, null, claimInput({ type: "cancel", items: [line(other.items[0].id, 1)] })))).toBe("BAD_REQUEST");
    // 같은 상품 두 번
    expect(await codeOf(createClaim(a.order, null, claimInput({ type: "cancel", items: [line(a.items[0].id, 1), line(a.items[0].id, 1)] })))).toBe("BAD_REQUEST");
    // 비회원은 사진을 붙일 수 없다 (사진 올리기는 회원 전용)
    const img = "/uploads/abc123-0123456789abcdefs.webp";
    expect(await codeOf(createClaim(a.order, null, claimInput({ type: "cancel", items: [line(a.items[0].id, 1)], images: [img] })))).toBe("BAD_REQUEST");
    // '기타'는 내용이 있어야 한다
    expect(await codeOf(createClaim(a.order, null, claimInput({ type: "cancel", reasonCode: "other", reason: "", items: [line(a.items[0].id, 1)] })))).toBe("BAD_REQUEST");
    // 모르는 사유 코드·남의 사진 주소·1000자 넘는 내용은 받지 않는다
    expect(claimCreateSchema.safeParse({ type: "cancel", reasonCode: "etc", items: [line(1, 1)] }).success).toBe(false);
    expect(claimCreateSchema.safeParse({ type: "cancel", reasonCode: "other", images: ["https://evil.example/x.png"], items: [line(1, 1)] }).success).toBe(false);
    expect(claimCreateSchema.safeParse({ type: "cancel", reasonCode: "other", reason: "가".repeat(1001), items: [line(1, 1)] }).success).toBe(false);
    expect(claimCreateSchema.safeParse({ type: "cancel", reasonCode: "other", images: Array(6).fill(img), items: [line(1, 1)] }).success).toBe(false);
    expect(await pendingClaimCountFor(a.order.id)).toBe(0);
  });
});

const pendingClaimCountFor = async (orderId: number) => (await openClaimsOfOrder(orderId)).length;

describe("중복 신청과 철회", () => {
  it("진행 중인 신청이 있는 상품은 다시 신청할 수 없고, 철회하면 다시 신청할 수 있다", async () => {
    const { order: o, items } = await order("paid");
    const first = await createClaim(o, null, claimInput({ type: "cancel", items: [{ orderItemId: items[0].id, quantity: 2 }] }));
    expect((await claimOf(first)).status).toBe("requested");
    // 같은 상품: 막힌다. 다른 상품: 된다
    expect(await codeOf(createClaim(o, null, claimInput({ type: "cancel", items: [{ orderItemId: items[0].id, quantity: 1 }] })))).toBe("CLAIM_OPEN");
    const view = await orderClaimView(o, null);
    expect(view.items.map((i) => i.id)).toEqual([items[1].id]);
    expect(view.claims.map((c) => [c.id, c.status])).toEqual([[first, "requested"]]);

    await withdrawClaim(o, first);
    expect((await claimOf(first)).status).toBe("withdrawn");
    // 철회한 신청은 다시 철회할 수 없고, 관리자도 처리할 수 없다
    expect(await codeOf(withdrawClaim(o, first))).toBe("CLAIM_HANDLED");
    expect(await codeOf(handleClaim(owner, first, claimActionSchema.parse({ action: "approve" })))).toBe("CLAIM_STATE");
    expect((await itemsOf(o.id)).map((i) => i.status)).toEqual(["preparing", "preparing"]);

    const again = await createClaim(o, null, claimInput({ type: "cancel", items: [{ orderItemId: items[0].id, quantity: 1 }] }));
    expect(again).not.toBe(first);
  });

  it("승인된 신청은 고객이 철회할 수 없다", async () => {
    const { order: o, items } = await order("shipped");
    const id = await createClaim(o, null, claimInput({ type: "return", items: [{ orderItemId: items[0].id, quantity: 2 }] }));
    await handleClaim(owner, id, claimActionSchema.parse({ action: "approve" }));
    expect(await codeOf(withdrawClaim(o, id))).toBe("CLAIM_HANDLED");
    expect((await claimOf(id)).status).toBe("approved");
    // 승인된 신청도 진행 중이다: 같은 상품에 새 신청을 받지 않는다
    expect(await codeOf(createClaim(o, null, claimInput({ type: "exchange", items: [{ orderItemId: items[0].id, quantity: 1 }] })))).toBe("CLAIM_OPEN");
  });
});

describe("관리자 처리", () => {
  it("취소 신청 승인: 그 상품이 취소되고 잡아 둔 재고가 풀린다 (주문 상세에서 취소한 것과 같다)", async () => {
    const { orderNo, order: o, items, variants } = await order("paid");
    expect(await availOf(variants[0].id)).toBe(3);
    const id = await createClaim(o, null, claimInput({ type: "cancel", items: [{ orderItemId: items[0].id, quantity: 2 }] }));
    expect(await pendingClaimCount()).toBeGreaterThan(0);

    const r = await handleClaim(owner, id, claimActionSchema.parse({ action: "approve", answer: "3일 안에 환불됩니다.", refundAmount: 40000 }));
    expect(r.status).toBe("approved");
    // 받은 돈 53,000 중 40,000원어치가 취소됐다: 돌려줄 돈이 생긴다 (환불은 주문 상세에서)
    expect(r.misu).toBeLessThan(0);

    const after = await itemsOf(o.id);
    expect(after.map((i) => i.status)).toEqual(["cancelled", "preparing"]);
    expect(await availOf(variants[0].id)).toBe(5);
    expect(await availOf(variants[1].id)).toBe(4);
    const fresh = await orderOf(orderNo);
    expect(fresh.status).toBe("preparing");
    expect(fresh.cancelPrice).toBe(40000);

    const c = await claimOf(id);
    expect(c).toMatchObject({ status: "approved", answer: "3일 안에 환불됩니다.", refundAmount: 40000, handledBy: owner.id });
    expect(c.handledAt).toBeInstanceOf(Date);
    expect(mail).toHaveBeenCalledWith("claim_approved", id);
    // 작업 기록: 신청 승인 + 주문의 상품 상태 변경
    const logs = await db.select({ action: adminLogs.action, target: adminLogs.target }).from(adminLogs);
    expect(logs).toContainEqual({ action: "claim.approve", target: `claim:${id}` });
    expect(logs).toContainEqual({ action: "order.items", target: `order:${orderNo}` });

    // 승인한 취소는 거절로 되돌리지 않는다. 완료 처리는 주문을 건드리지 않는다
    expect(await codeOf(handleClaim(owner, id, claimActionSchema.parse({ action: "reject", answer: "안 됩니다" })))).toBe("CLAIM_STATE");
    await handleClaim(owner, id, claimActionSchema.parse({ action: "complete" }));
    expect((await claimOf(id)).status).toBe("completed");
    // 답을 비워 완료하면 앞서 적은 답이 남는다
    expect((await claimOf(id)).answer).toBe("3일 안에 환불됩니다.");
    expect((await itemsOf(o.id)).map((i) => i.status)).toEqual(["cancelled", "preparing"]);
    expect(mail).toHaveBeenLastCalledWith("claim_completed", id);
  });

  it("모든 상품의 취소 신청을 승인하면 주문이 취소된다", async () => {
    const { orderNo, order: o, items, variants } = await order("paid");
    const id = await createClaim(
      o,
      null,
      claimInput({
        type: "cancel",
        items: [
          { orderItemId: items[0].id, quantity: 2 },
          { orderItemId: items[1].id, quantity: 1 },
        ],
      }),
    );
    await handleClaim(owner, id, claimActionSchema.parse({ action: "approve" }));
    expect((await orderOf(orderNo)).status).toBe("cancelled");
    expect(await availOf(variants[0].id)).toBe(5);
    expect(await availOf(variants[1].id)).toBe(5);
  });

  it("일부 수량만 취소 신청: 수량만 줄어든다 (주문 상세의 수량 변경과 같다)", async () => {
    const { orderNo, order: o, items, variants } = await order("paid");
    const id = await createClaim(o, null, claimInput({ type: "cancel", items: [{ orderItemId: items[0].id, quantity: 1 }] }));
    await handleClaim(owner, id, claimActionSchema.parse({ action: "approve" }));
    const after = await itemsOf(o.id);
    expect(after.map((i) => [i.status, i.quantity])).toEqual([
      ["preparing", 1],
      ["preparing", 1],
    ]);
    expect(await availOf(variants[0].id)).toBe(4);
    expect((await orderOf(orderNo)).status).toBe("preparing");
  });

  it("취소 신청 뒤 이미 출고된 상품은 승인할 수 없다 (거절로 안내한다)", async () => {
    const { orderNo, order: o, items } = await order("paid");
    const id = await createClaim(o, null, claimInput({ type: "cancel", items: [{ orderItemId: items[0].id, quantity: 2 }] }));
    // 신청이 열려 있어도 관리자는 주문을 그대로 처리할 수 있다
    expect(await bulkOrderAction(owner, { to: "shipped", orderNos: [orderNo], thenPrepare: false, shipments: { [orderNo]: { carrier: "CJ대한통운", trackingNo: "9999-1" } } })).toEqual({ done: 1, failed: [] });
    expect(await codeOf(handleClaim(owner, id, claimActionSchema.parse({ action: "approve" })))).toBe("CLAIM_ITEM_CHANGED");
    expect((await claimOf(id)).status).toBe("requested");
    expect((await itemsOf(o.id)).map((i) => i.status)).toEqual(["shipped", "shipped"]);
  });

  it("관리자가 주문 상세에서 먼저 취소한 상품은 승인 때 건너뛴다", async () => {
    const { orderNo, order: o, items, variants } = await order("paid");
    const id = await createClaim(o, null, claimInput({ type: "cancel", items: [{ orderItemId: items[0].id, quantity: 2 }] }));
    await applyOrderAction(owner, orderNo, { action: "items", itemIds: [items[0].id], to: "cancelled" });
    expect(await availOf(variants[0].id)).toBe(5);
    await handleClaim(owner, id, claimActionSchema.parse({ action: "approve" }));
    expect((await claimOf(id)).status).toBe("approved");
    // 재고를 두 번 되돌리지 않는다
    expect(await availOf(variants[0].id)).toBe(5);
    expect(await stockOf(variants[0].id)).toBe(5);
  });

  it("거절은 답이 있어야 하고, 주문은 바뀌지 않는다", async () => {
    const { order: o, items } = await order("paid");
    const id = await createClaim(o, null, claimInput({ type: "cancel", items: [{ orderItemId: items[0].id, quantity: 2 }] }));
    expect(claimActionSchema.safeParse({ action: "reject" }).success).toBe(false);
    expect(claimActionSchema.safeParse({ action: "reject", answer: "   " }).success).toBe(false);
    await handleClaim(owner, id, claimActionSchema.parse({ action: "reject", answer: "이미 포장을 마쳐 취소가 어렵습니다." }));
    expect(await claimOf(id)).toMatchObject({ status: "rejected", answer: "이미 포장을 마쳐 취소가 어렵습니다.", handledBy: owner.id });
    expect((await itemsOf(o.id)).map((i) => i.status)).toEqual(["preparing", "preparing"]);
    expect(mail).toHaveBeenCalledWith("claim_rejected", id);
    // 끝난 신청은 다시 처리할 수 없다. 거절된 상품은 다시 신청할 수 있다
    expect(await codeOf(handleClaim(owner, id, claimActionSchema.parse({ action: "approve" })))).toBe("CLAIM_STATE");
    expect(await codeOf(createClaim(o, null, claimInput({ type: "cancel", items: [{ orderItemId: items[0].id, quantity: 2 }] })))).toBe("OK");
    // 메일 내용: 거절 사유가 들어간다
    const m = await buildClaimMail("claim_rejected", id);
    expect(m?.to).toBe("buyer@example.test");
    expect(m?.text).toContain("이미 포장을 마쳐 취소가 어렵습니다.");
    // 상태가 맞지 않는 메일은 만들지 않는다
    expect(await buildClaimMail("claim_approved", id)).toBeNull();
  });

  it("반품 신청: 승인은 주문을 바꾸지 않고, 완료하면 상품이 반품되고 창고 재고가 돌아온다", async () => {
    const { orderNo, order: o, items, variants } = await order("delivered");
    expect(await stockOf(variants[1].id)).toBe(4);
    const id = await createClaim(o, null, claimInput({ type: "return", reasonCode: "defect", reason: "봉제 불량", items: [{ orderItemId: items[1].id, quantity: 1 }] }));
    // 승인 전에는 완료할 수 없다
    expect(await codeOf(handleClaim(owner, id, claimActionSchema.parse({ action: "complete" })))).toBe("CLAIM_STATE");

    await handleClaim(owner, id, claimActionSchema.parse({ action: "approve", returnFee: 3000 }));
    expect((await itemsOf(o.id)).map((i) => i.status)).toEqual(["delivered", "delivered"]);
    expect(await stockOf(variants[1].id)).toBe(4);
    expect(await claimOf(id)).toMatchObject({ status: "approved", returnFee: 3000 });

    const r = await handleClaim(owner, id, claimActionSchema.parse({ action: "complete", refundAmount: 27000 }));
    expect(r.status).toBe("completed");
    expect((await itemsOf(o.id)).map((i) => i.status)).toEqual(["delivered", "returned"]);
    expect(await stockOf(variants[1].id)).toBe(5);
    const fresh = await orderOf(orderNo);
    expect(fresh.status).toBe("delivered");
    expect(fresh.cancelPrice).toBe(30000);
    expect(await claimOf(id)).toMatchObject({ status: "completed", refundAmount: 27000, returnFee: 3000 });
    expect(mail).toHaveBeenLastCalledWith("claim_completed", id);
  });

  it("승인된 반품 신청은 거절할 수 있다 (상품이 돌아오지 않은 경우)", async () => {
    const { order: o, items } = await order("shipped");
    const id = await createClaim(o, null, claimInput({ type: "return", items: [{ orderItemId: items[0].id, quantity: 2 }] }));
    await handleClaim(owner, id, claimActionSchema.parse({ action: "approve" }));
    await handleClaim(owner, id, claimActionSchema.parse({ action: "reject", answer: "상품이 회수되지 않았습니다." }));
    expect((await claimOf(id)).status).toBe("rejected");
    expect((await itemsOf(o.id)).map((i) => i.status)).toEqual(["shipped", "shipped"]);
  });

  it("교환 신청: 승인·완료 모두 주문을 바꾸지 않는다 (교환은 교환 처리 창에서)", async () => {
    const { orderNo, order: o, items, variants } = await order("delivered");
    const id = await createClaim(o, null, claimInput({ type: "exchange", reasonCode: "size", reason: "L 로 바꿔 주세요", items: [{ orderItemId: items[0].id, quantity: 2 }] }));
    // 교환은 바꿔 받을 옵션을 적어야 한다
    expect(await codeOf(createClaim(o, null, claimInput({ type: "exchange", reasonCode: "size", reason: "", items: [{ orderItemId: items[1].id, quantity: 1 }] })))).toBe("BAD_REQUEST");
    await handleClaim(owner, id, claimActionSchema.parse({ action: "approve" }));
    await handleClaim(owner, id, claimActionSchema.parse({ action: "complete" }));
    expect((await claimOf(id)).status).toBe("completed");
    expect((await itemsOf(o.id)).map((i) => i.status)).toEqual(["delivered", "delivered"]);
    expect(await stockOf(variants[0].id)).toBe(3);
    expect((await orderOf(orderNo)).cancelPrice).toBe(0);
  });

  it("목록: 처리할 신청이 먼저, 상태·종류로 거른다", async () => {
    const all = await listAdminClaims({});
    const rank = (s: string) => (s === "requested" ? 0 : s === "approved" ? 1 : 2);
    const ranks = all.rows.map((r) => rank(r.status));
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    expect(all.rows.every((r) => r.items.length > 0 && r.orderNo)).toBe(true);
    const rejected = await listAdminClaims({ status: "rejected", type: "cancel" });
    expect(rejected.rows.length).toBeGreaterThan(0);
    expect(rejected.rows.every((r) => r.status === "rejected" && r.type === "cancel")).toBe(true);
    const one = await listAdminClaims({ id: all.rows[0].id });
    expect(one.rows.map((r) => r.id)).toEqual([all.rows[0].id]);
  });
});

describe("본인 확인", () => {
  it("다른 회원·다른 브라우저의 비회원은 주문을 찾지 못해 신청도 조회도 할 수 없다", async () => {
    const me = await makeCustomer();
    const other = await makeCustomer();
    const mine = await order("paid", me.id);
    const guest = await order("paid");

    // 신청 API 가 쓰는 본인 확인 (findOwnOrder): 통과한 주문만 createClaim·orderClaimView 에 넘어간다
    expect(await findOwnOrder(mine.orderNo, { customerId: other.id, cartId: null })).toBeNull();
    expect(await findOwnOrder(mine.orderNo, { customerId: null, cartId: mine.cartId })).toBeNull();
    // 회원 주문은 주문조회 인증으로도 열리지 않는다
    expect(await findOwnOrder(mine.orderNo, { customerId: null, cartId: null, lookupOrderNo: mine.orderNo })).toBeNull();
    expect((await findOwnOrder(mine.orderNo, { customerId: me.id, cartId: null }))?.id).toBe(mine.order.id);
    expect(await findOwnOrder(guest.orderNo, { customerId: null, cartId: "00000000-0000-4000-8000-000000000000" })).toBeNull();
    expect(await findOwnOrder(guest.orderNo, { customerId: null, cartId: null, lookupOrderNo: mine.orderNo })).toBeNull();
    expect((await findOwnOrder(guest.orderNo, { customerId: null, cartId: null, lookupOrderNo: guest.orderNo }))?.id).toBe(guest.order.id);

    const id = await createClaim(mine.order, me.id, claimInput({ type: "cancel", items: [{ orderItemId: mine.items[0].id, quantity: 2 }] }));
    const guestClaim = await createClaim(guest.order, null, claimInput({ type: "cancel", items: [{ orderItemId: guest.items[0].id, quantity: 2 }] }));
    // 신청은 주문의 회원에게 붙는다. 남의 내역에는 보이지 않는다
    expect((await claimOf(id)).customerId).toBe(me.id);
    expect((await claimOf(guestClaim)).customerId).toBeNull();
    expect((await listCustomerClaims(me.id)).map((c) => [c.id, c.orderNo])).toEqual([[id, mine.orderNo]]);
    expect(await listCustomerClaims(other.id)).toEqual([]);
    // 다른 주문의 신청 번호로는 철회할 수 없다 (내 주문을 통과해도 남의 신청은 건드리지 못한다)
    expect(await codeOf(withdrawClaim(guest.order, id))).toBe("NOT_FOUND");
    expect((await claimOf(id)).status).toBe("requested");
    // 다른 주문의 상품을 내 주문의 신청에 끼워 넣을 수 없다
    expect(await codeOf(createClaim(guest.order, null, claimInput({ type: "cancel", items: [{ orderItemId: mine.items[1].id, quantity: 1 }] })))).toBe("BAD_REQUEST");
    // 주문 상세의 신청 영역에는 그 주문의 신청만 나온다
    expect((await orderClaimView(guest.order, null)).claims.map((c) => c.id)).toEqual([guestClaim]);
    // 회원은 사진을 붙일 수 있다
    expect((await orderClaimView(mine.order, me.id)).canUpload).toBe(true);
    expect((await orderClaimView(guest.order, null)).canUpload).toBe(false);
  });
});
