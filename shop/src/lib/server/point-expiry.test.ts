// 적립금 유효기간: 적립할 때 소멸 시각 · 먼저 소멸하는 적립부터 사용 · 남은 만큼만 만료 · 다시 돌려도 그대로 ·
// 주문 취소로 돌려받은 적립금의 새 유효기간 · 곧 소멸할 금액 · 안내 메일 한 번. 실제 SQL 을 메모리 PGlite 에서 돌린다.
import { and, eq, like } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** 테스트마다 바꾸는 유효기간 설정 (null = 저장된 값 그대로) */
const cfg = vi.hoisted(() => ({ expireDays: null as number | null }));

vi.mock("@/lib/server/meta-purchase", () => ({ queuePurchaseEvent: vi.fn(), purchased: () => true }));
vi.mock("@/lib/server/settings", async (orig) => {
  const memo = (await import("@/test/memo")).memoSettings(await orig());
  const getSettings = async () => {
    const s = await memo.getSettings();
    return cfg.expireDays === null ? s : { ...s, points: { ...s.points, expireDays: cfg.expireDays } };
  };
  return { ...memo, getSettings };
});
vi.mock("@/lib/server/benefits", async (orig) => (await import("@/test/memo")).memoBenefits(await orig()));
vi.mock("@/lib/server/mail/order-mails", async (orig) => ({ ...(await orig<typeof import("./mail/order-mails")>()), queueOrderMail: vi.fn() }));
// 메일은 실제로 보내지 않고 발송 기록만 남긴다 (안내 메일의 '한 번만'은 이 기록으로 따진다)
vi.mock("@/lib/server/mail/send", async (orig) => {
  const real = await orig<typeof import("./mail/send")>();
  const { db, schema } = await import("@/lib/db");
  return {
    ...real,
    sendMail: vi.fn(async (m: import("./mail/send").Mail) => {
      await db.insert(schema.mailLogs).values({ kind: m.kind, to: m.to, subject: m.subject, status: "sent" });
      return "sent" as const;
    }),
  };
});

import { db, schema } from "@/lib/db";
import { migrateTestDb } from "@/test/db";
import { getBenefitRules } from "./benefits";
import { runCronJob } from "./cron";
import { sendMail } from "./mail/send";
import { createOrder, expireBankOrders, type OrderInput } from "./orders";
import { expirePoints, expireRef, POINT_EXPIRE_CRON_JOB, pointsExpiringSoon, replayLedger, runPointExpiry, sendPointExpiryNotices, type LedgerRow } from "./point-expiry";
import { addPoints, adjustPoints, grantPointsToAll, listPointLedger, pointBalance, pointKindLabel } from "./points";
import { getSettings } from "./settings";

const { orders, categories, products, productVariants, customers, carts, cartItems, pointLedger, adminUsers, shopSettings, mailLogs } = schema;

const DAY = 86_400_000;
const ACCOUNT = "테스트은행 123-456-7890 상점";
const days = (n: number, from = Date.now()) => new Date(from + n * DAY);
const mailed = vi.mocked(sendMail);
let adminId: number;
let seq = 0;

async function makeCustomer() {
  seq += 1;
  const [c] = await db
    .insert(customers)
    .values({ email: `p${seq}@example.test`, passwordHash: "x", name: `고객${seq}`, phone: `0104444${String(seq).padStart(4, "0")}`, termsAgreedAt: new Date(), privacyAgreedAt: new Date() })
    .returning();
  return c;
}

/** 소멸 시각을 직접 정한 적립 행 (지난 날짜도 넣을 수 있게 원장에 바로 넣는다) */
async function earn(customerId: number, delta: number, expiresAt: Date | null, ref?: string) {
  const [r] = await db.insert(pointLedger).values({ customerId, delta, kind: "admin", memo: "테스트 지급", expiresAt, ref }).returning();
  return r;
}
const spend = (customerId: number, amount: number) => db.insert(pointLedger).values({ customerId, delta: -amount, kind: "admin", memo: "테스트 사용" });
const ledgerOf = (customerId: number) => db.select().from(pointLedger).where(eq(pointLedger.customerId, customerId)).orderBy(pointLedger.id);
const expireRows = async (customerId: number) => (await ledgerOf(customerId)).filter((r) => r.kind === "expire").map((r) => ({ delta: r.delta, ref: r.ref }));
const balanceOf = async (customerId: number) => (await pointBalance(customerId)).available;

