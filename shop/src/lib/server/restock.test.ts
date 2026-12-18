// 재입고 알림 확인: 품절 옵션에만 신청 · 같은 신청은 한 줄 · 알린 뒤 다시 신청 · 살 수 있게 된 옵션만 한 번 알림 · 비회원 신청 정리.
// 실제 SQL 을 메모리 PGlite 에서 돌린다. 메일은 보내지 않고 sendMail 을 가로채 내용만 본다.
import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const mail = vi.hoisted(() => ({ status: "sent" as "sent" | "failed" | "skipped", sent: [] as { kind: string; to: string; subject: string; html: string; text: string }[] }));
vi.mock("./mail/send", async (orig) => ({
  ...(await orig<typeof import("./mail/send")>()),
  sendMail: vi.fn(async (m: (typeof mail.sent)[number]) => {
    mail.sent.push(m);
    return mail.status;
  }),
}));

import { db, schema } from "@/lib/db";
import { migrateTestDb } from "@/test/db";
import { AppError } from "./errors";
import { GUEST_KEEP_DAYS, listRestockAlerts, pruneRestockAlerts, RESTOCK_MAX_ACTIVE, restockVariantIds, restockWaitingCounts, sendRestockAlerts, subscribeRestock, unsubscribeRestock } from "./restock";

const { restockAlerts, products, productVariants, categories, customers, shopSettings, mailLogs } = schema;

let me: { id: number; email: string };
let productId: number;
/** 품절 옵션 · 재고 있는 옵션 · 품절(판매 상태) 상품의 옵션 · 숨긴 상품의 옵션 */
let out: number, inStock: number, soldoutProduct: number, hidden: number;

const alertsOf = (variantId: number) => db.select().from(restockAlerts).where(eq(restockAlerts.variantId, variantId));
const setStock = (variantId: number, stock: number) => db.update(productVariants).set({ stock }).where(eq(productVariants.id, variantId));
const code = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e) => (e instanceof AppError ? e.code : String(e)),
  );
let ipSeq = 0;
const ip = () => `10.0.0.${++ipSeq}`;

beforeAll(async () => {
  await migrateTestDb();
  await db.insert(shopSettings).values({ id: 1, data: { shopName: "테스트 상점" } });
  await db.insert(categories).values({ id: "test", name: "테스트 분류" });
  const [p, sold, hid] = await db
    .insert(products)
    .values([
      { name: "데일리 머그컵", price: 12000, salePrice: 10000, status: "active", categoryId: "test", optionSubjects: ["색상"], imageUrl: "/uploads/product-0000000000000001s.webp" },
      { name: "유리컵", price: 8000, status: "soldout", categoryId: "test" },
      { name: "숨긴 컵", price: 8000, status: "hidden", categoryId: "test" },
    ])
    .returning();
  productId = p.id;
  const vs = await db
    .insert(productVariants)
    .values([
      { productId: p.id, kind: "option", optionName: "빨강", optionValues: ["빨강"], stock: 0 },
      { productId: p.id, kind: "option", optionName: "파랑", optionValues: ["파랑"], stock: 5 },
      { productId: sold.id, kind: "option", optionName: "기본", optionValues: [], stock: 3 },
      { productId: hid.id, kind: "option", optionName: "기본", optionValues: [], stock: 0 },
    ])
    .returning();
  [out, inStock, soldoutProduct, hidden] = vs.map((v) => v.id);
  const [c] = await db
    .insert(customers)
    .values({ email: "buyer@example.test", passwordHash: "x", name: "박구매", phone: "01011112222", termsAgreedAt: new Date(), privacyAgreedAt: new Date() })
    .returning();
  me = { id: c.id, email: c.email! };
});

beforeEach(async () => {
  mail.status = "sent";
  mail.sent.length = 0;
  await db.delete(restockAlerts);
  await db.delete(mailLogs);
  await setStock(out, 0);
});

