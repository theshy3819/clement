// 관리자 상품: 옵션 삭제·엑셀 재등록, 휴지통에 든 상품이 빠지는 곳, 관련상품(양방향·한도), 진열 고정 유지, 끝나는 날 없는 혜택.
// 실제 SQL 을 메모리 PGlite 에서 돌린다.
import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { MAX_RELATED } from "@/lib/product-relations";
import { bestBenefit } from "@/lib/price-rules";
import { db, schema } from "@/lib/db";
import { migrateTestDb } from "@/test/db";
import { getBenefitRules, benefitState, getAdminBenefit, groupDiscounts, listDiscountGroups, saveBenefit } from "../benefits";
import { getCommerce } from "@/lib/commerce";
import { AppError } from "../errors";
import { keywordText, matchesSearch, searchProducts } from "../search";
import type { Admin } from "./auth";
import { listAdminCategories } from "./categories";
import { listCategoryDisplay, savePins } from "./category-pins";
import { commitKeywordImport, previewKeywordImport } from "./keyword-import";
import { commitImport, previewImport } from "./product-import";
import {
  copyProduct,
  countTrashedProducts,
  createProduct,
  deleteProduct,
  getAdminProduct,
  listAdminProducts,
  listProductStock,
  listStock,
  restoreProducts,
  searchAdminProducts,
  updateProduct,
} from "./products";
import { productInput, type ProductInput } from "./validation";

const { products, productVariants, productRelations, categoryPins } = schema;

let admin: Admin;
const csv = (lines: string[]) => Buffer.from(`\uFEFF${lines.join("\r\n")}\r\n`, "utf8");

/** 수정 화면이 보내는 모양 (추가옵션을 늘 함께 보낸다) */
const screen = (name: string, colors: string[] | null, over: Record<string, unknown> = {}): ProductInput =>
  productInput.parse({
    name,
    categoryId: "top-sub",
    price: 10000,
    status: "hidden",
    ...(colors
      ? { optionSubjects: ["색상"], variants: colors.map((c) => ({ values: [c], stock: 5, active: true })) }
      : { optionSubjects: [], variants: [{ values: [], optionName: "기본", stock: 5, active: true }] }),
    supplies: [],
    ...over,
  });

const optionNames = async (id: number) => (await getAdminProduct(id))!.variants.filter((v) => v.kind === "option").map((v) => `${v.optionName}${v.active ? "" : "(미노출)"}`);
const relatedOf = async (id: number) => (await getAdminProduct(id))!.related.map((r) => r.id);
const fail = async (p: Promise<unknown>) => {
  try {
    await p;
    return null;
  } catch (e) {
    if (e instanceof AppError) return { status: e.status, message: e.message };
    throw e;
  }
};

beforeAll(async () => {
  await migrateTestDb();
  // 혜택 종료일을 비울 수 있게 한 스키마 변경 (마이그레이션을 다시 만들기 전에도 돌도록, 이미 풀려 있으면 아무 일도 없다)
  await db.execute(sql`alter table benefits alter column ends_at drop not null`);
  const [a] = await db.insert(schema.adminUsers).values({ email: "p05@example.com", passwordHash: "x", name: "관리자" }).returning({ id: schema.adminUsers.id });
  admin = { id: a.id, email: "p05@example.com", name: "관리자", role: "owner", permissions: {} as Admin["permissions"] };
  await db.insert(schema.categories).values([
    { id: "top", name: "대분류", parentId: null },
    { id: "top-sub", name: "소분류", parentId: "top" },
    { id: "etc", name: "기타", parentId: null },
  ]);
});

