// 관리자 셸·설정·인증·운영 확인:
// - 새 쇼핑몰은 계좌를 넣기 전에도 어떤 설정 구역이든 저장할 수 있고, DB 에서 깨진 구역은 다른 구역을 막지 않으며 다시 저장하면 고쳐진다
// - 두 창이 서로 다른 구역을 저장하면 둘 다 남고, 같은 구역이면 나중 창이 409 를 받는다
// - 로그인 잠금은 계정이 있든 없든 같은 횟수에 같은 응답
// - 첫 대표 계정은 한 번만, 설치 확인 값이 맞을 때만
// - 자동 처리(크론)는 작업 하나가 실패해도 나머지를 돌리고 기록을 남긴다
// 실제 SQL 을 메모리 PGlite 에서 돌린다.
import { eq, like } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";

// 요청 밖에서는 쿠키·connection() 을 쓸 수 없어 빈 것으로 바꾼다 (세션 쿠키 발급은 이 테스트의 관심사가 아니다)
const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (k: string) => (jar.has(k) ? { value: jar.get(k)! } : undefined), set: (k: string, v: string) => void jar.set(k, v), delete: (k: string) => void jar.delete(k) }),
  headers: async () => new Headers(),
}));
// 가입 적립금은 트랜잭션 안에서 설정을 읽는다. 연결이 하나뿐인 메모리 DB 에서는 그 읽기가 트랜잭션에 막히므로 금액을 고정한다
vi.mock("../points", async (orig) => {
  const real = await orig<typeof import("../points")>();
  return { ...real, grantSignupBonus: vi.fn((tx: Parameters<typeof real.addPoints>[0], customerId: number) => real.addPoints(tx, { customerId, delta: 3000, kind: "signup", ref: "signup" })) };
});
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), connection: async () => {}, after: (fn: () => unknown) => void fn }));

import { logActionLabel, logTargetHref, isExportAction } from "@/lib/admin-log-labels";
import { brandTones, contrastRatio, mixHex, READABLE_CONTRAST } from "@/lib/color-contrast";
import { db, schema } from "@/lib/db";
import { migrateTestDb } from "@/test/db";
import { withdraw, createCustomer } from "../customer/auth";
import { recentlyWithdrawn, rejoinKeys } from "../customer/rejoin-guard";
import { lastCronRuns, runCronJob, runCronJobs } from "../cron";
import { AppError } from "../errors";
import { metaPixelIdOf } from "../integrations";
import { hashPassword } from "../password";
import { DEFAULT_SETTINGS, getSettingsState, parseSettingsPatch, resolveSettings, saveSettingsPatch, type ShopSettings } from "../settings";
import { login } from "./auth";
import { buildLaunchChecks, launchSummary, type LaunchInput } from "./launch-check";
import { listAdminLogs } from "./logs";
import { isLoginLocked, LOGIN_MAX_FAILS, LOGIN_MAX_FAILS_ALL, loginLockKeys } from "./login-lock";
import { navBadges } from "./nav-counts";
import { createFirstOwner, setupTokenMode, setupTokenOk } from "./setup";
import { updateStaff } from "./staff";

const { adminUsers, shopSettings, rateLimits, cronRuns, customers, pointLedger } = schema;

/** 회원의 적립금 잔액 (원장 합계) */
const pointsOf = async (customerId: number) => (await db.select({ delta: pointLedger.delta }).from(pointLedger).where(eq(pointLedger.customerId, customerId))).reduce((a, r) => a + r.delta, 0);

const outcome = async (p: Promise<unknown>) => {
  try {
    await p;
    return { status: 200, code: "OK", message: "" };
  } catch (e) {
    if (e instanceof AppError) return { status: e.status, code: e.code, message: e.message };
    throw e;
  }
};

let ownerId = 0;

beforeAll(async () => {
  await migrateTestDb();
});

