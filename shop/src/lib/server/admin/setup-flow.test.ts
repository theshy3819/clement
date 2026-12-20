// 설치 마법사가 부르는 API 를 차례로 불러 본다 (브라우저만으로: 대표 계정 → 쇼핑몰 → 사업자 정보 → 배송 → 무통장 계좌 → 첫 분류).
// 스크립트(admin:create)나 DB 손질 없이 이 순서만으로 '오픈 전 점검'의 해당 항목이 채워지는지 본다.
import { NextRequest } from "next/server";
import { beforeAll, describe, expect, it, vi } from "vitest";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (k: string) => (jar.has(k) ? { value: jar.get(k)! } : undefined), set: (k: string, v: string) => void jar.set(k, v), delete: (k: string) => void jar.delete(k) }),
  headers: async () => new Headers(),
}));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), connection: async () => {}, after: (fn: () => unknown) => void fn }));

import { POST as postLogin } from "@/app/api/admin/auth/login/route";
import { POST as postCategory } from "@/app/api/admin/categories/route";
import { GET as getLaunch } from "@/app/api/admin/launch-check/route";
import { GET as getSettingsRoute, PATCH as patchSettings } from "@/app/api/admin/settings/route";
import { POST as postSetup } from "@/app/api/admin/setup/route";
import { COOKIES } from "@/lib/app-keys";
import { db, schema } from "@/lib/db";
import { migrateTestDb } from "@/test/db";
import { DEFAULT_SETTINGS } from "../settings";
import { hasAnyAdmin } from "./setup";
import type { LaunchCheck } from "./launch-check";