describe("옵션 삭제 (화면) 와 엑셀 재등록", () => {
  let id = 0;

  it("화면에서 뺀 조합은 '지운 줄'이 되어 다시 열어도 나오지 않고, 화면에 '지웠다'고 알려 준다", async () => {
    id = await createProduct(admin, screen("옵션 상품", ["블랙", "화이트", "레드"], { code: "OPT-1" }));
    expect(await optionNames(id)).toEqual(["블랙", "화이트", "레드"]);
    await updateProduct(admin, id, screen("옵션 상품", ["블랙", "화이트"], { code: "OPT-1" }));
    const p = (await getAdminProduct(id))!;
    expect(p.variants.map((v) => v.optionName)).toEqual(["블랙", "화이트"]);
    // [모든 옵션 품목추가] 가 이 목록의 조합을 되살리지 않는다 (OptionEditor)
    expect(p.removedOptions).toEqual([["레드"]]);
    // 다시 저장해도 그대로
    await updateProduct(admin, id, screen("옵션 상품", ["블랙", "화이트"], { code: "OPT-1" }));
    expect((await getAdminProduct(id))!.removedOptions).toEqual([["레드"]]);
  });

  it("지운 조합의 재고 줄은 재고 관리에도 나오지 않는다", async () => {
    const stock = await listStock({ q: "옵션 상품" });
    expect(stock.rows.map((r) => r.optionName).sort()).toEqual(["블랙", "화이트"]);
  });

  it("미노출로 둔 줄은 지운 줄이 아니다: 다시 열면 미노출 줄로 나온다", async () => {
    const input = screen("옵션 상품", ["블랙", "화이트"], { code: "OPT-1" });
    input.variants[1].active = false;
    await updateProduct(admin, id, input);
    expect(await optionNames(id)).toEqual(["블랙", "화이트(미노출)"]);
    expect((await getAdminProduct(id))!.removedOptions).toEqual([["레드"]]);
  });

  it("엑셀에서 빠진 옵션은 미노출만 되고 (지운 줄이 아님), 화면에서 지운 옵션은 엑셀에 없으면 지운 채로 남는다", async () => {
    const file = csv(["상품명,상품코드,분류,상품종류,정가,옵션명,재고", "옵션 상품,OPT-1,top-sub,일반,10000,색상{화이트},7"]);
    expect((await previewImport(file)).errors).toEqual([]);
    expect(await commitImport(admin, file, {})).toEqual({ created: 0, updated: 1 });
    expect(await optionNames(id)).toEqual(["블랙(미노출)", "화이트"]);
    const p = (await getAdminProduct(id))!;
    expect(p.removedOptions).toEqual([["레드"]]);
    expect(p.variants.find((v) => v.optionName === "화이트")!.stock).toBe(7);
  });

  it("화면에서 지운 옵션을 엑셀에 다시 적으면 되살아난다", async () => {
    const file = csv(["상품명,상품코드,분류,상품종류,정가,옵션명,재고", "옵션 상품,OPT-1,top-sub,일반,10000,색상{화이트|레드},3"]);
    await commitImport(admin, file, {});
    const p = (await getAdminProduct(id))!;
    expect(p.removedOptions).toEqual([]);
    expect(p.variants.filter((v) => v.active).map((v) => v.optionName).sort()).toEqual(["레드", "화이트"]);
    const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(productVariants).where(eq(productVariants.productId, id));
    // 줄이 새로 생기지 않고 같은 줄이 돌아온다 (주문·재고 기록이 이어진다)
    expect(row.n).toBe(3);
  });

  it("엑셀의 브랜드·검색어·동영상 칸: 적으면 바뀌고 비우면 그대로, 상세사진을 적으면 빌더 내용을 비운다", async () => {
    const head = "상품명,상품코드,브랜드,분류,상품종류,정가,상세사진,동영상,브랜드검색어,검색어,옵션명,재고";
    await commitImport(admin, csv([head, '옵션 상품,OPT-1,우리브랜드,top-sub,일반,10000,,https://youtu.be/abcdefghijk,"우리, ourbrand",데일리|선물,색상{화이트|레드},3']), {});
    let [p] = await db.select().from(products).where(eq(products.id, id));
    expect(p).toMatchObject({ brand: "우리브랜드", videoUrl: "https://youtu.be/abcdefghijk", brandKeywords: "우리,ourbrand", keywords: "데일리,선물" });
    await db.update(products).set({ detailLayout: [{ id: "b1", type: "text", text: "빌더" }] as never }).where(eq(products.id, id));
    await commitImport(admin, csv([head, "옵션 상품,OPT-1,,top-sub,일반,10000,,,,,색상{화이트|레드},3"]), {});
    [p] = await db.select().from(products).where(eq(products.id, id));
    expect(p).toMatchObject({ brand: "우리브랜드", videoUrl: "https://youtu.be/abcdefghijk", brandKeywords: "우리,ourbrand", keywords: "데일리,선물" });
    expect(p.detailLayout).toHaveLength(1);
    await commitImport(admin, csv([head, "옵션 상품,OPT-1,,top-sub,일반,10000,https://cdn.example.com/d1.jpg,,,,색상{화이트|레드},3"]), {});
    [p] = await db.select().from(products).where(eq(products.id, id));
    expect(p.detailImages).toEqual(["https://cdn.example.com/d1.jpg"]);
    expect(p.detailLayout).toEqual([]);
    const bad = await previewImport(csv([head, "옵션 상품,OPT-1,,top-sub,일반,10000,,https://example.com/not-a-video,,,색상{화이트},3"]));
    expect(bad.errors.map((e) => e.message).join()).toContain("동영상");
  });
});