describe("알림 신청", () => {
  it("품절 옵션에만 신청할 수 있다", async () => {
    expect(await code(subscribeRestock({ variantId: inStock, customer: me }))).toBe("BAD_REQUEST");
    expect(await code(subscribeRestock({ variantId: hidden, customer: me }))).toBe("NOT_FOUND");
    expect(await code(subscribeRestock({ variantId: 999_999, customer: me }))).toBe("NOT_FOUND");
    expect(await code(subscribeRestock({ variantId: out, customer: me }))).toBe("ok");
    // 재고가 있어도 상품이 품절 상태면 신청할 수 있다
    expect(await code(subscribeRestock({ variantId: soldoutProduct, customer: me }))).toBe("ok");
  });

  it("회원은 계정 이메일로, 비회원은 적은 이메일(소문자)로 걸린다", async () => {
    await subscribeRestock({ variantId: out, customer: me, email: "other@example.test" });
    await subscribeRestock({ variantId: out, customer: null, email: " Guest@Example.Test ", ip: ip() });
    const rows = await alertsOf(out);
    expect(rows.map((r) => [r.customerId, r.contact]).sort()).toEqual([[me.id, "buyer@example.test"], [null, "guest@example.test"]].sort());
    expect(await code(subscribeRestock({ variantId: out, customer: null, email: "이메일아님", ip: ip() }))).toBe("BAD_REQUEST");
    expect(await code(subscribeRestock({ variantId: out, customer: null, ip: ip() }))).toBe("BAD_REQUEST");
  });

  it("같은 옵션·같은 이메일은 한 줄이고, 알린 뒤 다시 신청하면 대기로 돌아간다", async () => {
    await subscribeRestock({ variantId: out, customer: me });
    await subscribeRestock({ variantId: out, customer: me });
    expect(await alertsOf(out)).toHaveLength(1);
    await db.update(restockAlerts).set({ notifiedAt: new Date() });
    expect(await restockVariantIds(me.id, productId)).toEqual([]);
    await subscribeRestock({ variantId: out, customer: me });
    const rows = await alertsOf(out);
    expect(rows).toHaveLength(1);
    expect(rows[0].notifiedAt).toBeNull();
    expect(await restockVariantIds(me.id, productId)).toEqual([out]);
  });

  it("비회원으로 건 신청을 같은 이메일의 회원이 다시 신청하면 회원 것이 된다", async () => {
    await subscribeRestock({ variantId: out, customer: null, email: me.email, ip: ip() });
    await subscribeRestock({ variantId: out, customer: me });
    const rows = await alertsOf(out);
    expect(rows).toHaveLength(1);
    expect(rows[0].customerId).toBe(me.id);
  });

  it("비회원은 같은 IP 에서 너무 자주 신청하면 막힌다", async () => {
    const same = ip();
    for (let i = 0; i < 10; i++) await subscribeRestock({ variantId: out, customer: null, email: `g${i}@example.test`, ip: same });
    expect(await code(subscribeRestock({ variantId: out, customer: null, email: "g10@example.test", ip: same }))).toBe("TOO_MANY_REQUESTS");
  });

  it("한 이메일의 대기 알림 수에 한도가 있다", async () => {
    const extra = await db
      .insert(productVariants)
      .values(Array.from({ length: RESTOCK_MAX_ACTIVE }, (_, i) => ({ productId, kind: "option", optionName: `한도${i}`, optionValues: [`한도${i}`], stock: 0, active: false })))
      .returning({ id: productVariants.id });
    await db.insert(restockAlerts).values(extra.map((v) => ({ variantId: v.id, customerId: me.id, contact: me.email })));
    expect(await code(subscribeRestock({ variantId: out, customer: me }))).toBe("BAD_REQUEST");
    await db.delete(productVariants).where(eq(productVariants.active, false));
  });
});

describe("알림 취소·목록", () => {
  it("회원은 자기 신청만, 비회원은 옵션과 이메일이 맞는 비회원 신청만 지운다", async () => {
    await subscribeRestock({ variantId: out, customer: me });
    await subscribeRestock({ variantId: out, customer: null, email: "guest@example.test", ip: ip() });
    // 비회원이 회원 이메일을 대도 회원 신청은 지워지지 않는다
    expect(await unsubscribeRestock({ customer: null, variantId: out, email: me.email, ip: ip() })).toBe(0);
    expect(await unsubscribeRestock({ customer: null, variantId: out, email: "guest@example.test", ip: ip() })).toBe(1);
    const [mine] = await listRestockAlerts(me.id);
    expect(mine).toMatchObject({ variantId: out, productName: "데일리 머그컵", optionName: "빨강", contact: me.email, gone: false });
    // 다른 회원 번호로는 지워지지 않는다
    expect(await unsubscribeRestock({ customer: { id: me.id + 100, email: "x@example.test" }, id: mine.id })).toBe(0);
    expect(await unsubscribeRestock({ customer: me, id: mine.id })).toBe(1);
    expect(await listRestockAlerts(me.id)).toEqual([]);
  });

  it("옵션별 대기 인원을 센다 (알린 신청은 빼고)", async () => {
    await subscribeRestock({ variantId: out, customer: me });
    await subscribeRestock({ variantId: out, customer: null, email: "a@example.test", ip: ip() });
    await subscribeRestock({ variantId: soldoutProduct, customer: null, email: "a@example.test", ip: ip() });
    await db.update(restockAlerts).set({ notifiedAt: new Date() }).where(eq(restockAlerts.variantId, soldoutProduct));
    const counts = await restockWaitingCounts([out, inStock, soldoutProduct]);
    expect([counts.get(out), counts.get(inStock), counts.get(soldoutProduct)]).toEqual([2, undefined, undefined]);
  });
});