describe("첫 대표 계정 (설치 마법사)", () => {
  it("설치 확인 값: 운영에서 값이 없으면 막고, 있으면 같은 값만 통과", () => {
    expect(setupTokenMode({ NODE_ENV: "production" })).toBe("missing");
    expect(setupTokenMode({ NODE_ENV: "development" })).toBe("open");
    expect(setupTokenMode({ NODE_ENV: "production", SETUP_TOKEN: "abc" })).toBe("required");
    expect(setupTokenOk(undefined, { NODE_ENV: "production" })).toBe(false);
    expect(setupTokenOk(undefined, { NODE_ENV: "development" })).toBe(true);
    const env = { NODE_ENV: "production", SETUP_TOKEN: "s3cret-token-value" };
    expect(setupTokenOk("s3cret-token-value", env)).toBe(true);
    expect(setupTokenOk(" s3cret-token-value ", env)).toBe(true);
    expect(setupTokenOk("s3cret-token-valu", env)).toBe(false);
    expect(setupTokenOk("s3cret-token-value-and-more", env)).toBe(false);
    expect(setupTokenOk("", env)).toBe(false);
  });

  it("값이 틀리면 만들지 않고, 맞으면 한 번만 만든다", async () => {
    vi.stubEnv("SETUP_TOKEN", "install-token-1234");
    const input = { email: "owner@shop.test", name: "대표", password: "correct-horse-1" };
    expect(await outcome(createFirstOwner({ ...input, token: "nope" }))).toMatchObject({ status: 403, code: "WRONG_SETUP_TOKEN" });
    expect(await db.$count(adminUsers)).toBe(0);
    ownerId = await createFirstOwner({ ...input, token: "install-token-1234" });
    const [row] = await db.select().from(adminUsers).where(eq(adminUsers.id, ownerId));
    expect(row).toMatchObject({ email: "owner@shop.test", role: "owner", active: true });
    // 이미 관리자가 있으면 값이 맞아도 열리지 않는다
    expect(await outcome(createFirstOwner({ ...input, email: "other@shop.test", token: "install-token-1234" }))).toMatchObject({ status: 409, code: "SETUP_DONE" });
    expect(await db.$count(adminUsers)).toBe(1);
    vi.unstubAllEnvs();
  });
});

describe("설정 저장", () => {
  it("새 쇼핑몰: 무통장입금은 꺼진 채로 시작하고, 계좌 없이도 모든 구역을 저장할 수 있다", async () => {
    expect(DEFAULT_SETTINGS.pay.bank).toBe(false);
    expect(DEFAULT_SETTINGS.pay.bankAccounts).toEqual([]);
    const fresh = resolveSettings(undefined);
    expect(fresh.broken).toEqual([]);
    // 기본값 그대로 구역 하나씩 저장해 본다 (어느 구역도 '계좌가 없어서' 막히지 않는다)
    for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof ShopSettings)[]) {
      if (key === "productPhrases") continue;
      const patch = parseSettingsPatch({ [key]: fresh.settings[key] });
      await saveSettingsPatch(ownerId, patch, { force: true });
    }
    const company = { ...DEFAULT_SETTINGS.company, name: "테스트 상점", ceo: "홍길동" };
    const saved = await saveSettingsPatch(ownerId, parseSettingsPatch({ company }), {});
    expect(saved.changed).toEqual(["company"]);
    expect((await getSettingsState()).settings.company.name).toBe("테스트 상점");
  });

  it("무통장입금을 켜려면 계좌가 있어야 한다", () => {
    const pay = { ...DEFAULT_SETTINGS.pay, bank: true, bankAccounts: [] };
    expect(() => parseSettingsPatch({ pay })).toThrow(AppError);
    expect(parseSettingsPatch({ pay: { ...pay, bankAccounts: ["국민은행 123-45-6789 홍길동"] } }).pay?.bank).toBe(true);
    // 결제수단을 모두 꺼도 저장은 된다 (오픈 전 점검이 알린다)
    expect(parseSettingsPatch({ pay: { ...DEFAULT_SETTINGS.pay, bank: false } }).pay?.bank).toBe(false);
  });

  it("두 창이 서로 다른 구역을 저장하면 둘 다 남는다", async () => {
    // 두 창이 같은 때에 화면을 열었다
    const tabA = await getSettingsState();
    const tabB = await getSettingsState();
    const shipping = { ...tabA.settings.shipping, baseFee: 3500, freeThreshold: 70_000 };
    await saveSettingsPatch(ownerId, parseSettingsPatch({ shipping }), { base: tabA.revs });
    // B 는 A 가 저장하기 전의 값을 들고 SNS 만 저장한다
    const sns = { ...tabB.settings.sns, instagramUrl: "https://instagram.com/test_shop" };
    await saveSettingsPatch(ownerId, parseSettingsPatch({ sns }), { base: tabB.revs });
    const now = await getSettingsState();
    expect(now.settings.shipping).toMatchObject({ baseFee: 3500, freeThreshold: 70_000 });
    expect(now.settings.sns.instagramUrl).toBe("https://instagram.com/test_shop");
  });

  it("같은 구역을 두 창이 저장하면 나중 창은 409 를 받고, 내 값으로 덮어쓰기를 고르면 저장된다", async () => {
    const tabA = await getSettingsState();
    const tabB = await getSettingsState();
    await new Promise((r) => setTimeout(r, 5));
    await saveSettingsPatch(ownerId, parseSettingsPatch({ shipping: { ...tabA.settings.shipping, baseFee: 4000 } }), { base: tabA.revs });
    const mine = parseSettingsPatch({ shipping: { ...tabB.settings.shipping, baseFee: 2500 } });
    const err = await saveSettingsPatch(ownerId, mine, { base: tabB.revs }).catch((e) => e);
    expect(err).toBeInstanceOf(AppError);
    expect(err).toMatchObject({ status: 409, code: "SETTINGS_CONFLICT" });
    expect((err as AppError).details).toMatchObject({ sections: ["shipping"] });
    expect((await getSettingsState()).settings.shipping.baseFee).toBe(4000);
    await saveSettingsPatch(ownerId, mine, { base: tabB.revs, force: true });
    expect((await getSettingsState()).settings.shipping.baseFee).toBe(2500);
  });

  it("DB 에서 깨진 구역은 기본값으로 읽히고, 다른 구역 저장을 막지 않으며, 다시 저장하면 고쳐진다", async () => {
    const [row] = await db.select().from(shopSettings).where(eq(shopSettings.id, 1));
    const data = row.data as Record<string, unknown>;
    await db
      .update(shopSettings)
      .set({ data: { ...data, pay: { bankAccounts: "목록이 아닌 값" }, company: "깨진 값" } })
      .where(eq(shopSettings.id, 1));
    const state = await getSettingsState();
    expect([...state.broken].sort()).toEqual(["company", "pay"]);
    expect(state.settings.pay).toEqual(DEFAULT_SETTINGS.pay);
    // 다른 구역은 그대로 읽히고 저장된다
    expect(state.settings.shipping.baseFee).toBe(2500);
    await saveSettingsPatch(ownerId, parseSettingsPatch({ sns: { ...state.settings.sns, kakaoUrl: "https://pf.kakao.com/_test" } }), { base: state.revs });
    expect((await getSettingsState()).broken.sort()).toEqual(["company", "pay"]);
    // 화면이 보여 준 값(기본값)을 그대로 저장하면 고쳐진다
    await saveSettingsPatch(ownerId, parseSettingsPatch({ pay: state.settings.pay, company: { ...state.settings.company, name: "다시 저장" } }), { base: state.revs });
    const fixed = await getSettingsState();
    expect(fixed.broken).toEqual([]);
    expect(fixed.settings.company.name).toBe("다시 저장");
    expect(fixed.settings.sns.kakaoUrl).toBe("https://pf.kakao.com/_test");
  });
});