describe("관련상품", () => {
  let a = 0;
  let b = 0;
  let c = 0;

  it("한쪽에서 넣으면 상대 쪽에도 생기고, 빼면 상대 쪽에서도 빠진다", async () => {
    b = await createProduct(admin, screen("관련 B", null));
    c = await createProduct(admin, screen("관련 C", null));
    a = await createProduct(admin, screen("관련 A", null, { relatedIds: [c, b] }));
    expect(await relatedOf(a)).toEqual([c, b]);
    expect(await relatedOf(b)).toEqual([a]);
    expect(await relatedOf(c)).toEqual([a]);
    await updateProduct(admin, a, screen("관련 A", null, { relatedIds: [b] }));
    expect(await relatedOf(a)).toEqual([b]);
    expect(await relatedOf(c)).toEqual([]);
    expect(await relatedOf(b)).toEqual([a]);
  });

  it("상대 쪽의 기존 순서는 건드리지 않고 맨 뒤에 붙는다. 관련상품을 안 보내면(엑셀) 그대로", async () => {
    await updateProduct(admin, b, screen("관련 B", null, { relatedIds: [a, c] }));
    expect(await relatedOf(c)).toEqual([b]);
    await updateProduct(admin, c, screen("관련 C", null, { relatedIds: [b, a] }));
    expect(await relatedOf(a)).toEqual([b, c]);
    const { relatedIds: _unused, ...withoutRelated } = screen("관련 A", null);
    void _unused;
    await updateProduct(admin, a, withoutRelated as ProductInput);
    expect(await relatedOf(a)).toEqual([b, c]);
  });

  it("자기 자신·없는 상품은 조용히 빠진다", async () => {
    await updateProduct(admin, a, screen("관련 A", null, { relatedIds: [a, 999_999, b, b, c] }));
    expect(await relatedOf(a)).toEqual([b, c]);
  });

  it(`한 상품에 ${MAX_RELATED}개까지: 입력 검증과, 상대 쪽이 가득 찼을 때의 안내`, async () => {
    expect(productInput.safeParse({ ...screen("x", null), relatedIds: Array.from({ length: MAX_RELATED + 1 }, (_, i) => i + 1) }).success).toBe(false);
    const hub = await createProduct(admin, screen("허브", null));
    const many: number[] = [];
    for (let i = 0; i < MAX_RELATED; i++) many.push(await createProduct(admin, screen(`가지 ${i}`, null)));
    await updateProduct(admin, hub, screen("허브", null, { relatedIds: many }));
    expect(await relatedOf(hub)).toHaveLength(MAX_RELATED);
    const blocked = await fail(updateProduct(admin, a, screen("관련 A", null, { relatedIds: [b, c, hub] })));
    expect(blocked?.status).toBe(400);
    expect(blocked?.message).toContain("허브");
    // 막힌 저장은 아무것도 바꾸지 않는다
    expect(await relatedOf(a)).toEqual([b, c]);
  });

  it("쇼핑몰: 판매 중인 관련상품만 관리자가 정한 순서로, 품절은 뒤로", async () => {
    await db.update(products).set({ status: "active" }).where(sql`${products.id} in (${a}, ${b}, ${c})`);
    const shop = getCommerce();
    expect((await shop.getRelatedProducts(String(a))).map((p) => Number(p.id))).toEqual([b, c]);
    await db.update(products).set({ status: "soldout" }).where(eq(products.id, b));
    expect((await shop.getRelatedProducts(String(a))).map((p) => Number(p.id))).toEqual([c, b]);
    await db.update(products).set({ status: "hidden" }).where(eq(products.id, c));
    expect((await shop.getRelatedProducts(String(a))).map((p) => Number(p.id))).toEqual([b]);
    await db.update(products).set({ status: "active" }).where(sql`${products.id} in (${b}, ${c})`);
  });

  it("상품 복사: 관련상품을 같은 순서로 가져오되 복사본 쪽에만 넣는다 (상대 상품의 목록·한도는 그대로)", async () => {
    const x = await createProduct(admin, screen("복사 관련 X", null));
    const y = await createProduct(admin, screen("복사 관련 Y", null));
    const z = await createProduct(admin, screen("복사 관련 Z", null));
    const src = await createProduct(admin, screen("복사 원본", null, { relatedIds: [y, x, z] }));
    // 휴지통에 든 상품과의 관계는 가져오지 않는다
    await deleteProduct(admin, z);
    // 상대 쪽 목록이 가득 찬 상품이 있어도 복사는 된다 (복사본을 상대 쪽에 넣지 않으므로 한도를 넘기지 않는다)
    const fillers: number[] = [];
    for (let i = 0; i < MAX_RELATED - 1; i++) fillers.push(await createProduct(admin, screen(`복사 관련 채움 ${i}`, null)));
    await updateProduct(admin, x, screen("복사 관련 X", null, { relatedIds: [src, ...fillers] }));
    expect(await relatedOf(x)).toHaveLength(MAX_RELATED);

    const copy = await copyProduct(admin, src);
    expect(await relatedOf(copy)).toEqual([y, x]);
    expect(await relatedOf(src)).toEqual([y, x]);
    // 상대 상품에는 복사본이 붙지 않는다
    expect(await relatedOf(y)).toEqual([src]);
    expect(await relatedOf(x)).toEqual([src, ...fillers]);
    const rows = await db.select().from(productRelations).where(eq(productRelations.productId, copy)).orderBy(productRelations.sort);
    expect(rows.map((r) => [r.relatedId, r.sort])).toEqual([[y, 0], [x, 1]]);
    expect(await db.select().from(productRelations).where(eq(productRelations.relatedId, copy))).toEqual([]);

    // 복사본에서 관련상품을 그대로 저장하면 그대로, 하나를 빼면 그것만 빠진다
    await updateProduct(admin, copy, screen("복사 원본 (복사본)", null, { relatedIds: [y, x] }));
    expect(await relatedOf(copy)).toEqual([y, x]);
    expect(await relatedOf(y)).toEqual([src]);
    await updateProduct(admin, copy, screen("복사 원본 (복사본)", null, { relatedIds: [y] }));
    expect(await relatedOf(copy)).toEqual([y]);
    expect(await relatedOf(x)).toEqual([src, ...fillers]);

    // 관련상품이 없는 상품의 복사본에는 관련상품이 없다
    expect(await relatedOf(await copyProduct(admin, y))).toEqual([src]);
    expect(await relatedOf(await copyProduct(admin, fillers[0]))).toEqual([x]);
    const lone = await createProduct(admin, screen("복사 관련 없음", null));
    expect(await relatedOf(await copyProduct(admin, lone))).toEqual([]);
  });

  it("휴지통에 넣은 상품은 관련상품에서 빠지고, 복구하면 관계가 돌아온다", async () => {
    await deleteProduct(admin, c);
    expect(await relatedOf(a)).toEqual([b]);
    expect((await getCommerce().getRelatedProducts(String(a))).map((p) => Number(p.id))).toEqual([b]);
    // 휴지통에 든 상품을 관련상품으로 보내도 들어가지 않는다
    await updateProduct(admin, a, screen("관련 A", null, { relatedIds: [b, c] }));
    expect(await relatedOf(a)).toEqual([b]);
    await restoreProducts(admin, [c]);
    expect((await relatedOf(a)).sort()).toEqual([b, c].sort());
    const rows = await db.select().from(productRelations).where(eq(productRelations.productId, c));
    expect(rows.map((r) => r.relatedId).sort()).toEqual([a, b].sort());
  });
});