beforeAll(async () => {
  await migrateTestDb();
  await db.insert(shopSettings).values({
    id: 1,
    data: {
      shopName: "테스트 상점",
      pay: { cardSimple: false, cardManual: false, bank: true, bankAccounts: [ACCOUNT], bankDeadlineHours: 24, cardHoldMinutes: 30, demoMode: false },
      shipping: { baseFee: 0, freeThreshold: 0, returnFee: 3000, defaultCarrier: "CJ대한통운", autoCompleteDays: 7 },
      // 유효기간 항목이 생기기 전에 저장된 설정 모양 (expireDays 없음)
      points: { signupBonus: 0, reviewBonus: 0, reviewPhotoBonus: 0, minUse: 0, minOrder: 0, maxUse: 0, unit: 1 },
    },
  });
  await db.insert(categories).values({ id: "test", name: "테스트 분류" });
  const [o] = await db.insert(adminUsers).values({ email: "owner@example.test", name: "대표", passwordHash: "x", role: "owner" }).returning();
  adminId = o.id;
  await getSettings();
  await getBenefitRules();
});

beforeEach(() => {
  cfg.expireDays = null;
  mailed.mockClear();
});

describe("남은 금액 계산 (순수 함수)", () => {
  const t0 = new Date("2026-01-01T00:00:00Z");
  let id = 0;
  const row = (delta: number, expiresAt: Date | null, ref: string | null = null): LedgerRow => ({ id: ++id, delta, ref, availableAt: t0, expiresAt, createdAt: new Date(t0.getTime() + id * 1000) });
  const left = (rows: LedgerRow[]) => replayLedger(rows).lots.map((l) => l.left);

  it("먼저 소멸하는 적립부터 쓴다. 소멸 없는 적립은 맨 나중", () => {
    const rows = [row(1000, null), row(1000, days(30, t0.getTime())), row(1000, days(10, t0.getTime())), row(-1500, null)];
    // 10일 뒤 소멸분 1000 을 다 쓰고, 30일 뒤 소멸분에서 500, 소멸 없는 적립은 그대로
    expect(left(rows)).toEqual([1000, 500, 0]);
    expect(left([...rows, row(-600, null)])).toEqual([900, 0, 0]);
  });

  it("나중에 쌓인 적립은 그 전에 쓴 금액에 쓰이지 않는다", () => {
    const rows = [row(1000, days(30, t0.getTime())), row(-400, null), row(1000, days(5, t0.getTime()))];
    expect(left(rows)).toEqual([600, 1000]);
  });

  it("회수 행은 같은 ref 의 적립에서, 만료 행은 그 적립 행에서 뺀다", () => {
    const soon = row(1000, days(5, t0.getTime()));
    const review = row(500, days(30, t0.getTime()), "rv:7");
    const out = replayLedger([soon, review, row(-500, null, "rv:7"), row(-300, null), row(-700, null, expireRef(soon.id))]);
    expect(out.lots.map((l) => [l.left, l.expired])).toEqual([
      [0, true],
      [0, false],
    ]);
    expect(out.debt).toBe(0);
  });

  it("적립보다 많이 뺀 만큼은 다음 적립에서 먼저 갚는다 (남은 합 − 빚 = 잔액)", () => {
    const out = replayLedger([row(1000, null), row(-1500, null), row(800, days(5, t0.getTime()))]);
    expect(out.lots.map((l) => l.left)).toEqual([0, 300]);
    expect(out.debt).toBe(0);
    expect(replayLedger([row(100, null), row(-400, null)])).toMatchObject({ debt: 300 });
  });
});