describe("관리자 로그인 잠금", () => {
  it("같은 이메일이라도 IP 가 다르면 키가 다르고, 이메일 전체 키는 같다", () => {
    const a = loginLockKeys("Owner@Shop.test", "1.1.1.1");
    const b = loginLockKeys("owner@shop.test", "2.2.2.2");
    expect(a.ip).not.toBe(b.ip);
    expect(a.all).toBe(b.all);
    expect(a.ip).not.toContain("owner");
    expect(isLoginLocked(LOGIN_MAX_FAILS - 1, 0)).toBe(false);
    expect(isLoginLocked(LOGIN_MAX_FAILS, 0)).toBe(true);
    expect(isLoginLocked(0, LOGIN_MAX_FAILS_ALL)).toBe(true);
  });

  it("없는 이메일과 있는 이메일이 같은 횟수에서 같은 응답으로 잠긴다", async () => {
    const real: { status: number; code: string; message: string }[] = [];
    const ghost: typeof real = [];
    for (let i = 0; i < LOGIN_MAX_FAILS + 2; i++) {
      real.push(await outcome(login("owner@shop.test", "wrong-password", "10.0.0.1")));
      ghost.push(await outcome(login("nobody@shop.test", "wrong-password", "10.0.0.1")));
    }
    expect(real).toEqual(ghost);
    expect(real.slice(0, LOGIN_MAX_FAILS).every((r) => r.status === 401 && r.code === "INVALID_CREDENTIALS")).toBe(true);
    expect(real.slice(LOGIN_MAX_FAILS).every((r) => r.status === 423 && r.code === "LOCKED")).toBe(true);
    // 잠긴 동안에는 맞는 비밀번호도 같은 응답
    expect(await outcome(login("owner@shop.test", "correct-horse-1", "10.0.0.1"))).toMatchObject({ status: 423 });
    // 다른 IP 에서는 아직 들어갈 수 있다 (한 곳에서 틀렸다고 대표가 못 들어가는 일이 없게)
    expect(await outcome(login("owner@shop.test", "correct-horse-1", "10.0.0.2"))).toMatchObject({ status: 200 });
  });

  it("여러 IP 에서 합쳐 30번 틀리면 이메일 전체가 잠기고(없는 이메일도 같다), 대표가 풀어 줄 수 있다", async () => {
    const [staff] = await db
      .insert(adminUsers)
      .values({ email: "staff@shop.test", name: "직원", role: "staff", passwordHash: await hashPassword("staff-password-1") })
      .returning({ id: adminUsers.id });
    const run = async (email: string) => {
      const seen: string[] = [];
      for (let i = 0; i < LOGIN_MAX_FAILS_ALL; i++) seen.push((await outcome(login(email, "wrong-password", `172.16.${Math.floor(i / 4)}.${i % 4}`))).code);
      // 처음 보는 IP 에서 맞는 비밀번호를 넣어도 잠겨 있다
      seen.push((await outcome(login(email, "staff-password-1", "192.168.9.9"))).code);
      return seen;
    };
    const real = await run("staff@shop.test");
    const ghost = await run("ghost@shop.test");
    expect(real).toEqual(ghost);
    expect(real.at(-1)).toBe("LOCKED");
    expect(real.slice(0, LOGIN_MAX_FAILS_ALL).every((c) => c === "INVALID_CREDENTIALS")).toBe(true);
    const [locked] = await db.select().from(adminUsers).where(eq(adminUsers.id, staff.id));
    expect(locked.lockedUntil).not.toBeNull();

    await updateStaff(staff.id, { unlock: true });
    expect(await outcome(login("staff@shop.test", "staff-password-1", "192.168.9.9"))).toMatchObject({ status: 200 });
  }, 120_000);
});

