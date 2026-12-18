// 브랜드 관리: 만들기 · 이름/로고/소개 수정(이름을 바꾸면 상품·숨김 설정도 함께) · 지우기 · 상품 골라 등록/빼기. 메모리 PGlite.
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db, schema } from "@/lib/db";
import { migrateTestDb } from "@/test/db";
import { brandCreateInput, brandProductsInput, brandUpdateInput } from "./admin/brand-input";
import { adminBrandProducts, adminListBrands, createBrand, deleteBrand, saveHiddenBrands, setBrandProducts, updateBrand } from "./brands";

const { products, categories, hiddenBrands } = schema;
const ids: Record<string, number> = {};
const brandOf = async (id: number) => (await db.select({ brand: products.brand }).from(products).where(eq(products.id, id)))[0].brand;
const find = async (name: string) => (await adminListBrands()).find((b) => b.name === name);

beforeAll(async () => {
  await migrateTestDb();
  await db.insert(categories).values({ id: "living", name: "리빙", parentId: null });
  const add = async (key: string, name: string, brand: string, extra: Partial<typeof products.$inferInsert> = {}) => {
    const [p] = await db.insert(products).values({ name, price: 1000, categoryId: "living", brand, ...extra }).returning({ id: products.id });
    ids[key] = p.id;
  };
  await add("a", "가 머그", "한울");
  await add("b", "나 접시", "한울", { status: "hidden" });
  await add("c", "다 수저", "새벽");
  await add("d", "라 도마", "");
  await add("trash", "마 지운 상품", "한울", { status: "hidden", deletedAt: new Date() });
});

describe("브랜드 관리", () => {
  it("목록: 상품에 적힌 브랜드와 만들어 둔 브랜드를 함께, 휴지통 상품은 세지 않는다", async () => {
    await createBrand("빈 브랜드");
    expect(await adminListBrands()).toEqual([
      { name: "빈 브랜드", count: 0, selling: 0, visible: true, logoUrl: null, intro: "" },
      { name: "새벽", count: 1, selling: 1, visible: true, logoUrl: null, intro: "" },
      { name: "한울", count: 2, selling: 1, visible: true, logoUrl: null, intro: "" },
    ]);
    // 이미 있는 이름(상품에 적힌 이름 포함)으로는 만들 수 없다
    await expect(createBrand("한울")).rejects.toMatchObject({ code: "BRAND_TAKEN" });
    await expect(createBrand("빈 브랜드")).rejects.toMatchObject({ code: "BRAND_TAKEN" });
  });

  it("로고·소개 저장, 이름을 바꾸면 상품(휴지통 포함)과 숨김 설정이 따라온다", async () => {
    await updateBrand("한울", { newName: "한울", logoUrl: "/uploads/logo.webp", intro: "손으로 빚은 그릇" });
    expect(await find("한울")).toMatchObject({ logoUrl: "/uploads/logo.webp", intro: "손으로 빚은 그릇", count: 2 });
    await saveHiddenBrands(["한울", "없는 이름"]);
    expect((await find("한울"))?.visible).toBe(false);

    await expect(updateBrand("한울", { newName: "새벽", logoUrl: null, intro: "" })).rejects.toMatchObject({ code: "BRAND_TAKEN" });
    await expect(updateBrand("없는 브랜드", { newName: "x", logoUrl: null, intro: "" })).rejects.toMatchObject({ status: 404 });

    expect(await updateBrand("한울", { newName: "한울공방", logoUrl: "/uploads/logo.webp", intro: "손으로 빚은 그릇" })).toEqual({ renamed: true, moved: 3 });
    expect(await find("한울")).toBeUndefined();
    expect(await find("한울공방")).toMatchObject({ count: 2, visible: false, logoUrl: "/uploads/logo.webp", intro: "손으로 빚은 그릇" });
    expect(await brandOf(ids.trash)).toBe("한울공방");
    expect((await db.select().from(hiddenBrands)).map((h) => h.brand)).toEqual(["한울공방"]);
  });

  it("상품 골라 등록·빼기: 다른 브랜드 상품은 옮겨지고, 뺀 상품은 브랜드가 비워진다", async () => {
    expect(await setBrandProducts("빈 브랜드", "add", [ids.c, ids.d, ids.d])).toBe(2);
    expect((await adminBrandProducts("빈 브랜드")).map((p) => p.id).sort()).toEqual([ids.c, ids.d].sort());
    expect(await find("새벽")).toBeUndefined();
    // 이미 이 브랜드인 상품은 바뀐 수에 세지 않는다
    expect(await setBrandProducts("빈 브랜드", "add", [ids.c])).toBe(0);
    // 다른 브랜드 상품은 빼기로 건드리지 않는다
    expect(await setBrandProducts("빈 브랜드", "remove", [ids.c, ids.a])).toBe(1);
    expect(await brandOf(ids.c)).toBe("");
    expect(await brandOf(ids.a)).toBe("한울공방");
    await expect(setBrandProducts("빈 브랜드", "add", [999999])).rejects.toMatchObject({ status: 400 });
    await expect(setBrandProducts("빈 브랜드", "add", [ids.trash])).rejects.toMatchObject({ status: 400 });
    await expect(setBrandProducts("없는 브랜드", "add", [ids.a])).rejects.toMatchObject({ status: 404 });
  });

  it("지우기: 상품이 없을 때만", async () => {
    await expect(deleteBrand("빈 브랜드")).rejects.toMatchObject({ code: "BRAND_HAS_PRODUCTS" });
    await setBrandProducts("빈 브랜드", "remove", [ids.d]);
    await deleteBrand("빈 브랜드");
    expect(await find("빈 브랜드")).toBeUndefined();
    await expect(deleteBrand("빈 브랜드")).rejects.toMatchObject({ status: 404 });
  });

  it("입력 검사: 이름 60자·제어 문자, 로고는 올린 이미지 주소만, 상품은 1000개까지", () => {
    expect(brandCreateInput.safeParse({ name: "  한울  " })).toMatchObject({ success: true, data: { name: "한울" } });
    expect(brandCreateInput.safeParse({ name: " " }).success).toBe(false);
    expect(brandCreateInput.safeParse({ name: "가".repeat(61) }).success).toBe(false);
    expect(brandCreateInput.safeParse({ name: "한\n울" }).success).toBe(false);
    expect(brandUpdateInput.safeParse({ name: "한울", newName: "한울", logoUrl: "https://example.com/x.png" }).success).toBe(false);
    expect(brandUpdateInput.safeParse({ name: "한울", newName: "한울" })).toMatchObject({ success: true, data: { logoUrl: null, intro: "" } });
    expect(brandProductsInput.safeParse({ name: "한울", action: "add", productIds: [] }).success).toBe(false);
    expect(brandProductsInput.safeParse({ name: "한울", action: "move", productIds: [1] }).success).toBe(false);
  });
});