describe("적립할 때 소멸 시각", () => {
  it("유효기간을 정하기 전에 저장된 설정은 0(소멸 없음)으로 읽는다", async () => {
    expect((await getSettings()).points.expireDays).toBe(0);
    expect(pointKindLabel.expire).toBe("유효기간 만료");
  });

  it("유효기간이 0 이면 소멸 시각을 찍지 않는다", async () => {
    cfg.expireDays = 0;
    const c = await makeCustomer();
    await addPoints(db, { customerId: c.id, delta: 1000, kind: "signup", ref: "signup" });
    await adjustPoints(adminId, c.id, 500, "지급");
    expect((await ledgerOf(c.id)).map((r) => r.expiresAt)).toEqual([null, null]);
    expect(await pointsExpiringSoon(c.id)).toEqual({ amount: 0, firstAt: null });
  });

  it("유효기간이 있으면 더하는 행마다 적립한 때 + 유효기간. 빼는 행에는 없다", async () => {
    cfg.expireDays = 30;
    const c = await makeCustomer();
    const before = Date.now();
    await addPoints(db, { customerId: c.id, delta: 1000, kind: "review", ref: "rv:1" });
    await adjustPoints(adminId, c.id, 500, "지급");
    await adjustPoints(adminId, c.id, -200, "차감");
    const rows = await ledgerOf(c.id);
    for (const r of rows.slice(0, 2)) {
      expect(r.expiresAt!.getTime()).toBeGreaterThanOrEqual(before + 30 * DAY);
      expect(r.expiresAt!.getTime()).toBeLessThanOrEqual(Date.now() + 30 * DAY);
    }
    expect(rows[2]).toMatchObject({ delta: -200, expiresAt: null });
    // 내역에도 소멸 시각이 같이 나온다
    expect((await listPointLedger(c.id)).filter((r) => r.expiresAt).length).toBe(2);
  });

  it("아직 쓸 수 없는 적립은 쓸 수 있게 되는 날부터 센다", async () => {
    cfg.expireDays = 10;
    const c = await makeCustomer();
    const availableAt = days(7);
    await addPoints(db, { customerId: c.id, delta: 300, kind: "order_reward", availableAt });
    expect((await ledgerOf(c.id))[0].expiresAt!.getTime()).toBe(availableAt.getTime() + 10 * DAY);
  });

  it("일괄 지급에도 소멸 시각이 찍힌다", async () => {
    cfg.expireDays = 90;
    const c = await makeCustomer();
    const before = Date.now();
    const { ref } = await grantPointsToAll(adminId, 100, "이벤트");
    const [r] = await db.select().from(pointLedger).where(and(eq(pointLedger.customerId, c.id), eq(pointLedger.ref, ref)));
    expect(r.expiresAt!.getTime()).toBeGreaterThanOrEqual(before + 90 * DAY - 1000);
    expect(r.expiresAt!.getTime()).toBeLessThanOrEqual(Date.now() + 90 * DAY + 1000);
    // 다른 테스트의 회원에게도 나간 지급분을 지운다 (잔액 계산이 섞이지 않게)
    await db.delete(pointLedger).where(like(pointLedger.ref, "bulk:%"));
  });
});