describe("탈퇴 후 재가입 혜택", () => {
  it("식별값은 해시로만 남고, 자리표시 주소는 식별값이 아니다", () => {
    const keys = rejoinKeys({ email: " Buyer@Example.com ", phone: "010-1234-5678", kakaoId: null });
    expect(keys).toHaveLength(2);
    expect(keys.join()).not.toContain("buyer");
    expect(keys.join()).not.toContain("01012345678");
    expect(rejoinKeys({ email: "withdrawn-12@invalid", phone: "" })).toEqual([]);
    expect(rejoinKeys({ email: "buyer@example.com" })).toEqual([keys[0]]);
  });

  it("탈퇴하면 닉네임·관리자 메모가 지워지고, 같은 이메일로 다시 가입해도 가입 적립금을 또 주지 않는다", async () => {
    const pw = await hashPassword("buyer-password-1");
    const join = (email: string, phone: string) => createCustomer({ email, passwordHash: pw, kakaoId: null, name: "구매자", phone, nickname: "", marketing: { email: false, sms: false } });
    const first = await join("buyer@example.com", "01012345678");
    expect(await pointsOf(first.id)).toBe(3000);
    await db.update(customers).set({ nickname: "별명", adminMemo: "단골" }).where(eq(customers.id, first.id));

    await withdraw(first.id, "buyer-password-1");
    const [gone] = await db.select().from(customers).where(eq(customers.id, first.id));
    expect(gone.withdrawnAt).not.toBeNull();
    expect(gone.nickname).toBeNull();
    expect(gone.adminMemo).toBe("");
    expect(gone.email).not.toBe("buyer@example.com");
    expect(await recentlyWithdrawn({ email: "buyer@example.com" })).toBe(true);
    expect(await recentlyWithdrawn({ email: "someone-else@example.com" })).toBe(false);

    const again = await join("buyer@example.com", "01099990000");
    expect(again.id).not.toBe(first.id);
    expect(await pointsOf(again.id)).toBe(0);
    // 처음 가입하는 사람은 그대로 받는다
    const other = await join("new@example.com", "01055556666");
    expect(await pointsOf(other.id)).toBe(3000);
    expect(await db.$count(rateLimits, like(rateLimits.key, "rejoin:%"))).toBeGreaterThan(0);
  });
});

