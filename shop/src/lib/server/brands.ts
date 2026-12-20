// 브랜드 모아보기 + 브랜드 노출관리 + 브랜드 로고·소개
import { and, asc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { cacheLife, cacheTag } from "next/cache";
import { getCommerce, type Product } from "@/lib/commerce";
import { CATALOG_TAG } from "@/lib/commerce/db";
import { db, schema } from "@/lib/db";
import { invalidateCatalog } from "./catalog";
import { badRequest, conflict, notFound } from "./errors";

const { products, hiddenBrands, brands: brandInfo } = schema;

/** 쇼핑몰 브랜드 목록: 판매 중·품절 상품이 있는 브랜드 중 숨기지 않은 것 (상품 수·로고 포함) */
export async function listBrands(): Promise<{ name: string; count: number; logoUrl: string | null }[]> {
  "use cache";
  cacheTag(CATALOG_TAG);
  cacheLife("minutes");
  return db
    .select({ name: products.brand, count: sql<number>`count(*)::int`, logoUrl: sql<string | null>`max(${brandInfo.logoUrl})` })
    .from(products)
    .leftJoin(brandInfo, eq(brandInfo.name, products.brand))
    .where(sql`${products.brand} <> '' and ${products.status} in ('active','soldout') and ${products.brand} not in (select brand from hidden_brands)`)
    .groupBy(products.brand)
    .orderBy(asc(products.brand));
}

/** 브랜드 페이지 위쪽에 보일 로고·소개 (등록하지 않았으면 null) */
export async function getBrandInfo(name: string): Promise<{ logoUrl: string | null; intro: string } | null> {
  "use cache";
  cacheTag(CATALOG_TAG);
  cacheLife("minutes");
  const [row] = await db.select({ logoUrl: brandInfo.logoUrl, intro: brandInfo.intro }).from(brandInfo).where(eq(brandInfo.name, name));
  return row ?? null;
}

/** 한 브랜드의 상품 (숨긴 브랜드·없는 브랜드면 null) */
export async function brandProducts(name: string): Promise<Product[] | null> {
  const visible = await listBrands();
  if (!visible.some((b) => b.name === name)) return null;
  return (await getCommerce().getProducts()).filter((p) => p.brand === name);
}

export type AdminBrand = { name: string; count: number; selling: number; visible: boolean; logoUrl: string | null; intro: string };

/** 휴지통에 넣지 않은 이 브랜드 상품 */
const inBrand = (name: string) => and(eq(products.brand, name), isNull(products.deletedAt));

/** 관리자: 상품에 적힌 브랜드 + 미리 만들어 둔 브랜드, 상품 수·모아보기 노출 여부·로고·소개 */
export async function adminListBrands(): Promise<AdminBrand[]> {
  const [rows, hidden, infos] = await Promise.all([
    db
      .select({ name: products.brand, count: sql<number>`count(*)::int`, selling: sql<number>`(count(*) filter (where ${products.status} <> 'hidden'))::int` })
      .from(products)
      .where(and(ne(products.brand, ""), isNull(products.deletedAt)))
      .groupBy(products.brand),
    db.select().from(hiddenBrands),
    db.select().from(brandInfo),
  ]);
  const h = new Set(hidden.map((x) => x.brand));
  const counts = new Map(rows.map((r) => [r.name, r]));
  const info = new Map(infos.map((i) => [i.name, i]));
  const names = [...new Set([...counts.keys(), ...info.keys()])].sort((a, b) => a.localeCompare(b, "ko"));
  return names.map((name) => ({
    name,
    count: counts.get(name)?.count ?? 0,
    selling: counts.get(name)?.selling ?? 0,
    visible: !h.has(name),
    logoUrl: info.get(name)?.logoUrl ?? null,
    intro: info.get(name)?.intro ?? "",
  }));
}

/** 숨길 브랜드 목록을 통째로 저장 (상품에도, 만들어 둔 브랜드에도 없는 이름은 지운다) */
export async function saveHiddenBrands(names: string[]) {
  const all = new Set((await adminListBrands()).map((b) => b.name));
  const keep = [...new Set(names)].filter((n) => all.has(n));
  await db.transaction(async (tx) => {
    await tx.delete(hiddenBrands);
    if (keep.length) await tx.insert(hiddenBrands).values(keep.map((brand) => ({ brand })));
  });
  invalidateCatalog();
  return keep.length;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** 상품에 적혀 있거나 만들어 둔 브랜드인지 */
async function brandExists(tx: Tx, name: string) {
  const [p] = await tx.select({ id: products.id }).from(products).where(inBrand(name)).limit(1);
  if (p) return true;
  const [b] = await tx.select({ name: brandInfo.name }).from(brandInfo).where(eq(brandInfo.name, name));
  return !!b;
}

const taken = (name: string) => conflict("BRAND_TAKEN", `'${name}' 브랜드가 이미 있습니다. 다른 이름을 쓰거나, 그 브랜드로 상품을 옮겨 주세요.`);

/** 상품이 아직 없는 브랜드를 미리 만든다 (로고·소개를 적고 상품을 골라 넣기 위해) */
export async function createBrand(name: string) {
  await db.transaction(async (tx) => {
    if (await brandExists(tx, name)) throw taken(name);
    await tx.insert(brandInfo).values({ name });
  });
  invalidateCatalog();
}

/**
 * 브랜드 이름·로고·소개 저장. 이름을 바꾸면 그 브랜드 상품(휴지통 포함)의 브랜드와 모아보기 숨김 설정도 함께 바꾼다.
 * 이미 있는 다른 브랜드 이름으로는 바꿀 수 없다 (합치려면 상품을 골라 옮긴다).
 */
export async function updateBrand(name: string, input: { newName: string; logoUrl: string | null; intro: string }) {
  const renamed = input.newName !== name;
  const moved = await db.transaction(async (tx) => {
    if (!(await brandExists(tx, name))) throw notFound("브랜드");
    let moved = 0;
    if (renamed) {
      if (await brandExists(tx, input.newName)) throw taken(input.newName);
      const r = await tx.update(products).set({ brand: input.newName, updatedAt: new Date() }).where(eq(products.brand, name)).returning({ id: products.id });
      moved = r.length;
      await tx.delete(hiddenBrands).where(eq(hiddenBrands.brand, input.newName));
      await tx.update(hiddenBrands).set({ brand: input.newName }).where(eq(hiddenBrands.brand, name));
      await tx.delete(brandInfo).where(eq(brandInfo.name, name));
    }
    const values = { name: input.newName, logoUrl: input.logoUrl, intro: input.intro, updatedAt: new Date() };
    await tx.insert(brandInfo).values(values).onConflictDoUpdate({ target: brandInfo.name, set: { logoUrl: values.logoUrl, intro: values.intro, updatedAt: values.updatedAt } });
    return moved;
  });
  invalidateCatalog();
  return { renamed, moved };
}

/** 브랜드 지우기: 상품이 하나도 없을 때만 (로고·소개·숨김 설정을 지운다) */
export async function deleteBrand(name: string) {
  await db.transaction(async (tx) => {
    const [p] = await tx.select({ id: products.id }).from(products).where(inBrand(name)).limit(1);
    if (p) throw conflict("BRAND_HAS_PRODUCTS", "이 브랜드로 등록된 상품이 있습니다. 상품을 먼저 브랜드에서 빼 주세요.");
    const r = await tx.delete(brandInfo).where(eq(brandInfo.name, name)).returning({ name: brandInfo.name });
    if (!r.length) throw notFound("브랜드");
    await tx.delete(hiddenBrands).where(eq(hiddenBrands.brand, name));
  });
  invalidateCatalog();
}

/** 브랜드 상품 목록 (관리자 '상품 등록' 화면의 처음 목록) */
export async function adminBrandProducts(name: string) {
  return db
    .select({ id: products.id, name: products.name, price: products.price, status: products.status, brand: products.brand })
    .from(products)
    .where(inBrand(name))
    .orderBy(asc(products.sort), sql`${products.id} desc`);
}

/**
 * 고른 상품들을 이 브랜드로 지정(add)하거나 이 브랜드에서 뺀다(remove: 브랜드 비움).
 * 다른 브랜드였던 상품도 add 하면 이 브랜드로 옮겨진다. 바뀐 상품 수를 돌려준다.
 */
export async function setBrandProducts(name: string, action: "add" | "remove", ids: number[]) {
  const unique = [...new Set(ids)];
  const changed = await db.transaction(async (tx) => {
    if (!(await brandExists(tx, name))) throw notFound("브랜드");
    if (action === "add") {
      const found = await tx
        .select({ id: products.id })
        .from(products)
        .where(and(inArray(products.id, unique), isNull(products.deletedAt)));
      if (found.length !== unique.length) throw badRequest("없는 상품이 섞여 있습니다. 화면을 새로 고친 뒤 다시 골라 주세요.");
      const r = await tx
        .update(products)
        .set({ brand: name, updatedAt: new Date() })
        .where(and(inArray(products.id, unique), ne(products.brand, name)))
        .returning({ id: products.id });
      return r.length;
    }
    const r = await tx
      .update(products)
      .set({ brand: "", updatedAt: new Date() })
      .where(and(inArray(products.id, unique), eq(products.brand, name)))
      .returning({ id: products.id });
    return r.length;
  });
  invalidateCatalog();
  return changed;
}