describe("만료 처리", () => {
  it("기한이 지난 적립에 남은 만큼만 뺀다. 다시 돌려도 그대로다", async () => {
    const c = await makeCustomer();
    const a = await earn(c.id, 1000, days(-1));
    await earn(c.id, 2000, days(20));
    await spend(c.id, 300); // 먼저 소멸하는 a 에서 쓴다
    const first = await expirePoints();
    expect(first).toMatchObject({ customers: 1, rows: 1, amount: 700 });
    expect(await expireRows(c.id)).toEqual([{ delta: -700, ref: expireRef(a.id) }]);
    expect(await balanceOf(c.id)).toBe(2000);

    expect(await expirePoints()).toMatchObject({ customers: 0, rows: 0, amount: 0 });
    expect(await expirePoints(days(1))).toMatchObject({ rows: 0 });
    expect(await expireRows(c.id)).toEqual([{ delta: -700, ref: expireRef(a.id) }]);
    expect(await balanceOf(c.id)).toBe(2000);
    // 내역에는 '유효기간 만료'로 보인다
    expect((await listPointLedger(c.id)).map((r) => pointKindLabel[r.kind])).toContain("유효기간 만료");
  });

  it("다 쓴 적립은 만료 행이 생기지 않고, 기한이 남은 적립·소멸 없는 적립은 건드리지 않는다", async () => {
    const c = await makeCustomer();
    await earn(c.id, 500, days(-3));
    await earn(c.id, 800, null);
    await earn(c.id, 400, days(5));
    await spend(c.id, 500);
    expect(await expirePoints()).toMatchObject({ rows: 0 });
    expect(await expireRows(c.id)).toEqual([]);
    expect(await balanceOf(c.id)).toBe(1200);
  });

  it("기한이 지난 적립이 여럿이면 적립 행마다 한 줄씩", async () => {
    const c = await makeCustomer();
    const a = await earn(c.id, 500, days(-5));
    const b = await earn(c.id, 500, days(-2));
    await earn(c.id, 100, null);
    await spend(c.id, 800); // a 500 + b 300
    await expirePoints();
    expect(await expireRows(c.id)).toEqual([{ delta: -200, ref: expireRef(b.id) }]);
    expect(await balanceOf(c.id)).toBe(100);
    expect(a.id).toBeLessThan(b.id);
  });

  it("잔액이 0 아래로 내려가지 않는다 (적립보다 많이 빠져 있던 회원)", async () => {
    const c = await makeCustomer();
    await earn(c.id, 1000, days(-1));
    await spend(c.id, 1500);
    await earn(c.id, 700, days(-1)); // 빚 500 을 갚고 200 남는다
    expect(await balanceOf(c.id)).toBe(200);
    await expirePoints();
    expect(await balanceOf(c.id)).toBe(0);
    expect((await expireRows(c.id)).map((r) => r.delta)).toEqual([-200]);
    await expirePoints();
    expect(await balanceOf(c.id)).toBe(0);
  });

  it("since 를 주면 그 뒤에 기한이 지난 적립만 본다", async () => {
    const c = await makeCustomer();
    await earn(c.id, 300, days(-10));
    const recent = await earn(c.id, 300, days(-1));
    expect(await expirePoints(new Date(), { since: days(-2) })).toMatchObject({ customers: 1 });
    // 같은 회원이면 원장을 통째로 다시 따지므로 옛 적립도 같이 정리된다
    expect((await expireRows(c.id)).map((r) => r.delta)).toEqual([-300, -300]);
    expect(recent.expiresAt).not.toBeNull();
  });

  it("자동 처리로 돌리면 결과가 기록되고, 두 번째 실행은 할 일이 없다", async () => {
    const c = await makeCustomer();
    await earn(c.id, 900, days(-1));
    const run = await runCronJob({ name: POINT_EXPIRE_CRON_JOB, run: () => runPointExpiry() });
    expect(run).toMatchObject({ status: "ok", detail: { expired: { rows: 1, amount: 900 } } });
    const again = await runCronJob({ name: POINT_EXPIRE_CRON_JOB, run: () => runPointExpiry() });
    expect(again).toMatchObject({ status: "ok", detail: { expired: { rows: 0, amount: 0 } } });
    expect(await balanceOf(c.id)).toBe(0);
  });
});

