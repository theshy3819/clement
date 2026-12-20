// 상품 검색 · 인기검색어
import { createHash } from "node:crypto";
import { and, asc, desc, eq, gte, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { cacheLife, cacheTag, revalidateTag } from "next/cache";
import { getCommerce, type Product } from "@/lib/commerce";
import { CATALOG_TAG } from "@/lib/commerce/db";
import { db, schema } from "@/lib/db";
import { badRequest, notFound } from "./errors";

const { products, searchKeywords, searchLogs } = schema;
export const KEYWORDS_TAG = "search-keywords";
const MAX_SHOWN = 10;
const LOG_DAYS = 14;

const kstDay = (n = 0) => new Date(Date.now() + 9 * 3_600_000 + n * 86_400_000).toISOString().slice(0, 10);

/** 검색어 정리: 앞뒤 공백·연속 공백, 50자 */
export const normalizeQuery = (q: string) => q.replace(/\s+/g, " ").trim().slice(0, 50);

/** 검색어 칸 두 개(브랜드 검색어 + 검색어)를 검색에 쓸 한 줄로: 쉼표를 띄어쓰기로, 소문자로 */
export const keywordText = (brandKeywords: string, keywords: string) => `${brandKeywords} ${keywords}`.replaceAll(",", " ").replace(/\s+/g, " ").trim().toLowerCase();

/**
 * 상품이 검색어에 맞는지: 띄어 쓴 단어가 상품명·브랜드·숨은 검색어 어딘가에 모두 들어 있어야 한다.
 * 띄어쓰기를 무시하고도 맞춰 본다 ("토트 백" 으로 "토트백" 을 찾는다).
 */
export function matchesSearch(p: { name: string; brand?: string | null }, extra: string, words: string[]): boolean {
  const text = `${p.name} ${p.brand ?? ""} ${extra}`.toLowerCase();
  const flat = text.replace(/\s+/g, "");
  return words.every((w) => text.includes(w) || flat.includes(w));
}

/** 상품번호 → 숨은 검색어. 검색어가 있는 상품만. 화면에 내보내는 Product 에는 싣지 않는다 (고객 화면에 보이면 안 된다) */
async function keywordIndex(): Promise<Record<string, string>> {
  "use cache";
  cacheTag(CATALOG_TAG);
  cacheLife("minutes");
  const rows = await db
    .select({ id: products.id, brandKeywords: products.brandKeywords, keywords: products.keywords })
    .from(products)
    .where(and(isNull(products.deletedAt), or(ne(products.brandKeywords, ""), ne(products.keywords, ""))));
  return Object.fromEntries(rows.map((r) => [String(r.id), keywordText(r.brandKeywords, r.keywords)]));
}

/** 상품명·브랜드·검색어에 단어가 모두 들어간 판매 중·품절 상품 */
export async function searchProducts(q: string): Promise<Product[]> {
  const words = normalizeQuery(q).toLowerCase().split(" ").filter(Boolean);
  if (!words.length) return [];
  const [all, extra] = await Promise.all([getCommerce().getProducts(), keywordIndex()]);
  return all.filter((p) => matchesSearch(p, extra[p.id] ?? "", words));
}

/** 검색 기록. 같은 사람(IP 해시)·같은 날·같은 단어는 한 번만 센다. IP 자체는 남기지 않는다 */
export async function logSearch(q: string, ip: string) {
  const word = normalizeQuery(q).toLowerCase();
  if (word.length < 1) return;
  const day = kstDay();
  const who = createHash("sha256").update(`${day}:${ip}`).digest("hex").slice(0, 16);
  await db.insert(searchLogs).values({ word, day, who }).onConflictDoNothing();
}

/** 최근 2주 많이 찾은 검색어 */
export async function topSearches(limit = MAX_SHOWN) {
  return db
    .select({ word: searchLogs.word, n: sql<number>`count(*)::int` })
    .from(searchLogs)
    .where(gte(searchLogs.day, kstDay(-(LOG_DAYS - 1))))
    .groupBy(searchLogs.word)
    .orderBy(desc(sql`count(*)`), asc(searchLogs.word))
    .limit(limit);
}

/** 검색 화면에 보일 검색어: 관리자가 노출로 둔 것이 있으면 그것만(최대 10개. 추천 검색어), 없으면 검색 기록으로 자동(인기검색어, auto) */
export async function popularKeywords(): Promise<{ words: string[]; auto: boolean }> {
  "use cache";
  cacheTag(KEYWORDS_TAG);
  cacheLife("hours");
  const manual = await db.select({ word: searchKeywords.word }).from(searchKeywords).where(eq(searchKeywords.visible, true)).orderBy(asc(searchKeywords.sort), asc(searchKeywords.id)).limit(MAX_SHOWN);
  if (manual.length) return { words: manual.map((m) => m.word), auto: false };
  return { words: (await topSearches()).map((t) => t.word), auto: true };
}

// ---------------------------------------------------------------- 관리자

export const listKeywords = () => db.select().from(searchKeywords).orderBy(asc(searchKeywords.sort), asc(searchKeywords.id));

const touch = () => revalidateTag(KEYWORDS_TAG, { expire: 0 });

/** 여러 개 추가: 줄바꿈·쉼표로 나눠서, 50자 넘는 것·이미 있는 것은 건너뛴다. 순서는 지금 마지막 다음부터 */
export async function addKeywords(text: string) {
  const words = [...new Set(text.split(/[\n,]/).map((w) => w.replace(/\s+/g, " ").trim()).filter((w) => w && w.length <= 50))];
  if (!words.length) throw badRequest("추가할 검색어를 입력하세요.");
  const [{ max }] = await db.select({ max: sql<number>`coalesce(max(${searchKeywords.sort}), 0)::int` }).from(searchKeywords);
  const added = await db
    .insert(searchKeywords)
    .values(words.map((word, i) => ({ word, sort: max + i + 1 })))
    .onConflictDoNothing()
    .returning({ id: searchKeywords.id });
  touch();
  return added.length;
}

/** 목록 한꺼번에 저장: 단어·노출·순서. 단어를 비우면 지운다 */
export async function saveKeywords(rows: { id: number; word: string; visible: boolean; sort: number }[]) {
  await db.transaction(async (tx) => {
    const ids = rows.map((r) => r.id);
    const existing = ids.length ? await tx.select({ id: searchKeywords.id }).from(searchKeywords).where(inArray(searchKeywords.id, ids)) : [];
    if (existing.length !== ids.length) throw notFound("검색어");
    const words = rows.map((r) => r.word.replace(/\s+/g, " ").trim()).filter(Boolean);
    if (new Set(words).size !== words.length) throw badRequest("같은 검색어가 두 번 있습니다.");
    for (const r of rows) {
      const word = r.word.replace(/\s+/g, " ").trim();
      if (!word) await tx.delete(searchKeywords).where(eq(searchKeywords.id, r.id));
      else if (word.length > 50) throw badRequest("검색어는 50자까지입니다.");
      else await tx.update(searchKeywords).set({ word, visible: r.visible, sort: r.sort }).where(eq(searchKeywords.id, r.id));
    }
  });
  touch();
}

export async function deleteKeyword(id: number) {
  const d = await db.delete(searchKeywords).where(eq(searchKeywords.id, id)).returning({ id: searchKeywords.id });
  if (!d.length) throw notFound("검색어");
  touch();
}