describe("휴지통에 든 상품이 빠지는 곳", () => {
  let live = 0;
  let gone = 0;

  it("상품 목록·상품 고르기·재고·분류 상품 수·진열 순서·복사", async () => {
    live = await createProduct(admin, screen("휴지통 시험 남는 상품", null, { code: "TR-LIVE", salePrice: 9000, categoryId: "etc" }));
    gone = await createProduct(admin, screen("휴지통 시험 지울 상품", null, { code: "TR-GONE", salePrice: 9000, categoryId: "etc", keywords: "숨은말" }));
    const before = await countTrashedProducts();
    await deleteProduct(admin, gone);
    expect(await countTrashedProducts()).toBe(before + 1);

    expect((await listAdminProducts({ q: "휴지통 시험" })).rows.map((p) => p.id)).toEqual([live]);
    expect((await searchAdminProducts("휴지통 시험")).map((p) => p.id)).toEqual([live]);
    expect((await searchAdminProducts("TR-GONE")).length).toBe(0);
    expect((await listStock({ q: "휴지통 시험" })).rows.map((r) => r.productId)).toEqual([live]);
    expect((await listProductStock({ q: "휴지통 시험" })).rows.map((r) => r.productId)).toEqual([live]);
    expect((await listAdminCategories()).find((c) => c.id === "etc")!.productCount).toBe(1);
    expect((await listCategoryDisplay("etc"))!.map((r) => r.id)).toEqual([live]);
    expect(await getAdminProduct(gone)).toBeNull();
    expect((await fail(copyProduct(admin, gone)))?.status).toBe(404);
  });

  it("할인가 묶음(혜택으로 옮기기)과 혜택 대상 상품", async () => {
    const groups = await listDiscountGroups();
    const ten = groups.find((g) => g.pct === 10)!;
    expect(ten.productIds).toContain(live);
    expect(ten.productIds).not.toContain(gone);
    const benefitId = await saveBenefit(null, {
      name: "휴지통 시험 혜택",
      active: true,
      startsAt: new Date(Date.now() - 60_000),
      endsAt: null,
      type: "percent",
      value: 10,
      unit: 1,
      rounding: "round",
      scope: "items",
      categoryIds: [],
      productIds: [live, gone],
    });
    const saved = await getAdminBenefit(Number(benefitId));
    expect(saved!.products.map((i) => i.id)).toEqual([live]);
  });

  it("검색어 일괄 설정: 휴지통에 든 상품은 '쇼핑몰에 없는 상품'으로 건너뛴다", async () => {
    const file = csv(["상품코드,상품명,브랜드 검색어,검색어설정", 'TR-LIVE,,,"선물,나들이"', "TR-GONE,,,바뀌면안됨"]);
    const preview = await previewKeywordImport(file, false);
    expect(preview).toMatchObject({ total: 2, ready: 1, unmatched: 1 });
    expect(await commitKeywordImport(admin, file, false)).toMatchObject({ updated: 1, skipped: 1 });
    const rows = await db.select({ id: products.id, keywords: products.keywords }).from(products).where(sql`${products.id} in (${live}, ${gone})`);
    expect(Object.fromEntries(rows.map((r) => [r.id, r.keywords]))).toEqual({ [live]: "선물,나들이", [gone]: "숨은말" });
  });

  it("엑셀 일괄 등록: 휴지통에 든 상품의 상품코드는 고치지도 새로 만들지도 않고 알려 준다", async () => {
    const preview = await previewImport(csv(["상품명,상품코드,분류,상품종류,정가,재고", "휴지통 시험 지울 상품,TR-GONE,etc,일반,10000,1"]));
    expect(preview.errors).toHaveLength(1);
    expect(preview.errors[0].message).toContain("휴지통");
  });

  it("쇼핑몰 검색: 숨은 검색어로 찾고, 휴지통에 든 상품은 나오지 않는다", async () => {
    await db.update(products).set({ status: "active" }).where(eq(products.id, live));
    expect((await searchProducts("나들이")).map((p) => Number(p.id))).toEqual([live]);
    expect(await searchProducts("숨은말")).toEqual([]);
    // 숨은 검색어는 고객 화면으로 나가는 상품 정보에 실리지 않는다
    expect(JSON.stringify(await searchProducts("나들이"))).not.toContain("선물");
  });
});