describe("주문 취소로 돌려받은 적립금", () => {
  it("돌려받은 날부터 유효기간을 새로 준다. 원래 적립의 기한이 지나도 사라지지 않는다", async () => {
    cfg.expireDays = 30;
    const c = await makeCustomer();
    const [p] = await db.insert(products).values({ name: "유효기간 상품", price: 20000, status: "active", categoryId: "test" }).returning();
    const [v] = await db.insert(productVariants).values({ productId: p.id, optionName: "기본", stock: 5, sort: 0 }).returning();
    const old = await earn(c.id, 5000, days(1)); // 내일 소멸할 적립
    const [cart] = await db.insert(carts).values({}).returning();
    await db.insert(cartItems).values({ cartId: cart.id, variantId: v.id, quantity: 1 });
    const input: OrderInput = {
      orderer: { name: "홍길동", phone: "010-1234-5678", email: "buyer@example.test" },
      shipping: { name: "홍길동", phone: "010-1234-5678", zipcode: "04524", address1: "서울 중구 세종대로 110", address2: "1층" },
      paymentMethod: "bank",
      bankAccount: ACCOUNT,
      pointsToUse: 3000,
    };
    const { orderNo } = await createOrder(cart.id, input, c.id);
    expect(await balanceOf(c.id)).toBe(2000);

    // 입금기한을 지나게 해 자동 취소 → 쓴 적립금이 돌아온다
    const before = Date.now();
    await db.update(orders).set({ expiresAt: new Date(Date.now() - 60_000) }).where(eq(orders.orderNo, orderNo));
    expect(await expireBankOrders()).toBe(1);
    const back = (await ledgerOf(c.id)).find((r) => r.kind === "order_use_cancel")!;
    expect(back.delta).toBe(3000);
    expect(back.expiresAt!.getTime()).toBeGreaterThanOrEqual(before + 30 * DAY);
    expect(await balanceOf(c.id)).toBe(5000);

    // 이틀 뒤: 원래 적립(내일 소멸)에서 안 쓴 2,000원만 사라지고 돌려받은 3,000원은 남는다
    await expirePoints(days(2));
    expect(await expireRows(c.id)).toEqual([{ delta: -2000, ref: expireRef(old.id) }]);
    expect(await balanceOf(c.id)).toBe(3000);
    // 돌려받은 적립금도 새 기한이 지나면 소멸한다
    await expirePoints(days(31));
    expect(await balanceOf(c.id)).toBe(0);
  });
});

describe("곧 소멸할 금액 · 안내 메일", () => {
  it("30일 안에 소멸할 적립 중 아직 남은 금액만 센다", async () => {
    const c = await makeCustomer();
    const soon = await earn(c.id, 1000, days(10));
    await earn(c.id, 2000, days(25));
    await earn(c.id, 4000, days(60));
    await earn(c.id, 8000, null);
    await spend(c.id, 400); // 가장 먼저 소멸하는 적립에서 쓴다
    const out = await pointsExpiringSoon(c.id);
    expect(out.amount).toBe(600 + 2000);
    expect(out.firstAt!.getTime()).toBe(soon.expiresAt!.getTime());
    expect((await pointsExpiringSoon(c.id, 7)).amount).toBe(0);
    // 읽기만 한다
    expect(await balanceOf(c.id)).toBe(14600);
  });

  it("7일 안에 소멸할 적립금이 남은 회원에게 한 번만 보낸다", async () => {
    const c = await makeCustomer();
    await earn(c.id, 1500, days(3));
    await spend(c.id, 500);
    const spent = await makeCustomer(); // 곧 소멸할 적립을 이미 다 쓴 회원
    await earn(spent.id, 700, days(3));
    await spend(spent.id, 700);
    const later = await makeCustomer(); // 소멸이 아직 먼 회원
    await earn(later.id, 900, days(20));
    const gone = await makeCustomer(); // 탈퇴 회원
    await earn(gone.id, 900, days(3));
    await db.update(customers).set({ withdrawnAt: new Date() }).where(eq(customers.id, gone.id));

    expect(await sendPointExpiryNotices()).toMatchObject({ sent: 1, failed: 0 });
    expect(mailed).toHaveBeenCalledTimes(1);
    expect(mailed.mock.calls[0][0]).toMatchObject({ kind: "points_expiring", to: c.email });
    expect(mailed.mock.calls[0][0].subject).toContain("1,000원");
    expect(mailed.mock.calls[0][0].text).toContain("소멸 예정: 1,000원");

    expect(await sendPointExpiryNotices()).toMatchObject({ sent: 0, failed: 0 });
    expect(mailed).toHaveBeenCalledTimes(1);
    expect((await db.select().from(mailLogs).where(and(eq(mailLogs.kind, "points_expiring"), eq(mailLogs.to, c.email!)))).length).toBe(1);
    // 보내다 실패했으면 하루 뒤에 다시 보낸다 (그 전에는 다시 보내지 않는다)
    await db.update(mailLogs).set({ status: "failed" }).where(eq(mailLogs.to, c.email!));
    expect(await sendPointExpiryNotices()).toMatchObject({ sent: 0 });
    await db.update(mailLogs).set({ createdAt: days(-2) }).where(eq(mailLogs.to, c.email!));
    expect(await sendPointExpiryNotices()).toMatchObject({ sent: 1 });
  });
});