describe("자동 처리(크론)", () => {
  it("작업 하나가 실패해도 나머지는 돌고, 결과가 기록된다", async () => {
    const ran: string[] = [];
    const results = await runCronJobs([
      { name: "t.first", run: async () => (ran.push("first"), { done: 2 }) },
      {
        name: "t.broken",
        run: async () => {
          throw new Error("일부러 낸 오류");
        },
      },
      { name: "t.last", run: async () => void ran.push("last") },
    ]);
    expect(ran).toEqual(["first", "last"]);
    expect(results.map((r) => r.status)).toEqual(["ok", "failed", "ok"]);
    const rows = await db.select().from(cronRuns);
    expect(rows.find((r) => r.job === "t.broken")).toMatchObject({ ok: false, detail: { error: "일부러 낸 오류" } });
    expect(rows.find((r) => r.job === "t.first")).toMatchObject({ ok: true, detail: { done: 2 } });
    const last = await lastCronRuns();
    expect(last.map((r) => r.job).sort()).toEqual(["t.broken", "t.first", "t.last"]);
  });

  it("앞선 실행이 끝나지 않은 작업은 겹쳐 돌지 않고, 끝나면 다시 돈다", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const slow = runCronJob({ name: "t.slow", run: () => gate });
    await new Promise((r) => setTimeout(r, 50));
    let second = 0;
    expect((await runCronJob({ name: "t.slow", run: async () => void second++ })).status).toBe("skipped");
    expect(second).toBe(0);
    release();
    expect((await slow).status).toBe("ok");
    expect((await runCronJob({ name: "t.slow", run: async () => void second++ })).status).toBe("ok");
    expect(second).toBe(1);
  });
});

describe("오픈 전 점검", () => {
  const base = (over: Partial<LaunchInput> = {}): LaunchInput => ({
    settings: DEFAULT_SETTINGS,
    broken: [],
    revs: {},
    pages: {},
    categoryCount: 0,
    productCount: 0,
    orderCount: 0,
    lastCronAt: null,
    now: new Date("2026-12-15T03:00:00Z"),
    env: { production: true, cronSecret: false, mail: false, siteUrl: false, localUploads: true, issues: [] },
    ...over,
  });
  const byId = (input: LaunchInput) => Object.fromEntries(buildLaunchChecks(input).map((c) => [c.id, c]));

  it("막 설치한 쇼핑몰은 꼭 해야 하는 일이 모두 남아 있고, 고칠 화면으로 가는 링크가 있다", () => {
    const checks = buildLaunchChecks(base());
    const must = checks.filter((c) => c.level === "must");
    for (const id of ["shop-name", "company", "pay", "shipping", "legal-pages", "category", "product", "cron"]) {
      const c = must.find((x) => x.id === id);
      expect(c, id).toBeDefined();
      expect(c!.done, id).toBe(false);
      // 환경변수처럼 화면에서 고칠 수 없는 항목은 링크가 없다
      if (id !== "cron") expect(c!.href, id).toMatch(/^\/admin/);
    }
    expect(launchSummary(checks).ready).toBe(false);
    expect(new Set(checks.map((c) => c.id)).size).toBe(checks.length);
  });

  it("다 채우면 준비 완료가 되고, 데모 결제가 켜져 있거나 설정이 깨져 있으면 다시 막는다", () => {
    const now = new Date("2026-12-15T03:00:00Z");
    const settings: ShopSettings = {
      ...DEFAULT_SETTINGS,
      shopName: "오늘의 옷장",
      company: { ...DEFAULT_SETTINGS.company, name: "오늘의 옷장", ceo: "홍길동", bizNo: "123-45-67890", mailOrderNo: "제2026-서울-0001호", address: "서울시 어딘가 1", tel: "02-000-0000", email: "help@shop.test" },
      pay: { ...DEFAULT_SETTINGS.pay, bank: true, bankAccounts: ["국민은행 123-45-6789 홍길동"] },
      shipping: { ...DEFAULT_SETTINGS.shipping, baseFee: 3000, freeThreshold: 50_000 },
    };
    const pages = Object.fromEntries(["terms", "privacy", "delivery", "refund"].map((k) => [k, "충분히 긴 본문입니다. ".repeat(10)]));
    const full = base({
      settings,
      revs: { shipping: now.toISOString() },
      pages,
      categoryCount: 2,
      productCount: 5,
      orderCount: 1,
      lastCronAt: new Date(now.getTime() - 5 * 60_000),
      env: { production: true, cronSecret: true, mail: true, siteUrl: true, localUploads: false, issues: [] },
    });
    const ready = buildLaunchChecks(full);
    expect(ready.filter((c) => c.level === "must" && !c.done).map((c) => c.id)).toEqual([]);
    expect(launchSummary(ready).ready).toBe(true);

    expect(byId({ ...full, settings: { ...settings, pay: { ...settings.pay, demoMode: true } } })["pay-demo"]).toMatchObject({ level: "must", done: false });
    expect(byId({ ...full, broken: ["pay"] })["settings-broken"]).toMatchObject({ level: "must", done: false });
    // 자동 처리가 오래 멈춰 있으면 다시 할 일이 된다
    expect(byId({ ...full, lastCronAt: new Date(now.getTime() - 3 * 3_600_000) }).cron.done).toBe(false);
    // 약관 틀에 [채울 곳] 이 남아 있으면 아직이다
    expect(byId({ ...full, pages: { ...pages, terms: `${pages.terms} [상호] 는 …` } })["legal-pages"].done).toBe(false);
  });
});

