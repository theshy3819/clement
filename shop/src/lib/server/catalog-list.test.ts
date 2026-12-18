// 카탈로그 목록: SQL 판매가(= JS 판매가), 고객 화면 쪽 나눔·필터·자동 규칙 분류, 관리자 목록 쪽 나눔, 설정의 배지·종류.
// 실제 SQL 을 메모리 PGlite 에서 돌린다.
import { asc, eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { getCommerce } from "@/lib/commerce";
import { db, schema } from "@/lib/db";
import { discountRate } from "@/lib/format";
import { sellingPrice } from "@/lib/price-rules";
import { migrateTestDb } from "@/test/db";
import type { Admin } from "./admin/auth";
import { updateCategory } from "./admin/categories";
import { createProduct, getAdminProduct, listAdminProducts, updateProduct } from "./admin/products";
import { productInput } from "./admin/validation";
import { getBenefitRules, saveBenefit } from "./benefits";
import { AppError } from "./errors";
import { discountRateSql, sellingPriceSql } from "./selling-sql";
import { DEFAULT_SETTINGS, getSettings, parseSettingsPatch, resolveSettings, saveSettings } from "./settings";

const { products, productVariants, categories } = schema;
const HOUR = 3_600_000;
let admin: Admin;
const ids: Record<string, number> = {};

type Seed = { name: string; price: number; categoryId?: string; stock?: number; status?: "active" | "soldout" | "hidden"; badges?: string[]; brand?: string; sort?: number } & Partial<typeof products.$inferInsert>;

async function seed(key: string, s: Seed) {
  const { stock = 5, ...row } = s;
  const [p] = await db.insert(products).values({ categoryId: "living", status: "active", ...row }).returning({ id: products.id });
  await db.insert(productVariants).values({ productId: p.id, optionName: "기본", stock });
  ids[key] = p.id;
  return p.id;
}

const names = (list: { name: string }[]) => list.map((p) => p.name);
const page = (q: Parameters<ReturnType<typeof getCommerce>["getProductPage"]>[0]) => getCommerce().getProductPage(q);

beforeAll(async () => {
  await migrateTestDb();
  await db.execute(sql`alter table benefits alter column ends_at drop not null`);
  const [a] = await db.insert(schema.adminUsers).values({ email: "p12@example.com", passwordHash: "x", name: "관리자" }).returning({ id: schema.adminUsers.id });
  admin = { id: a.id, email: "p12@example.com", name: "관리자", role: "owner", permissions: {} as Admin["permissions"] };
  await db.insert(categories).values([
    { id: "living", name: "리빙", parentId: null },
    { id: "living-cup", name: "컵", parentId: "living" },
    { id: "food", name: "식품", parentId: null },
    { id: "deal", name: "특가", parentId: null, autoRule: { type: "discount", min: 15 }, accent: true },
    { id: "pick", name: "신상", parentId: null, autoRule: { type: "badge", value: "NEW" } },
    { id: "fresh", name: "새로 들어온", parentId: null, autoRule: { type: "new", days: 7 } },
    { id: "top", name: "잘 팔리는", parentId: null, autoRule: { type: "bestseller", days: 30 } },
  ]);
  const now = Date.now();
  // 정가만 · 상시 할인가 · 기간 할인(진행 중/끝남/시작 전, 정액/정률) · 0원 · 품절 · 숨김
  await seed("plain", { name: "가 머그", price: 10000, categoryId: "living-cup", badges: ["NEW"], brand: "한울", sort: 1 });
  await seed("sale", { name: "나 접시", price: 20000, salePrice: 15000, brand: "한울", sort: 2 });
  await seed("periodPct", { name: "다 수저", price: 9990, salePrice: 9000, saleType: "percent", saleValue: 33, saleStart: new Date(now - HOUR), saleEnd: new Date(now + HOUR), sort: 3 });
  await seed("periodAmt", { name: "라 도마", price: 30000, saleType: "amount", saleValue: 4500, saleStart: null, saleEnd: new Date(now + HOUR), sort: 4, badges: ["NEW", "지운배지"] });
  await seed("periodOver", { name: "마 냄비", price: 50000, salePrice: 45000, saleType: "percent", saleValue: 50, saleStart: new Date(now - 2 * HOUR), saleEnd: new Date(now - HOUR), sort: 5 });
  await seed("periodWait", { name: "바 주전자", price: 40000, saleType: "amount", saleValue: 39000, saleStart: new Date(now + HOUR), saleEnd: null, sort: 6 });
  await seed("soldout", { name: "사 과자", price: 3000, categoryId: "food", stock: 0, sort: 7 });
  await seed("soldoutStatus", { name: "아 사탕", price: 1000, categoryId: "food", status: "soldout", sort: 8 });
  await seed("hidden", { name: "자 숨긴 상품", price: 7000, status: "hidden", sort: 9 });
  await seed("excluded", { name: "차 혜택 제외 차", price: 8000, categoryId: "food", benefitExcluded: true, sort: 10 });
  await seed("old", { name: "카 오래된 컵", price: 12345, categoryId: "living-cup", createdAt: new Date(now - 30 * 24 * HOUR), sort: 11 });
  await seed("deleted", { name: "타 지운 상품", price: 5000, status: "hidden", deletedAt: new Date(), sort: 12 });
});

describe("SQL 판매가는 JS 판매가(sellingPrice)와 같다", () => {
  const compare = async () => {
    const rules = await getBenefitRules();
    const now = new Date();
    const selling = sellingPriceSql(rules, now);
    const rows = await db.select({ p: products, selling, rate: discountRateSql(selling) }).from(products).orderBy(asc(products.id));
    expect(rows.length).toBeGreaterThan(10);
    for (const r of rows) {
      const js = sellingPrice(r.p, rules, now.getTime()).price;
      expect([r.p.name, r.selling]).toEqual([r.p.name, js]);
      expect([r.p.name, r.rate]).toEqual([r.p.name, discountRate(r.p.price, js < r.p.price ? js : undefined)]);
    }
    return Object.fromEntries(rows.map((r) => [r.p.id, r.selling]));
  };

  it("혜택이 없을 때: 기간 할인(진행 중만) · 상시 할인가 · 정가", async () => {
    const got = await compare();
    expect(got[ids.plain]).toBe(10000);
    expect(got[ids.sale]).toBe(15000);
    expect(got[ids.periodPct]).toBe(6693); // 9990 × 67% = 6693.3
    expect(got[ids.periodAmt]).toBe(25500);
    expect(got[ids.periodOver]).toBe(45000);
    expect(got[ids.periodWait]).toBe(40000);
  });

  it("혜택이 여럿일 때: 대상(전체·고른 상품·뺀 상품)·단위 반올림·시작 전 혜택·혜택 제외 상품", async () => {
    const base = { active: true, startsAt: new Date(Date.now() - HOUR), endsAt: null, categoryIds: [] as string[], productIds: [] as number[] };
    await saveBenefit(null, { ...base, name: "전체 7% 100원 내림", type: "percent", value: 7, unit: 100, rounding: "floor", scope: "all" });
    await saveBenefit(null, { ...base, name: "고른 상품 3,333원 올림", type: "amount", value: 3333, unit: 10, rounding: "ceil", scope: "items", productIds: [ids.plain, ids.periodOver, ids.soldoutStatus] });
    await saveBenefit(null, { ...base, name: "뺀 상품 말고 12% 반올림", type: "percent", value: 12, unit: 1000, rounding: "round", scope: "exclude", productIds: [ids.sale, ids.old] });
    await saveBenefit(null, { ...base, name: "식품 20%", type: "percent", value: 20, unit: 1, rounding: "round", scope: "category", categoryIds: ["food"] });
    await saveBenefit(null, { ...base, name: "아직 시작 전 90%", startsAt: new Date(Date.now() + HOUR), type: "percent", value: 90, unit: 1, rounding: "round", scope: "all" });
    const got = await compare();
    // 정가 1,000원에서 3,333원을 깎으면 0원 (음수가 되지 않는다)
    expect(got[ids.soldoutStatus]).toBe(0);
    // 혜택 제외 상품은 정가 그대로
    expect(got[ids.excluded]).toBe(8000);
    // 뺀 상품에는 12% 가 걸리지 않고 전체 7% 만: 12345 × 93% = 11480.85 → 100원 내림
    expect(got[ids.old]).toBe(11400);
  });
});

describe("고객 화면 목록 (쪽 나눔 · 정렬 · 필터)", () => {
  it("판매 중·품절 상품만, 진열 순서대로 쪽을 나눈다 (품절은 맨 뒤)", async () => {
    const all = await page({ size: 4 });
    expect(all).toMatchObject({ total: 10, page: 1, pages: 3 });
    expect(names(all.products)).toEqual(["가 머그", "나 접시", "다 수저", "라 도마"]);
    const last = await page({ size: 4, page: 3 });
    // 품절(재고 0 · 판매 상태 품절)은 진열 순서가 앞이어도 맨 뒤로 간다
    expect(names(last.products)).toEqual(["사 과자", "아 사탕"]);
    // 범위를 넘는 쪽은 마지막 쪽으로
    expect((await page({ size: 4, page: 99 })).page).toBe(3);
    // 쪽을 이어 붙이면 전체 목록과 같다 (빠지거나 겹치는 상품이 없다)
    const joined = [...all.products, ...(await page({ size: 4, page: 2 })).products, ...last.products];
    expect(names(joined)).toEqual(names(await getCommerce().getProducts()));
  });

  it("가격순은 지금 판매가(할인·혜택 반영)로 정렬하고, 가격 범위도 판매가로 거른다", async () => {
    const asc = await page({ sort: "price_asc" });
    // 품절은 아무리 싸도/비싸도 맨 뒤, 판매 중끼리·품절끼리 가격순
    const priceOf = (p: (typeof asc.products)[number]) => p.salePrice ?? p.price;
    const selling = asc.products.filter((p) => !p.soldOut);
    const soldOut = asc.products.filter((p) => p.soldOut);
    expect(names(soldOut)).toEqual(["아 사탕", "사 과자"]);
    expect(asc.products).toEqual([...selling, ...soldOut]);
    expect(selling.map(priceOf)).toEqual([...selling.map(priceOf)].sort((a, b) => a - b));
    const desc = await page({ sort: "price_desc" });
    const byDesc = (list: typeof asc.products) => [...list].sort((a, b) => priceOf(b) - priceOf(a)).map((p) => p.id);
    expect(desc.products.map((p) => p.id)).toEqual([...byDesc(selling), ...byDesc(soldOut)]);
    const mid = await page({ priceMin: 5000, priceMax: 9000 });
    expect(mid.total).toBeGreaterThan(0);
    for (const p of mid.products) {
      expect(p.salePrice ?? p.price).toBeGreaterThanOrEqual(5000);
      expect(p.salePrice ?? p.price).toBeLessThanOrEqual(9000);
    }
    // 정가 9,990원짜리가 기간 할인으로 범위에 든다 / 정가 10,000원 머그는 혜택가로 든다
    expect(names(mid.products)).toContain("다 수저");
    expect(mid.total).toBe(asc.products.filter((p) => (p.salePrice ?? p.price) >= 5000 && (p.salePrice ?? p.price) <= 9000).length);
  });

  it("품절 제외 · 배지 · 브랜드 · 신상품순", async () => {
    const stock = await page({ inStock: true });
    expect(names(stock.products)).not.toContain("사 과자");
    expect(names(stock.products)).not.toContain("아 사탕");
    expect(stock.products.every((p) => !p.soldOut)).toBe(true);
    expect(stock.total).toBe(8);
    expect(names((await page({ badge: "NEW" })).products)).toEqual(["가 머그", "라 도마"]);
    expect(names((await page({ brand: "한울" })).products)).toEqual(["가 머그", "나 접시"]);
    expect((await page({ brand: "없는 브랜드" })).total).toBe(0);
    const newest = await page({ sort: "new", size: 3 });
    expect(newest.products.map((p) => Number(p.id))).toEqual([ids.old, ids.excluded, ids.periodWait]);
    // 신상품순도 품절은 맨 뒤에 (품절끼리 최신순)
    const allNew = await page({ sort: "new" });
    expect(allNew.products.slice(-2).map((p) => Number(p.id))).toEqual([ids.soldoutStatus, ids.soldout]);
  });

  it("진열 고정한 상품도 품절이면 분류 목록 맨 뒤로 간다", async () => {
    await db.insert(schema.categoryPins).values([
      { categoryId: "food", productId: ids.soldoutStatus, sort: 1 },
      { categoryId: "food", productId: ids.excluded, sort: 2 },
    ]);
    try {
      expect(names((await page({ categoryId: "food" })).products)).toEqual(["차 혜택 제외 차", "아 사탕", "사 과자"]);
      expect(names(await getCommerce().getProducts({ categoryId: "food" }))).toEqual(["차 혜택 제외 차", "아 사탕", "사 과자"]);
    } finally {
      await db.delete(schema.categoryPins).where(eq(schema.categoryPins.categoryId, "food"));
    }
  });

  it("분류는 하위 분류까지, 검색은 단어가 모두 든 상품만 (빈 검색어는 결과 없음)", async () => {
    expect(names((await page({ categoryId: "living-cup" })).products)).toEqual(["가 머그", "카 오래된 컵"]);
    expect((await page({ categoryId: "living" })).total).toBe(7);
    expect((await page({ categoryId: "없는분류" })).total).toBe(0);
    expect(names((await page({ search: "오래된 컵" })).products)).toEqual(["카 오래된 컵"]);
    expect(names((await page({ search: "한울" })).products)).toEqual(["가 머그", "나 접시"]);
    expect((await page({ search: "숨긴" })).total).toBe(0);
    expect((await page({ search: "  " })).total).toBe(0);
    expect((await page({ search: "100%_" })).total).toBe(0);
    // 필터를 겹친다
    expect(names((await page({ categoryId: "food", inStock: true, priceMax: 9000 })).products)).toEqual(["차 혜택 제외 차"]);
    expect((await page({ categoryId: "food", inStock: true, priceMax: 7000 })).total).toBe(0);
  });

  it("상품의 배지는 설정 목록에 있는 것만, 글자와 함께 나온다", async () => {
    const p = (await page({ badge: "NEW" })).products.find((x) => x.name === "라 도마")!;
    expect(p.badges).toEqual([{ id: "NEW", text: "NEW" }]);
  });
});

describe("자동 규칙 분류", () => {
  it("할인율 규칙: 지금 할인율이 기준 이상인 상품이 할인율 높은 순으로", async () => {
    const deal = await page({ categoryId: "deal" });
    expect(deal.total).toBeGreaterThan(0);
    const rates = deal.products.map((p) => discountRate(p.price, p.salePrice));
    for (const r of rates) expect(r).toBeGreaterThanOrEqual(15);
    // 할인율 높은 순 (품절은 할인율과 상관없이 맨 뒤)
    const selling = deal.products.filter((p) => !p.soldOut).map((p) => discountRate(p.price, p.salePrice));
    expect(selling).toEqual([...selling].sort((a, b) => b - a));
    expect(deal.products.map((p) => !!p.soldOut)).toEqual([...deal.products.map((p) => !!p.soldOut)].sort((a, b) => Number(a) - Number(b)));
    // 전체 목록에서 15% 이상인 상품과 같은 집합
    const all = await getCommerce().getProducts();
    expect(names(deal.products).sort()).toEqual(names(all.filter((p) => discountRate(p.price, p.salePrice) >= 15)).sort());
    // getProducts(분류) 와 쪽 목록이 같은 순서
    expect(names(await getCommerce().getProducts({ categoryId: "deal" }))).toEqual(names(deal.products));
  });

  it("배지 · 신상품 규칙, 그리고 직접 넣은 상품도 함께 보인다", async () => {
    expect(names((await page({ categoryId: "pick" })).products)).toEqual(["가 머그", "라 도마"]);
    const fresh = names((await page({ categoryId: "fresh" })).products);
    expect(fresh).not.toContain("카 오래된 컵");
    expect(fresh).toContain("가 머그");
    expect(fresh).not.toContain("자 숨긴 상품");
    await db.update(products).set({ categoryId: "pick" }).where(eq(products.id, ids.old));
    expect(names((await page({ categoryId: "pick" })).products).sort()).toEqual(["가 머그", "라 도마", "카 오래된 컵"]);
    await db.update(products).set({ categoryId: "living-cup" }).where(eq(products.id, ids.old));
  });

  it("판매량 규칙: 최근 팔린 상품만, 많이 팔린 순으로 (취소 주문은 세지 않는다)", async () => {
    expect((await page({ categoryId: "top" })).total).toBe(0);
    const [o] = await db
      .insert(schema.orders)
      .values({ orderNo: "P12-1", ordererName: "가", ordererPhone: "01000000000", recipientName: "가", recipientPhone: "01000000000", zipcode: "00000", address1: "주소", subtotal: 0, shippingFee: 0, total: 0, expiresAt: new Date() })
      .returning({ id: schema.orders.id });
    const variantOf = async (pid: number) => (await db.select({ id: productVariants.id }).from(productVariants).where(eq(productVariants.productId, pid)))[0].id;
    const line = async (key: string, quantity: number, status: "paid" | "cancelled") =>
      db.insert(schema.orderItems).values({ orderId: o.id, productId: ids[key], variantId: await variantOf(ids[key]), productName: key, optionName: "기본", unitPrice: 1000, quantity, lineTotal: 1000 * quantity, status });
    await line("sale", 1, "paid");
    await line("plain", 2, "paid");
    await line("periodAmt", 9, "cancelled");
    expect(names((await page({ categoryId: "top" })).products)).toEqual(["가 머그", "나 접시"]);
  });

  it("배지 규칙은 설정에 있는 배지로만 저장된다", async () => {
    await expect(updateCategory("pick", { autoRule: { type: "badge", value: "NOPE" } })).rejects.toBeInstanceOf(AppError);
    await updateCategory("pick", { autoRule: { type: "badge", value: "BEST" }, accent: true });
    const [row] = await db.select().from(categories).where(eq(categories.id, "pick"));
    expect(row).toMatchObject({ autoRule: { type: "badge", value: "BEST" }, accent: true });
    await updateCategory("pick", { autoRule: null });
    expect((await db.select().from(categories).where(eq(categories.id, "pick")))[0].autoRule).toBeNull();
    // 규칙을 지우면 직접 넣은 상품만 (없음)
    expect((await page({ categoryId: "pick" })).total).toBe(0);
  });
});

describe("관리자 상품 목록 (SQL 쪽 나눔)", () => {
  it("쪽마다 그 쪽의 줄만 읽고, 전체 건수·쪽 수를 준다 (숨긴 상품 포함, 휴지통 제외)", async () => {
    const first = await listAdminProducts({}, { size: 5 });
    expect(first).toMatchObject({ total: 11, page: 1, pages: 3 });
    expect(first.rows).toHaveLength(5);
    const rest = [...(await listAdminProducts({}, { size: 5, page: 2 })).rows, ...(await listAdminProducts({}, { size: 5, page: 3 })).rows];
    const all = [...first.rows, ...rest].map((r) => r.id);
    expect(new Set(all).size).toBe(11);
    expect(all).not.toContain(ids.deleted);
    expect((await listAdminProducts({}, { size: 5, page: 99 })).page).toBe(3);
  });

  it("판매가·재고·이름 정렬이 쪽을 넘어 이어진다", async () => {
    const collect = async (sort: Parameters<typeof listAdminProducts>[1] extends infer O ? (O extends { sort?: infer S } ? S : never) : never) => {
      const out = [];
      for (let p = 1; p <= 3; p++) out.push(...(await listAdminProducts({}, { sort, size: 4, page: p })).rows);
      return out;
    };
    const byPrice = (await collect("price")).map((r) => r.sellingPrice);
    expect(byPrice).toEqual([...byPrice].sort((a, b) => a - b));
    const byPriceDesc = (await collect("-price")).map((r) => r.sellingPrice);
    expect(byPriceDesc).toEqual([...byPriceDesc].sort((a, b) => b - a));
    const byStock = (await collect("stock")).map((r) => r.totalStock);
    expect(byStock).toEqual([...byStock].sort((a, b) => a - b));
    const byName = (await collect("name")).map((r) => r.name);
    expect(byName).toEqual([...byName].sort((a, b) => a.localeCompare(b, "ko")));
  });

  it("줄의 판매가·혜택 이름은 JS 계산과 같고, 조건은 SQL 로 거른다", async () => {
    const rules = await getBenefitRules();
    const { rows } = await listAdminProducts({}, { size: 200 });
    for (const r of rows) {
      const [p] = await db.select().from(products).where(eq(products.id, r.id));
      const s = sellingPrice(p, rules);
      expect([r.name, r.sellingPrice, r.benefitName]).toEqual([r.name, s.price, s.benefit?.name ?? null]);
    }
    expect((await listAdminProducts({ badge: "NEW" })).rows.map((r) => r.name).sort()).toEqual(["가 머그", "라 도마"]);
    expect((await listAdminProducts({ status: "hidden" })).rows.map((r) => r.name)).toEqual(["자 숨긴 상품"]);
    expect((await listAdminProducts({ soldout: "y" })).rows.map((r) => r.name).sort()).toEqual(["사 과자", "아 사탕"]);
    expect((await listAdminProducts({ kind: "general" })).total).toBe(11);
    expect((await listAdminProducts({ kind: "snack" })).total).toBe(0);
    expect((await listAdminProducts({ category: "food" })).total).toBe(3);
    expect((await listAdminProducts({ q: "컵" })).rows.map((r) => r.name)).toEqual(["카 오래된 컵"]);
  });
});

describe("설정의 배지 · 상품 종류", () => {
  it("예전 모양(배지별 색)으로 저장된 배지는 목록으로 읽는다", () => {
    const { settings, broken } = resolveSettings({ badges: { NEW: { bg: "#000000", fg: "#ffffff" }, HOT: { bg: "#ff0000", fg: "#ffffff" } } });
    expect(broken).not.toContain("badges");
    expect(settings.badges.find((b) => b.id === "NEW")).toMatchObject({ bg: "#000000", fg: "#ffffff", text: "NEW" });
    expect(settings.badges.map((b) => b.id)).toContain("HOT");
  });

  it("처음 값: 종류는 '일반' 하나, 배지에 업종 배지가 없다", () => {
    expect(DEFAULT_SETTINGS.productKinds).toHaveLength(1);
    expect(DEFAULT_SETTINGS.productKinds[0]).toMatchObject({ id: "general", label: "일반" });
    expect(JSON.stringify(DEFAULT_SETTINGS.badges)).not.toMatch(/배송/);
  });

  it("배지·종류 저장 값을 검사한다 (겹치는 id · 모르는 고시 틀 · 색 형식)", () => {
    const badge = { id: "EVENT", label: "행사", text: "EVENT", bg: "#000000", fg: "#ffffff" };
    expect(parseSettingsPatch({ badges: [badge] }).badges).toEqual([badge]);
    expect(parseSettingsPatch({ badges: [] }).badges).toEqual([]);
    expect(() => parseSettingsPatch({ badges: [badge, badge] })).toThrow();
    expect(() => parseSettingsPatch({ badges: [{ ...badge, id: "나쁜 id" }] })).toThrow();
    expect(() => parseSettingsPatch({ badges: [{ ...badge, bg: "red" }] })).toThrow();
    expect(parseSettingsPatch({ productKinds: [{ id: "snack", label: "간식", notice: "food", sizeGuide: "" }] }).productKinds).toEqual([{ id: "snack", label: "간식", notice: "food", sizeGuide: "" }]);
    expect(() => parseSettingsPatch({ productKinds: [{ id: "snack", label: "간식", notice: "없는틀" }] })).toThrow();
    expect(() => parseSettingsPatch({ productKinds: [{ id: "snack", label: "간식", sizeGuide: "없는틀" }] })).toThrow();
    expect(() => parseSettingsPatch({ productKinds: [] })).toThrow();
  });

  it("상품의 종류·배지는 설정 목록에 있는 값만 저장된다", async () => {
    const input = (over: Record<string, unknown>) =>
      productInput.parse({ name: "종류 검사", categoryId: "food", price: 1000, status: "hidden", optionSubjects: [], variants: [{ values: [], optionName: "기본", stock: 1, active: true }], supplies: [], ...over });
    await expect(createProduct(admin, input({ kind: "snack" }))).rejects.toBeInstanceOf(AppError);
    // 목록에 없는 배지는 오류 대신 버린다 (설정에서 지운 배지가 폼에 남아 따라 들어온 경우)
    const plain = await createProduct(admin, input({ code: "P12-PLAIN", badges: ["EVENT", "NEW", "NEW"] }));
    expect((await getAdminProduct(plain))!.badges).toEqual(["NEW"]);
    const current = await getSettings();
    await saveSettings(admin.id, {
      ...current,
      productKinds: [...current.productKinds, { id: "snack", label: "간식", notice: "food", sizeGuide: "" }],
      badges: [...current.badges, { id: "EVENT", label: "행사", text: "EVENT", bg: "#000000", fg: "#ffffff" }],
    });
    const id = await createProduct(admin, input({ kind: "snack", badges: ["EVENT"] }));
    expect(await getAdminProduct(id)).toMatchObject({ kind: "snack", badges: ["EVENT"] });
    // 설정에서 종류를 지운 뒤에도, 그 상품을 종류를 바꾸지 않고 다시 저장할 수 있다
    await saveSettings(admin.id, current);
    await updateProduct(admin, id, input({ kind: "snack", name: "종류 검사 2" }));
    expect(await getAdminProduct(id)).toMatchObject({ kind: "snack", name: "종류 검사 2" });
  });
});