describe("진열 순서 고정", () => {
  it("상품을 수정·저장해도 분류의 고정 순서가 남는다", async () => {
    const x = await createProduct(admin, screen("진열 X", null));
    const y = await createProduct(admin, screen("진열 Y", null));
    await savePins("top", [y, x]);
    await updateProduct(admin, x, screen("진열 X 수정", null, { price: 12000, sort: 5 }));
    await updateProduct(admin, y, screen("진열 Y", ["블랙", "화이트"]));
    const pins = await db.select().from(categoryPins).where(eq(categoryPins.categoryId, "top")).orderBy(categoryPins.sort);
    expect(pins.map((p) => p.productId)).toEqual([y, x]);
    const shown = (await listCategoryDisplay("top"))!;
    expect(shown.slice(0, 2).map((r) => [r.id, r.pin])).toEqual([
      [y, 1],
      [x, 2],
    ]);
    // 휴지통에 넣으면 진열 목록에서 빠지고, 그 상품을 고정하려 하면 막힌다
    await deleteProduct(admin, x);
    expect((await listCategoryDisplay("top"))!.map((r) => r.id)).not.toContain(x);
    expect((await fail(savePins("top", [x])))?.status).toBe(400);
  });
});

describe("끝나는 날 없는 혜택", () => {
  it("종료를 비워 저장하면 계속 적용되고 상태는 '진행 중'", async () => {
    const id = Number(
      await saveBenefit(null, { name: "상시 5%", active: true, startsAt: new Date(Date.now() - 60_000), endsAt: null, type: "percent", value: 5, unit: 1, rounding: "round", scope: "all", categoryIds: [], productIds: [] }),
    );
    const rule = (await getBenefitRules()).find((r) => r.id === id)!;
    expect(rule.endsAt).toBeNull();
    const tenYears = Date.now() + 10 * 365 * 86_400_000;
    expect(bestBenefit([rule], 1, 10000, tenYears)?.price).toBe(9500);
    expect(benefitState({ active: true, startsAt: new Date(Date.now() - 1000), endsAt: null })).toBe("on");
    expect(benefitState({ active: true, startsAt: new Date(Date.now() - 2000), endsAt: new Date(Date.now() - 1000) })).toBe("end");
  });
});