const HOST = "shop.test";
const req = (path: string, method: string, body?: unknown, headers: Record<string, string> = {}) =>
  new NextRequest(`https://${HOST}${path}`, {
    method,
    headers: { host: HOST, origin: `https://${HOST}`, "content-type": "application/json", "x-forwarded-for": "203.0.113.7", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const json = async (res: Response) => ({ status: res.status, body: (await res.json()) as Record<string, never> });
const checksById = async () => {
  const { status, body } = await json(await getLaunch(req("/api/admin/launch-check", "GET")));
  expect(status).toBe(200);
  return Object.fromEntries((body.checks as LaunchCheck[]).map((c) => [c.id, c]));
};

beforeAll(async () => {
  await migrateTestDb();
});

describe("설치 마법사 흐름", () => {
  it("관리자가 없을 때는 설정 API 가 로그인 없이 열리지 않는다", async () => {
    expect(await hasAnyAdmin()).toBe(false);
    expect((await patchSettings(req("/api/admin/settings", "PATCH", { sections: { shopName: "남의 가게" } }))).status).toBe(401);
    expect((await getLaunch(req("/api/admin/launch-check", "GET"))).status).toBe(401);
  });

  it("다른 사이트에서 보낸 요청, 약한 비밀번호, 틀린 설치 확인 값으로는 대표 계정이 만들어지지 않는다", async () => {
    vi.stubEnv("SETUP_TOKEN", "install-token-1234");
    const input = { email: "owner@shop.test", name: "대표", password: "correct-horse-1", token: "install-token-1234" };
    expect((await postSetup(req("/api/admin/setup", "POST", input, { origin: "https://evil.test" }))).status).toBe(403);
    expect((await postSetup(req("/api/admin/setup", "POST", { ...input, password: "short" }))).status).toBe(400);
    expect(await json(await postSetup(req("/api/admin/setup", "POST", { ...input, token: "wrong" })))).toMatchObject({ status: 403, body: { error: { code: "WRONG_SETUP_TOKEN" } } });
    expect(await hasAnyAdmin()).toBe(false);
    expect(jar.size).toBe(0);
  });

  it("1단계: 대표 계정을 만들면 바로 로그인된다. 두 번째 요청은 409", async () => {
    const input = { email: "Owner@Shop.test", name: "대표", password: "correct-horse-1", token: "install-token-1234" };
    const made = await json(await postSetup(req("/api/admin/setup", "POST", input)));
    expect(made).toMatchObject({ status: 201, body: { admin: { email: "owner@shop.test", role: "owner" } } });
    expect(jar.get(COOKIES.admin)).toBeTruthy();
    expect(await json(await postSetup(req("/api/admin/setup", "POST", { ...input, email: "second@shop.test" })))).toMatchObject({ status: 409, body: { error: { code: "SETUP_DONE" } } });
    expect(await db.$count(schema.adminUsers)).toBe(1);
    const logs = await db.select().from(schema.adminLogs);
    expect(logs.map((l) => l.action)).toEqual(expect.arrayContaining(["setup.owner_created", "auth.login"]));
    vi.unstubAllEnvs();
  });

  it("2~6단계: 쇼핑몰 이름·색 → 사업자 정보 → 배송비 → 무통장 계좌 → 첫 분류. 단계마다 그 구역만 저장된다", async () => {
    const before = await checksById();
    for (const id of ["shop-name", "company", "pay", "shipping", "category", "product"]) expect(before[id].done, id).toBe(false);

    const save = async (sections: Record<string, unknown>) => json(await patchSettings(req("/api/admin/settings", "PATCH", { sections, force: true })));
    // 쇼핑몰
    expect((await save({ shopName: "오늘의 옷장", branding: { ...DEFAULT_SETTINGS.branding, tagline: "매일 입기 좋은 옷" }, theme: { ...DEFAULT_SETTINGS.theme, brand: "#1f5c43" } })).status).toBe(200);
    // 사업자 정보 (계좌를 아직 넣지 않았어도 저장된다)
    const company = { ...DEFAULT_SETTINGS.company, name: "오늘의 옷장", ceo: "홍길동", bizNo: "123-45-67890", mailOrderNo: "제2026-서울-0001호", address: "서울시 어딘가 1", tel: "02-000-0000", email: "help@shop.test" };
    expect((await save({ company })).status).toBe(200);
    // 배송
    expect((await save({ shipping: { ...DEFAULT_SETTINGS.shipping, baseFee: 3000, freeThreshold: 50_000, returnFee: 3000 } })).status).toBe(200);
    // 결제: 계좌 없이 무통장입금을 켜면 거절, 계좌를 넣으면 켜진다
    expect((await save({ pay: { ...DEFAULT_SETTINGS.pay, bank: true, bankAccounts: [] } })).status).toBe(400);
    expect((await save({ pay: { ...DEFAULT_SETTINGS.pay, bank: true, bankAccounts: ["국민은행 123-45-6789 홍길동"] } })).status).toBe(200);
    // 첫 분류
    const cat = await json(await postCategory(req("/api/admin/categories", "POST", { parentId: null, name: "상의", slug: "tops" })));
    expect(cat.status).toBe(201);

    const state = await json(await getSettingsRoute(req("/api/admin/settings", "GET")));
    expect(state.body.settings).toMatchObject({ shopName: "오늘의 옷장", company: { ceo: "홍길동" }, shipping: { baseFee: 3000 }, pay: { bank: true, bankAccounts: ["국민은행 123-45-6789 홍길동"] }, theme: { brand: "#1f5c43" } });
    expect(state.body.broken).toEqual([]);

    const after = await checksById();
    for (const id of ["shop-name", "company", "pay", "shipping", "category"]) expect(after[id].done, id).toBe(true);
    // 남은 것은 첫 상품 (마법사의 마지막 화면이 상품 등록으로 보낸다)
    expect(after.product).toMatchObject({ done: false, href: "/admin/products/new" });
  });

  it("알 수 없는 구역이나 형식이 틀린 값은 저장하지 않는다", async () => {
    const bad = async (body: unknown) => (await patchSettings(req("/api/admin/settings", "PATCH", body))).status;
    expect(await bad({ sections: { nope: 1 } })).toBe(400);
    expect(await bad({ sections: { theme: { ...DEFAULT_SETTINGS.theme, brand: "red; background:url(x)" } } })).toBe(400);
    expect(await bad({ shopName: "구역 없이 보낸 값" })).toBe(400);
    expect((await patchSettings(req("/api/admin/settings", "PATCH", { sections: { shopName: "x" } }, { origin: "https://evil.test" }))).status).toBe(403);
  });

  it("로그인 API: 없는 이메일과 있는 이메일이 같은 횟수에 같은 응답 (상태·코드·문구)", async () => {
    jar.clear();
    const attempt = async (email: string, ip: string) => {
      const { status, body } = await json(await postLogin(req("/api/admin/auth/login", "POST", { email, password: "wrong-password-0" }, { "x-forwarded-for": ip })));
      return { status, error: body.error };
    };
    const real = [];
    const ghost = [];
    for (let i = 0; i < 7; i++) {
      real.push(await attempt("owner@shop.test", "198.51.100.1"));
      ghost.push(await attempt("nobody@shop.test", "198.51.100.2"));
    }
    expect(real).toEqual(ghost);
    expect(real.map((r) => r.status)).toEqual([401, 401, 401, 401, 401, 423, 423]);
    expect(jar.size).toBe(0);
  });
});