describe("작은 도우미", () => {
  it("메뉴 건수 배지는 0 이면 붙지 않는다", () => {
    expect(navBadges({ wait: 0, ready: 0, issue: 0 })).toEqual({});
    expect(navBadges({ wait: 3, ready: 0, issue: 1 })).toEqual({ "/admin/orders/wait": 3, "/admin/orders/cancel": 1 });
  });

  it("대표 색 대비와 파생 색", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 0);
    expect(contrastRatio("#ffee55", "#ffffff")).toBeLessThan(READABLE_CONTRAST);
    expect(contrastRatio("#1f5c43", "#ffffff")).toBeGreaterThan(READABLE_CONTRAST);
    expect(mixHex("#000000", "#ffffff", 0.5)).toBe("#808080");
    expect(mixHex("색아님", "#ffffff", 0.5)).toBe("색아님");
    const tones = brandTones("#1d4ed8");
    expect(tones.brandSoft).toMatch(/^#[0-9a-f]{6}$/);
    expect(contrastRatio(tones.brandSoft, "#ffffff")).toBeLessThan(1.3);
  });

  it("픽셀 ID 는 관리자 화면 값이 먼저, 없으면 환경변수", () => {
    const none = DEFAULT_SETTINGS.integrations;
    expect(metaPixelIdOf(none, {})).toBe("");
    expect(metaPixelIdOf(none, { NEXT_PUBLIC_META_PIXEL_ID: "1234567890" })).toBe("1234567890");
    expect(metaPixelIdOf({ ...none, metaPixelId: "9876543210" }, { NEXT_PUBLIC_META_PIXEL_ID: "1234567890" })).toBe("9876543210");
    expect(metaPixelIdOf({ ...none, metaPixelId: "abc" }, {})).toBe("");
  });

  it("작업 기록: 이름을 풀어 쓰고, 로그인 실패·설정 변경이 남아 있다", async () => {
    expect(logActionLabel("member.export")).toBe("회원 파일 내려받기");
    expect(logActionLabel("auth.login_failed")).toBe("로그인 실패");
    expect(logActionLabel("order.items")).toBe("주문 상품 상태·수량 변경");
    expect(logActionLabel("order.bulk.shipped")).toBe("주문 일괄 처리 (배송)");
    expect(logActionLabel("review.reply")).toBe("후기 답글");
    expect(logActionLabel("review.bulk.show")).toBe("후기 일괄 처리 (노출)");
    expect(logActionLabel("member.coupon.give")).toBe("회원 쿠폰 지급");
    expect(logActionLabel("something.new")).toBe("something.new");
    expect(isExportAction("order.export")).toBe(true);
    expect(isExportAction("stats.rank.export")).toBe(true);
    expect(isExportAction("exporter.create")).toBe(false);
    expect(logTargetHref("order:20261215-AB12")).toBe("/admin/orders/20261215-AB12");
    expect(logTargetHref("admin:1")).toBeNull();
    expect(logTargetHref("order:../../x")).toBeNull();

    const failed = await listAdminLogs({ group: "auth", adminId: ownerId });
    expect(failed.rows.some((r) => r.action === "auth.login_failed")).toBe(true);
    expect(failed.rows.every((r) => r.adminEmail === "owner@shop.test")).toBe(true);
    const none = await listAdminLogs({ q: "100%_없는값" });
    expect(none.total).toBe(0);
    const day = await listAdminLogs({ from: "2000-01-01", to: "2000-01-02" });
    expect(day.total).toBe(0);
  });
});