describe("순수 계산", () => {
  it("할인가 묶기: 금액이 딱 맞는 상품만 옮길 대상, 기간 할인·혜택 제외 상품은 그대로 둔다", () => {
    const base = { saleType: "none", benefitExcluded: false };
    const groups = groupDiscounts([
      { id: 1, name: "a", price: 10000, salePrice: 9000, ...base },
      { id: 2, name: "b", price: 20000, salePrice: 18000, ...base },
      { id: 3, name: "c", price: 10000, salePrice: 9000, saleType: "percent", benefitExcluded: false },
      { id: 4, name: "d", price: 10000, salePrice: 9000, saleType: "none", benefitExcluded: true },
      { id: 5, name: "e", price: 10000, salePrice: null, ...base },
      { id: 6, name: "f", price: 10000, salePrice: 10000, ...base },
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ pct: 10, productIds: [1, 2], skipped: 2 });
  });

  it("검색어 맞추기: 쉼표로 적은 숨은 검색어, 대소문자·띄어쓰기 무시, 단어는 모두 들어 있어야 한다", () => {
    const extra = keywordText("우리브랜드,OurBrand", "토트백, 데일리");
    expect(extra).toBe("우리브랜드 ourbrand 토트백 데일리");
    const p = { name: "소프트 레더 백", brand: "Our" };
    expect(matchesSearch(p, extra, ["ourbrand"])).toBe(true);
    expect(matchesSearch(p, extra, ["레더백"])).toBe(true);
    expect(matchesSearch(p, extra, ["레더", "데일리"])).toBe(true);
    expect(matchesSearch(p, extra, ["레더", "지갑"])).toBe(false);
    expect(matchesSearch(p, "", ["데일리"])).toBe(false);
  });
});
