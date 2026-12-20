// 보관함(찜). 회원만 쓴다.
import { and, desc, eq, gte, isNull, lt, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { notFound } from "./errors";

const { wishlists, products } = schema;

export const WISHLIST_MAX = 200;

export async function isWished(customerId: number, productId: number) {
  const [r] = await db.select({ p: wishlists.productId }).from(wishlists).where(and(eq(wishlists.customerId, customerId), eq(wishlists.productId, productId)));
  return !!r;
}

/** 담겨 있으면 빼고, 없으면 담는다. 담긴 상태를 돌려준다 */
export async function toggleWish(customerId: number, productId: number) {
  const removed = await db.delete(wishlists).where(and(eq(wishlists.customerId, customerId), eq(wishlists.productId, productId))).returning({ p: wishlists.productId });
  if (removed.length) return false;
  const [p] = await db.select({ id: products.id }).from(products).where(and(eq(products.id, productId), isNull(products.deletedAt)));
  if (!p) throw notFound("상품");
  await db.insert(wishlists).values({ customerId, productId }).onConflictDoNothing();
  return true;
}

/** 내 보관함의 상품 번호 (최근에 담은 순) */
export async function listWishIds(customerId: number) {
  const rows = await db.select({ id: wishlists.productId }).from(wishlists).where(eq(wishlists.customerId, customerId)).orderBy(desc(wishlists.createdAt)).limit(WISHLIST_MAX);
  return rows.map((r) => r.id);
}

export const WISH_RANK_PAGE_SIZE = 50;
const ymd = /^\d{4}-\d{2}-\d{2}$/;
/** 한국 시간 그 날 0시 */
const kstStart = (d: string) => new Date(`${d}T00:00:00+09:00`);

/** 보관함현황: 담은 날(한국 시간) 기준, 많이 담긴 상품 순 */
export async function wishlistRank(opts: { from?: string; to?: string; page?: number }) {
  const from = opts.from && ymd.test(opts.from) && !Number.isNaN(kstStart(opts.from).getTime()) ? opts.from : "";
  const to = opts.to && ymd.test(opts.to) && !Number.isNaN(kstStart(opts.to).getTime()) ? opts.to : "";
  const where: SQL[] = [];
  if (from) where.push(gte(wishlists.createdAt, kstStart(from)));
  if (to) where.push(lt(wishlists.createdAt, new Date(kstStart(to).getTime() + 86_400_000)));
  const cond = where.length ? and(...where) : undefined;
  const page = Math.max(1, opts.page ?? 1);
  const count = sql<number>`count(*)::int`;
  const [rows, [tot]] = await Promise.all([
    db
      .select({ productId: products.id, name: products.name, status: products.status, deleted: sql<boolean>`${products.deletedAt} is not null`, count })
      .from(wishlists)
      .innerJoin(products, eq(products.id, wishlists.productId))
      .where(cond)
      .groupBy(products.id)
      .orderBy(desc(count), desc(products.id))
      .limit(WISH_RANK_PAGE_SIZE)
      .offset((page - 1) * WISH_RANK_PAGE_SIZE),
    db.select({ products: sql<number>`count(distinct ${wishlists.productId})::int`, wishes: sql<number>`count(*)::int` }).from(wishlists).where(cond),
  ]);
  return { rows, from, to, page, total: tot.products, wishes: tot.wishes, pages: Math.max(1, Math.ceil(tot.products / WISH_RANK_PAGE_SIZE)) };
}