describe("알림 발송", () => {
  it("다시 살 수 있게 된 옵션만 알리고, 한 번만 보낸다", async () => {
    await subscribeRestock({ variantId: out, customer: me });
    await subscribeRestock({ variantId: soldoutProduct, customer: me });
    // 아직 품절
    expect(await sendRestockAlerts()).toMatchObject({ sent: 0, failed: 0 });
    expect(mail.sent).toHaveLength(0);

    await setStock(out, 2);
    expect(await sendRestockAlerts()).toMatchObject({ sent: 1, failed: 0 });
    expect(mail.sent).toHaveLength(1);
    const m = mail.sent[0];
    expect(m).toMatchObject({ kind: "restock", to: me.email });
    expect(m.subject).toContain("데일리 머그컵");
    expect(m.subject).toContain("빨강");
    // 지금 판매가(상시 할인가)와 상품 주소·사진이 들어간다
    expect(m.text).toContain("10,000원");
    expect(m.html).toContain(`/product/${productId}`);
    expect(m.html).toContain("/uploads/product-0000000000000001s.webp");
    const [row] = await alertsOf(out);
    expect(row.notifiedAt).toBeInstanceOf(Date);
    // 품절 상태인 상품의 신청은 재고가 있어도 그대로 기다린다
    expect((await alertsOf(soldoutProduct))[0].notifiedAt).toBeNull();

    // 다시 돌려도 또 보내지 않는다
    expect(await sendRestockAlerts()).toMatchObject({ sent: 0 });
    expect(mail.sent).toHaveLength(1);
  });

  it("재고 사용안함으로 바꾼 옵션도 살 수 있는 것으로 본다", async () => {
    await subscribeRestock({ variantId: out, customer: me });
    await db.update(productVariants).set({ trackStock: false }).where(eq(productVariants.id, out));
    expect(await sendRestockAlerts()).toMatchObject({ sent: 1 });
    await db.update(productVariants).set({ trackStock: true }).where(eq(productVariants.id, out));
  });

  it("발송에 실패하면 던지지 않고 다시 대기로 돌린다", async () => {
    await subscribeRestock({ variantId: out, customer: me });
    await setStock(out, 2);
    mail.status = "failed";
    expect(await sendRestockAlerts()).toMatchObject({ sent: 0, failed: 1 });
    expect((await alertsOf(out))[0].notifiedAt).toBeNull();
    mail.status = "sent";
    expect(await sendRestockAlerts()).toMatchObject({ sent: 1, failed: 0 });
  });

  it("같은 주소로 여러 번 실패했으면 그 알림은 그만 보낸다", async () => {
    await subscribeRestock({ variantId: out, customer: me });
    await setStock(out, 2);
    await db.insert(mailLogs).values(Array.from({ length: 3 }, () => ({ kind: "restock", to: me.email, subject: "재입고", status: "failed" })));
    expect(await sendRestockAlerts()).toMatchObject({ sent: 0, failed: 0, gaveUp: 1 });
    expect(mail.sent).toHaveLength(0);
    expect((await alertsOf(out))[0].notifiedAt).toBeInstanceOf(Date);
  });

  it("한 번에 보내는 수를 넘으면 오래 기다린 순으로 나눠 보낸다", async () => {
    await subscribeRestock({ variantId: out, customer: null, email: "first@example.test", ip: ip() });
    await subscribeRestock({ variantId: out, customer: null, email: "second@example.test", ip: ip() });
    await db.update(restockAlerts).set({ createdAt: new Date(Date.now() - 60_000) }).where(eq(restockAlerts.contact, "first@example.test"));
    await setStock(out, 1);
    expect(await sendRestockAlerts({ max: 1 })).toMatchObject({ sent: 1 });
    expect(mail.sent.map((m) => m.to)).toEqual(["first@example.test"]);
    expect(await sendRestockAlerts({ max: 1 })).toMatchObject({ sent: 1 });
    expect(mail.sent.map((m) => m.to)).toEqual(["first@example.test", "second@example.test"]);
  });
});

describe("비회원 신청 정리", () => {
  it("알린 지 오래된 비회원 신청만 지운다 (회원 신청·대기 중인 신청은 둔다)", async () => {
    const old = new Date(Date.now() - (GUEST_KEEP_DAYS + 1) * 86_400_000);
    const recent = new Date(Date.now() - 86_400_000);
    await db.insert(restockAlerts).values([
      { variantId: out, customerId: null, contact: "old@example.test", notifiedAt: old },
      { variantId: out, customerId: null, contact: "recent@example.test", notifiedAt: recent },
      { variantId: out, customerId: null, contact: "waiting@example.test" },
      { variantId: out, customerId: me.id, contact: me.email, notifiedAt: old },
      // 한 해 넘게 알리지 못한 비회원 신청
      { variantId: out, customerId: null, contact: "stale@example.test", createdAt: new Date(Date.now() - 400 * 86_400_000) },
    ]);
    expect(await pruneRestockAlerts()).toBe(2);
    expect((await alertsOf(out)).map((r) => r.contact).sort()).toEqual([me.email, "recent@example.test", "waiting@example.test"].sort());
  });
});
