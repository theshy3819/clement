// 분류별 진열 고정 순서
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { getCommerce } from "@/lib/commerce";
import { soldOutSql } from "@/lib/commerce/db";
import { db, schema } from "@/lib/db";
import { invalidateCatalog } from "../catalog";
import { badRequest, notFound } from "../errors";
import { categoryAndChildren } from "./categories";
import { productThumbUrl } from "../product-thumb";

const { categoryPins, categories, products } = schema;

/**
 * 분류(하위 분류·추가 분류 포함)의 상품을 쇼핑몰 기본 순서로. 고정한 상품이 앞에 고정 순서대로.
 * 관리자가 순서를 편집하는 목록이라 품절을 뒤로 보내지 않는다. 쇼핑몰은 품절을 맨 뒤에 두므로 soldOut 으로 표시만 한다.
 */
export async function listCategoryDisplay(categoryId: string) {
  const [c] = await db.select({ id: categories.id, autoRule: categories.autoRule }).from(categories).where(eq(categories.id, categoryId));
  if (!c) return null;
  if (c.autoRule) return listAutoDisplay(categoryId);
  const pin = sql<number | null>`(select cp.sort from category_pins cp where cp.category_id = ${categoryId} and cp.product_id = "products"."id")`;
  return db
    .select({ id: products.id, name: products.name, price: products.price, salePrice: products.salePrice, status: products.status, imageUrl: productThumbUrl, tone: products.tone, pin, soldOut: soldOutSql })
    .from(products)
    // 휴지통에 든 상품은 뺀다
    .where(and(categoryAndChildren(categoryId), isNull(products.deletedAt), inArray(products.status, ["active", "soldout", "hidden"])))
    .orderBy(sql`${pin} asc nulls last`, asc(products.sort), asc(products.id));
}

/**
 * 자동 규칙 분류(categories.auto_rule): 쇼핑몰에 보이는 목록 그대로 (고정한 상품이 앞, 그 뒤는 직접 넣은 상품 → 규칙 순서).
 * 판매 중·품절 상품만 나온다 (숨긴 상품은 쇼핑몰 목록에 없으므로 여기에도 없다).
 */
async function listAutoDisplay(categoryId: string) {
  const [list, pins] = await Promise.all([
    getCommerce().getProducts({ categoryId }),
    db.select({ productId: categoryPins.productId, sort: categoryPins.sort }).from(categoryPins).where(eq(categoryPins.categoryId, categoryId)),
  ]);
  const pinOf = new Map(pins.map((x) => [x.productId, x.sort]));
  return list.map((p) => ({
    id: Number(p.id),
    name: p.name,
    price: p.price,
    salePrice: p.salePrice ?? null,
    status: p.soldOut ? ("soldout" as const) : ("active" as const),
    imageUrl: p.imageUrl ?? null,
    tone: p.tone,
    pin: pinOf.get(Number(p.id)) ?? null,
    soldOut: !!p.soldOut,
  }));
}

/** 고정한 상품만 화면 순서대로 1..n 으로 다시 저장한다 (나머지는 기본 순서) */
export async function savePins(categoryId: string, productIds: number[]) {
  const ids = [...new Set(productIds)];
  const list = await listCategoryDisplay(categoryId);
  if (!list) throw notFound("분류");
  const inCat = new Set(list.map((p) => p.id));
  if (ids.some((id) => !inCat.has(id))) throw badRequest("이 분류에 없는 상품이 있습니다.");
  await db.transaction(async (tx) => {
    await tx.delete(categoryPins).where(eq(categoryPins.categoryId, categoryId));
    if (ids.length) await tx.insert(categoryPins).values(ids.map((productId, i) => ({ categoryId, productId, sort: i + 1 })));
  });
  invalidateCatalog();
}
