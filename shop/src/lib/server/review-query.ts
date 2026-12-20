// 구매 후기 거르기 조건 → SQL (drizzle). DB 에 묻지 않고 SQL 만 만든다 (단위 테스트: review-query.test.ts).
import { and, asc, desc, eq, ilike, inArray, isNotNull, isNull, or, sql, type SQL } from "drizzle-orm";
import * as schema from "@/lib/db/schema";
import type { ReviewFilter, ReviewSort } from "@/lib/review-filter";

const { reviews, products, productCategories, categories } = schema;

/** 사진 후기: 첨부 사진이 있다 */
export const PHOTO_SQL = sql`(cardinality(${reviews.images}) > 0)`;

/**
 * 상품 페이지 후기 순서: 고정값 내림차순(1 최상단 → 0 → -1 최하단), 베스트, 최신.
 * 후기 목록·사진 후기 줄·후기 상세 창의 이전/다음이 이 순서를 따른다.
 */
export const PRODUCT_REVIEW_ORDER = [desc(reviews.pin), desc(reviews.best), desc(reviews.createdAt), desc(reviews.id)];

/** 여러 상품의 후기가 섞이는 목록(메인·전체보기)에서 '최하단 배치' 후기를 뒤로 보내는 정렬 조건. '최상단 고정'은 그 상품 안에서의 순서라 당기지 않는다 */
export const PINNED_BOTTOM_LAST = asc(sql`${reviews.pin} < 0`);

/** LIKE 검색어의 %, _, \ 를 글자로 */
export const likeText = (q: string) => `%${q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;

/** 분류와 하위 분류의 상품 (본 분류 또는 추가 분류) */
export function categoryTree(categoryId: string) {
  const tree = sql`(select ${categories.id} from ${categories} where ${categories.id} = ${categoryId} or ${categories.parentId} = ${categoryId})`;
  return or(inArray(products.categoryId, tree), inArray(products.id, sql`(select ${productCategories.productId} from ${productCategories} where ${productCategories.categoryId} in ${tree})`))!;
}

/** 회원 이메일·닉네임으로 찾기 */
const memberLike = (like: string) =>
  sql`exists (select 1 from customers c where c.id = ${reviews.customerId} and (c.email ilike ${like} or c.nickname ilike ${like}))`;

/**
 * 관리자 후기 목록의 조건. 탭(사진/글)은 넣지 않는다: 탭 개수는 이 조건으로 세고, 목록에서만 탭을 더한다.
 * reviews 와 products 를 조인한 쿼리에서 쓴다. 휴지통에 넣은 후기는 늘 뺀다 (휴지통 화면에서만 보인다).
 * member: 회원 메뉴를 볼 수 없는 관리자는 회원 이메일·닉네임으로 찾지 못한다 (false 면 그 검색을 뺀다).
 */
export function adminReviewWhere(f: ReviewFilter, opts: { member?: boolean } = {}): SQL[] {
  const where: SQL[] = [isNull(reviews.deletedAt)];
  if (f.category) where.push(categoryTree(f.category));
  if (f.status) where.push(eq(reviews.status, f.status));
  if (f.replied === "no") where.push(isNull(reviews.adminReply));
  if (f.replied === "yes") where.push(isNotNull(reviews.adminReply));
  if (f.pin === "top") where.push(eq(reviews.pin, 1));
  if (f.pin === "bottom") where.push(eq(reviews.pin, -1));
  if (f.best) where.push(eq(reviews.best, true));
  if (f.rating) where.push(eq(reviews.rating, f.rating));
  if (f.source) where.push(eq(reviews.source, f.source));
  if (f.batch) where.push(eq(reviews.importBatchId, f.batch));
  if (f.customer) where.push(eq(reviews.customerId, f.customer));
  else if (f.author) where.push(and(isNull(reviews.customerId), eq(reviews.authorName, f.author))!);
  if (f.q) {
    const like = likeText(f.q);
    const by = {
      product: ilike(products.name, like),
      code: ilike(products.code, like),
      author: ilike(reviews.authorName, like),
      member: opts.member === false ? sql`false` : memberLike(like),
      content: ilike(reviews.content, like),
    };
    const all = opts.member === false ? [by.product, by.code, by.author, by.content] : Object.values(by);
    where.push(f.field === "all" ? or(...all)! : by[f.field]);
  }
  return where;
}

/** 탭 조건 (전체면 없음) */
export const reviewTabWhere = (tab: ReviewFilter["tab"]): SQL | undefined => (tab === "photo" ? PHOTO_SQL : tab === "text" ? sql`not ${PHOTO_SQL}` : undefined);

/** 관리자 목록 정렬. 같은 값이면 최신·번호 순으로 끝까지 정해 쪽이 겹치지 않게 한다 */
export function adminReviewOrder(sort: ReviewSort) {
  switch (sort) {
    case "old":
      return [asc(reviews.createdAt), asc(reviews.id)];
    case "high":
      return [desc(reviews.rating), desc(reviews.createdAt), desc(reviews.id)];
    case "low":
      return [asc(reviews.rating), desc(reviews.createdAt), desc(reviews.id)];
    default:
      return [desc(reviews.createdAt), desc(reviews.id)];
  }
}
