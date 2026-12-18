import { and, asc, count, desc, eq, ilike, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { sellingPrice } from "@/lib/price-rules";
import { kstYmd, reviewDateAt } from "@/lib/review-date";
import { plainReply, type ReviewFilter } from "@/lib/review-filter";
import { getBenefitRules } from "./benefits";
import { cacheLife, cacheTag, revalidateTag } from "next/cache";
import { db, schema, type Tx } from "@/lib/db";
import type { Customer } from "./customer/auth";
import { badRequest, conflict, notFound } from "./errors";
import { syncReviewPoints } from "./points";
import { adminReviewOrder, adminReviewWhere, categoryTree, likeText, PHOTO_SQL, PINNED_BOTTOM_LAST, PRODUCT_REVIEW_ORDER, reviewTabWhere } from "./review-query";
import { isMovedReview, reviewOriginOf, reviewOriginSql, verifiedReviewSql } from "./review-verified";
import { getSettings } from "./settings";
import { productThumbOf, productThumbUrl } from "./product-thumb";
import { isUploadedImageUrl, removeUploadedImages } from "./uploads";
import { visibleItemSql } from "./visible-items";
import { isPreExchangeItem } from "@/lib/exchange-calc";

const { reviews, products, orders, orderItems, reviewLinkGroups, reviewLinkProducts, categories, customers, pointLedger } = schema;

/** 리뷰가 바뀌면 화면 캐시를 비운다 */
const touch = () => revalidateTag(REVIEWS_TAG, { expire: 0 });

// ---------------------------------------------------------------- 후기 연결

/**
 * 이 상품과 후기를 함께 보여 줄 상품들 (자기 자신 포함).
 * 상품이 들어 있는 모든 그룹의 상품을 합친다. 분류 그룹은 그 분류·하위 분류의 상품(추가 분류 포함).
 */
export async function linkedProductIds(productId: number): Promise<number[]> {
  const cats = await db.execute<{ id: string }>(sql`
    select c.id from categories c where c.id in (
      select category_id from products where id = ${productId}
      union select category_id from product_categories where product_id = ${productId}
    )
    union select c.parent_id from categories c where c.parent_id is not null and c.id in (
      select category_id from products where id = ${productId}
      union select category_id from product_categories where product_id = ${productId}
    )`);
  const catIds = cats.rows.map((r) => r.id);
  const groups = await db
    .select({ id: reviewLinkGroups.id, categoryId: reviewLinkGroups.categoryId })
    .from(reviewLinkGroups)
    .where(
      and(
        eq(reviewLinkGroups.active, true),
        or(
          inArray(reviewLinkGroups.id, db.select({ id: reviewLinkProducts.groupId }).from(reviewLinkProducts).where(eq(reviewLinkProducts.productId, productId))),
          catIds.length ? inArray(reviewLinkGroups.categoryId, catIds) : undefined,
        ),
      ),
    );
  if (!groups.length) return [productId];
  const ids = new Set<number>([productId]);
  const manual = groups.filter((g) => !g.categoryId).map((g) => g.id);
  if (manual.length) {
    for (const r of await db.select({ id: reviewLinkProducts.productId }).from(reviewLinkProducts).where(inArray(reviewLinkProducts.groupId, manual))) ids.add(r.id);
  }
  for (const g of groups.filter((x) => x.categoryId)) {
    for (const r of await db.select({ id: products.id }).from(products).where(categoryTree(g.categoryId!))) ids.add(r.id);
  }
  return [...ids];
}

export const REVIEWS_TAG = "reviews";

/** 후기 출처: purchase 이 쇼핑몰에서 산 고객이 쓴 후기 · imported 이전 쇼핑몰에서 옮겨 온 후기 (고객 화면에 표시하고 평균 별점은 따로 센다) */
export type ReviewSource = "purchase" | "imported";
export const reviewSource = (v: string): ReviewSource => (v === "imported" ? "imported" : "purchase");

export type ReviewCard = {
  id: number;
  rating: number;
  content: string;
  images: string[];
  author: string;
  optionName: string;
  createdAt: string;
  source: ReviewSource;
  /** 관리자가 다른 상품에서 옮긴 구매 후기 (이 상품의 구매 인증 후기가 아니다) */
  moved: boolean;
  product: {
    id: number;
    name: string;
    kind: string;
    price: number;
    imageUrl: string | null;
    tone: string;
  };
};

/** '김회원' → '김**' (개인정보 노출 최소화) */
export const maskName = (name: string) => {
  const chars = [...name.trim()];
  return chars.length ? `${chars[0]}**` : "고객";
};

type ReviewRow = typeof reviews.$inferSelect;
type ProductRow = typeof products.$inferSelect;
type BenefitRules = Awaited<ReturnType<typeof getBenefitRules>>;

/** 고객 화면에 보여 줄 옵션 이름. 옮겨진 후기는 원래 산 상품의 옵션이라 옮겨 간 상품 아래에서는 감춘다 (DB 값은 그대로 — 되돌리면 다시 보인다) */
const shownOptionName = (r: Pick<ReviewRow, "optionName" | "movedFromProductId">) => (isMovedReview(r) ? "" : r.optionName);

const toReviewCard = (r: ReviewRow, p: ProductRow, rules: BenefitRules): ReviewCard => ({
  id: r.id,
  rating: r.rating,
  content: r.content,
  images: r.images,
  author: maskName(r.authorName),
  optionName: shownOptionName(r),
  createdAt: r.createdAt.toISOString(),
  source: reviewSource(r.source),
  moved: isMovedReview(r),
  product: { id: p.id, name: p.name, kind: p.kind, price: sellingPrice(p, rules).price, imageUrl: productThumbOf(p), tone: p.tone },
});

/** 메인 후기 구역에 올리는 후기 수 */
export const HOME_REVIEW_COUNT = 30;

/**
 * 메인 리뷰 섹션: 베스트 → 사진 리뷰 → 최신순. 리뷰가 바뀌면 REVIEWS_TAG 로 무효화.
 * '최하단 배치'(pin -1)한 후기는 뒤로 보낸다. '최상단 고정'은 그 상품 안에서의 순서라 여기서는 앞으로 당기지 않는다.
 */
export async function listHomeReviews(limit = HOME_REVIEW_COUNT): Promise<ReviewCard[]> {
  "use cache";
  cacheTag(REVIEWS_TAG);
  cacheLife("minutes");

  const rows = await db
    .select({ r: reviews, p: products })
    .from(reviews)
    .innerJoin(products, eq(products.id, reviews.productId))
    .where(
      and(
        eq(reviews.status, "visible"),
        eq(products.status, "active"),
        isNull(products.deletedAt),
        sql`${reviews.rating} >= 4`,
      ),
    )
    .orderBy(
      PINNED_BOTTOM_LAST,
      desc(reviews.best),
      desc(sql`cardinality(${reviews.images}) > 0`),
      desc(reviews.createdAt),
    )
    .limit(limit);

  const rules = await getBenefitRules();
  return rows.map(({ r, p }) => toReviewCard(r, p, rules));
}

export const ALL_REVIEWS_PAGE_SIZE = 20;

/**
 * 후기 전체보기 (/reviews): 판매 중인 상품의 보이는 후기 전부. 베스트 → 최신순 ('최하단 배치' 후기는 맨 뒤). 휴지통의 후기는 숨김 상태라 여기 나오지 않는다.
 * 후기가 바뀌면 REVIEWS_TAG 로 무효화 (메인 후기 구역과 같은 규칙). 캐시 없이 읽으면 미리 그리기 단계에서 DB 를 건드려 오류가 난다
 */
export async function listAllReviews(opts: { page?: number; photo?: boolean }) {
  "use cache";
  cacheTag(REVIEWS_TAG);
  cacheLife("minutes");

  const where = and(eq(reviews.status, "visible"), eq(products.status, "active"), isNull(products.deletedAt), opts.photo ? sql`cardinality(${reviews.images}) > 0` : undefined);
  const [{ total }] = await db.select({ total: count() }).from(reviews).innerJoin(products, eq(products.id, reviews.productId)).where(where);
  const pages = Math.max(1, Math.ceil(total / ALL_REVIEWS_PAGE_SIZE));
  const page = Math.min(pages, Math.max(1, opts.page ?? 1));
  const rows = await db
    .select({ r: reviews, p: products })
    .from(reviews)
    .innerJoin(products, eq(products.id, reviews.productId))
    .where(where)
    .orderBy(PINNED_BOTTOM_LAST, desc(reviews.best), desc(reviews.createdAt), desc(reviews.id))
    .limit(ALL_REVIEWS_PAGE_SIZE)
    .offset((page - 1) * ALL_REVIEWS_PAGE_SIZE);
  const rules = await getBenefitRules();
  return { page, pages, total, reviews: rows.map(({ r, p }) => toReviewCard(r, p, rules)) };
}

export type ProductReviewCard = {
  id: number;
  rating: number;
  content: string;
  images: string[];
  author: string;
  optionName: string;
  createdAt: string;
  reply: string | null;
  best: boolean;
  source: ReviewSource;
  /** 관리자가 다른 상품에서 옮긴 구매 후기 */
  moved: boolean;
};

/**
 * 상품 상세 '포토 리뷰' 줄: 사진이 있는 후기만 (고정 → 베스트 → 최신순, PRODUCT_REVIEW_ORDER). total = 사진 후기 수.
 * 카드를 눌러 연 창의 이전/다음도 이 순서다. 리뷰가 바뀌면 REVIEWS_TAG 로 무효화
 */
export async function listProductReviewStrip(productId: number, limit = 40) {
  "use cache";
  cacheTag(REVIEWS_TAG);
  cacheLife("minutes");
  const ids = await linkedProductIds(productId);
  const where = and(inArray(reviews.productId, ids), eq(reviews.status, "visible"), sql`cardinality(${reviews.images}) > 0`);
  const [rows, [{ total }]] = await Promise.all([
    db
      .select()
      .from(reviews)
      .where(where)
      .orderBy(...PRODUCT_REVIEW_ORDER)
      .limit(limit),
    db.select({ total: count() }).from(reviews).where(where),
  ]);
  return {
    total,
    reviews: rows.map(
      (r): ProductReviewCard => ({
        id: r.id,
        rating: r.rating,
        content: r.content,
        images: r.images,
        author: maskName(r.authorName),
        optionName: shownOptionName(r),
        createdAt: r.createdAt.toISOString(),
        reply: r.adminReply,
        best: r.best,
        source: reviewSource(r.source),
        moved: isMovedReview(r),
      }),
    ),
  };
}

/** 마이페이지 주문 상세: 배송 완료된 본인 주문의 상품별 리뷰 작성 여부 */
export async function listReviewableItems(customerId: number, orderNo: string) {
  return db
    .select({
      orderItemId: orderItems.id,
      productId: orderItems.productId,
      productName: orderItems.productName,
      optionName: orderItems.optionName,
      reviewId: reviews.id,
    })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .leftJoin(reviews, eq(reviews.orderItemId, orderItems.id))
    .where(
      and(
        eq(orders.orderNo, orderNo),
        eq(orders.customerId, customerId),
        eq(orders.status, "delivered"),
        // 교환 전 상품은 후기 대상이 아니다 (돌려보낸 상품). 교환 상품 줄로 쓴다
        visibleItemSql("order_items"),
      ),
    );
}

/** 리뷰 작성: 본인 주문 + 배송 완료 + 아직 안 쓴 상품만 */
export async function createReview(
  customer: Customer,
  input: {
    orderItemId: number;
    rating: number;
    content: string;
    images: string[];
  },
) {
  const [item] = await db
    .select({
      productId: orderItems.productId,
      optionName: orderItems.optionName,
      status: orders.status,
      exchangeRole: orderItems.exchangeRole,
    })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .where(
      and(
        eq(orderItems.id, input.orderItemId),
        eq(orders.customerId, customer.id),
      ),
    );
  if (!item || isPreExchangeItem(item)) throw notFound("주문 상품");
  if (item.status !== "delivered")
    throw conflict(
      "NOT_DELIVERED",
      "배송이 완료된 상품만 리뷰를 쓸 수 있습니다.",
    );

  const { reviews: policy } = await getSettings();
  const created = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(reviews)
      .values({
        productId: item.productId,
        customerId: customer.id,
        orderItemId: input.orderItemId,
        authorName: customer.name,
        optionName: item.optionName,
        rating: input.rating,
        content: input.content,
        images: input.images,
        // 승인제면 관리자가 승인할 때 보이고 적립된다
        status: policy.approval ? "pending" : "visible",
      })
      .onConflictDoNothing({ target: reviews.orderItemId })
      .returning({ id: reviews.id, status: reviews.status });
    if (row?.status === "visible") await syncReviewPoints(tx, customer.id, item.productId);
    return row;
  });
  if (!created)
    throw conflict("ALREADY_REVIEWED", "이미 리뷰를 작성한 상품입니다.");
  touch();
  return { id: created.id, pending: created.status === "pending" };
}

/** 본인 후기 지우기 (적립금은 회수) */
export async function deleteMyReview(customerId: number, id: number) {
  await db.transaction(async (tx) => {
    const [row] = await tx.delete(reviews).where(and(eq(reviews.id, id), eq(reviews.customerId, customerId))).returning({ productId: reviews.productId, movedFromProductId: reviews.movedFromProductId });
    if (!row) throw notFound("후기");
    await syncReviewPoints(tx, customerId, reviewOriginOf(row));
  });
  touch();
}

// ---------------------------------------------------------------- 상품 상세 후기

export const REVIEW_PAGE_SIZE = 10;

export type ReviewSummary = {
  /** 보이는 후기 전체 수 (구매 인증 후기 + 가져온 후기 + 다른 상품에서 옮겨진 후기). 목록·탭의 개수와 같다 */
  count: number;
  photoCount: number;
  /** 구매 인증 후기만의 평균 별점 (가져온 후기·옮겨진 후기는 넣지 않는다) */
  avg: number;
  /** 구매 인증 후기만의 별점 분포 [1점 … 5점] */
  dist: number[];
  /** 평균을 낸 구매 인증 후기 수 */
  rated: number;
  /** 이전 쇼핑몰에서 가져온 후기: 따로 센다 */
  imported: { count: number; avg: number };
  /** 관리자가 다른 상품에서 옮긴 구매 후기: 평균에 넣지 않고 개수만 센다 */
  moved: { count: number };
};

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * 별점별 개수 행 → 요약. 평균·분포는 구매 인증 후기(verified)만으로 낸다 (DB 없이 검증할 수 있게 떼어 둔 순수 함수).
 * verified 가 아닌 행은 출처에 따라 가져온 후기 또는 옮겨진 후기로 센다.
 */
export function summarizeReviews(rows: { rating: number; source: string; verified: boolean; n: number; photo: number }[]): ReviewSummary {
  const own = rows.filter((r) => r.verified);
  const imported = rows.filter((r) => !r.verified && reviewSource(r.source) === "imported");
  const dist = [1, 2, 3, 4, 5].map((star) => own.filter((x) => x.rating === star).reduce((s, x) => s + x.n, 0));
  const rated = dist.reduce((s, n) => s + n, 0);
  const importedCount = imported.reduce((s, r) => s + r.n, 0);
  const movedCount = rows.filter((r) => !r.verified && reviewSource(r.source) === "purchase").reduce((s, r) => s + r.n, 0);
  return {
    count: rated + importedCount + movedCount,
    photoCount: rows.reduce((s, r) => s + r.photo, 0),
    avg: rated ? round1(dist.reduce((s, n, i) => s + n * (i + 1), 0) / rated) : 0,
    dist,
    rated,
    imported: { count: importedCount, avg: importedCount ? round1(imported.reduce((s, r) => s + r.rating * r.n, 0) / importedCount) : 0 },
    moved: { count: movedCount },
  };
}

/** 상품 후기 요약: 개수·평균·별점 분포 (숨긴 후기 제외). 평균·분포는 구매 인증 후기만, 가져온 후기는 imported · 옮겨진 후기는 moved 에 따로 */
export async function reviewSummary(productId: number): Promise<ReviewSummary> {
  const ids = await linkedProductIds(productId);
  const rows = await db
    .select({
      rating: reviews.rating,
      source: reviews.source,
      verified: sql<boolean>`${verifiedReviewSql}`,
      n: sql<number>`count(*)::int`,
      photo: sql<number>`count(*) filter (where cardinality(${reviews.images}) > 0)::int`,
    })
    .from(reviews)
    .where(and(inArray(reviews.productId, ids), eq(reviews.status, "visible")))
    .groupBy(reviews.rating, reviews.source, verifiedReviewSql);
  return summarizeReviews(rows);
}

/** kind: photo = 사진 있는 후기만, text = 사진 없는 후기만. 기본 정렬(recent)은 고정 → 베스트 → 최신 (PRODUCT_REVIEW_ORDER), 별점순은 고른 정렬 그대로 */
export async function listProductReviews(productId: number, opts: { page?: number; kind?: "all" | "photo" | "text"; sort?: "recent" | "high" | "low" }) {
  const page = Math.max(1, opts.page ?? 1);
  const ids = await linkedProductIds(productId);
  const where = and(inArray(reviews.productId, ids), eq(reviews.status, "visible"), opts.kind === "photo" ? sql`cardinality(${reviews.images}) > 0` : opts.kind === "text" ? sql`cardinality(${reviews.images}) = 0` : undefined);
  const order =
    opts.sort === "high"
      ? [desc(reviews.rating), desc(reviews.createdAt), desc(reviews.id)]
      : opts.sort === "low"
        ? [asc(reviews.rating), desc(reviews.createdAt), desc(reviews.id)]
        : PRODUCT_REVIEW_ORDER;
  const [rows, [{ total }]] = await Promise.all([
    db
      .select()
      .from(reviews)
      .where(where)
      .orderBy(...order)
      .limit(REVIEW_PAGE_SIZE)
      .offset((page - 1) * REVIEW_PAGE_SIZE),
    db.select({ total: count() }).from(reviews).where(where),
  ]);
  return {
    page,
    pages: Math.max(1, Math.ceil(total / REVIEW_PAGE_SIZE)),
    total,
    reviews: rows.map((r) => ({
      id: r.id,
      rating: r.rating,
      content: r.content,
      images: r.images,
      author: maskName(r.authorName),
      optionName: shownOptionName(r),
      createdAt: r.createdAt.toISOString(),
      reply: r.adminReply,
      repliedAt: r.repliedAt?.toISOString() ?? null,
      best: r.best,
      source: reviewSource(r.source),
      moved: isMovedReview(r),
    })),
  };
}

/** 마이페이지: 내가 쓴 후기 (숨김 처리된 것도 보여 준다) */
export async function listMyReviews(customerId: number) {
  return db
    .select({ r: reviews, productName: products.name })
    .from(reviews)
    .innerJoin(products, eq(products.id, reviews.productId))
    // 관리자가 휴지통에 넣은 후기는 지운 것처럼 보이지 않는다
    .where(and(eq(reviews.customerId, customerId), isNull(reviews.deletedAt)))
    .orderBy(desc(reviews.createdAt))
    .limit(100);
}

// ---------------------------------------------------------------- 관리자

export const ADMIN_REVIEW_PAGE_SIZE = 20;

/** NEW 표시: 작성 3일 이내 */
const NEW_MS = 3 * 86_400_000;

/** 옮겨진 후기의 원래 상품 */
const movedFrom = alias(products, "moved_from");

/** 관리자 후기 카드 한 장에 필요한 값 (화면으로 넘기므로 직렬화할 수 있는 값만) */
export type AdminReviewCard = {
  id: number;
  productId: number;
  productName: string;
  productCode: string;
  productImage: string | null;
  productStatus: "active" | "hidden" | "soldout";
  customerId: number | null;
  /** 회원 이메일 (없으면 닉네임). 비회원이거나 회원 메뉴를 볼 수 없는 관리자에게는 null */
  memberLogin: string | null;
  memberWithdrawn: boolean;
  authorName: string;
  /** 고객 화면에 보이는 이름 ('김**') — 답변 문구의 {이름} */
  maskedName: string;
  optionName: string;
  rating: number;
  content: string;
  images: string[];
  status: "visible" | "hidden" | "pending";
  best: boolean;
  /** 1 최상단 고정 · 0 없음 · -1 최하단 배치 */
  pin: number;
  reply: string | null;
  repliedAt: string | null;
  createdAt: string;
  isNew: boolean;
  /** purchase 이 쇼핑몰 구매 후기 · imported 이전 쇼핑몰에서 가져온 후기 */
  source: ReviewSource;
  /** 다른 상품으로 옮겨진 구매 후기의 원래 구매 상품 (name 은 상품이 지워졌으면 빈 문자열). 옮겨지지 않았으면 null */
  movedFrom: { id: number; name: string } | null;
  /** 후기 적립금을 세는 상품 (실제로 구매한 상품: 옮겨진 후기는 원래 상품) */
  pointProductId: number;
  /** 이 회원·구매 상품의 후기 적립금 (적립금 내역 ref rv:상품번호 합계). 비회원이면 0 */
  points: number;
};

const cardSelect = {
  r: reviews,
  productName: products.name,
  productCode: products.code,
  productImage: productThumbUrl,
  productStatus: products.status,
  movedFromName: movedFrom.name,
  memberLogin: sql<string | null>`coalesce(${customers.email}, ${customers.nickname})`,
  memberWithdrawn: sql<boolean>`(${customers.withdrawnAt} is not null)`,
  points: sql<number>`case when ${reviews.customerId} is null then 0 else (select coalesce(sum(pl.delta), 0)::int from point_ledger pl where pl.customer_id = ${reviews.customerId} and pl.ref = 'rv:' || ${reviewOriginSql}) end`,
};

const cardQuery = () =>
  db
    .select(cardSelect)
    .from(reviews)
    .innerJoin(products, eq(products.id, reviews.productId))
    // 옮겨진 후기의 원래 상품 이름 ('옮겨짐' 표시에 쓴다)
    .leftJoin(movedFrom, eq(movedFrom.id, reviews.movedFromProductId))
    .leftJoin(customers, eq(customers.id, reviews.customerId));

type CardRow = Awaited<ReturnType<typeof cardQuery>>[number];

/** member: 회원 메뉴를 볼 수 있는 관리자에게만 회원 이메일·닉네임을 내보낸다 */
type CardOptions = { member?: boolean };

function toCard(x: CardRow, opts: CardOptions, now: number): AdminReviewCard {
  const { r } = x;
  const member = opts.member !== false && !!r.customerId;
  return {
    id: r.id,
    productId: r.productId,
    productName: x.productName,
    productCode: x.productCode ?? "",
    productImage: x.productImage,
    productStatus: x.productStatus,
    customerId: r.customerId,
    memberLogin: member ? x.memberLogin : null,
    memberWithdrawn: !!r.customerId && x.memberWithdrawn,
    authorName: r.authorName,
    maskedName: maskName(r.authorName),
    optionName: r.optionName,
    rating: r.rating,
    content: r.content,
    images: r.images,
    status: r.status,
    best: r.best,
    pin: r.pin,
    reply: r.adminReply,
    repliedAt: r.repliedAt?.toISOString() ?? null,
    createdAt: r.createdAt.toISOString(),
    isNew: now - r.createdAt.getTime() < NEW_MS,
    source: reviewSource(r.source),
    movedFrom: r.movedFromProductId ? { id: r.movedFromProductId, name: x.movedFromName ?? "" } : null,
    pointProductId: reviewOriginOf(r),
    points: x.points,
  };
}

/**
 * 관리자 후기 목록 (카드형). 휴지통에 넣은 후기는 뺀다 (휴지통 화면에서만 보인다).
 * counts 는 지금 거르기 조건(탭 제외)으로 센 탭별 개수 (전체 = 사진 + 글).
 * 목록은 작성일 인덱스(reviews_created_idx)로 앞에서부터 읽고, 개수는 한 번 훑어 사진 후기 수를 같이 센다.
 */
export async function listAdminReviews(f: ReviewFilter, opts: CardOptions = {}) {
  const cond = and(...adminReviewWhere(f, opts));
  const [rows, [counts], [{ pending }]] = await Promise.all([
    cardQuery()
      .where(and(cond, reviewTabWhere(f.tab)))
      .orderBy(...adminReviewOrder(f.sort))
      .limit(ADMIN_REVIEW_PAGE_SIZE)
      .offset((f.page - 1) * ADMIN_REVIEW_PAGE_SIZE),
    db
      .select({ all: count(), photo: sql<number>`(count(*) filter (where ${PHOTO_SQL}))::int` })
      .from(reviews)
      .innerJoin(products, eq(products.id, reviews.productId))
      .where(cond),
    db.select({ pending: count() }).from(reviews).where(and(eq(reviews.status, "pending"), isNull(reviews.deletedAt))),
  ]);
  const now = Date.now();
  const total = f.tab === "photo" ? counts.photo : f.tab === "text" ? counts.all - counts.photo : counts.all;
  return {
    cards: rows.map((x) => toCard(x, opts, now)),
    counts: { all: counts.all, photo: counts.photo, text: counts.all - counts.photo },
    total,
    pending,
    page: f.page,
    pages: Math.max(1, Math.ceil(total / ADMIN_REVIEW_PAGE_SIZE)),
  };
}

/** 저장한 뒤 화면의 카드만 바꿀 때 쓰는 최신 카드들 (휴지통에 넣은 후기는 빠진다) */
export async function getAdminReviewCards(ids: number[], opts: CardOptions = {}): Promise<AdminReviewCard[]> {
  if (!ids.length) return [];
  const now = Date.now();
  return (await cardQuery().where(and(inArray(reviews.id, ids), isNull(reviews.deletedAt)))).map((x) => toCard(x, opts, now));
}

/** (회원, 구매 상품)별 후기 적립금 합계: 휴지통에 넣은 뒤 같은 회원·상품의 다른 카드 적립금 칸을 맞출 때 */
export async function reviewPointsFor(pairs: { customerId: number | null; productId: number }[]) {
  const uniq = [...new Map(pairs.filter((p) => p.customerId).map((p) => [`${p.customerId}:${p.productId}`, p])).values()];
  if (!uniq.length) return [];
  const rows = await db
    .select({ customerId: pointLedger.customerId, ref: pointLedger.ref, points: sql<number>`coalesce(sum(${pointLedger.delta}), 0)::int` })
    .from(pointLedger)
    .where(and(inArray(pointLedger.customerId, uniq.map((p) => p.customerId!)), inArray(pointLedger.ref, uniq.map((p) => `rv:${p.productId}`))))
    .groupBy(pointLedger.customerId, pointLedger.ref);
  return uniq.map((p) => ({ customerId: p.customerId!, productId: p.productId, points: rows.find((r) => r.customerId === p.customerId && r.ref === `rv:${p.productId}`)?.points ?? 0 }));
}

/** 후기 적립금 맞추기에 필요한 열 (update·delete 의 returning 에 그대로 쓴다) */
const pointKey = { customerId: reviews.customerId, productId: reviews.productId, movedFromProductId: reviews.movedFromProductId };

/**
 * 후기 적립금을 바뀐 후기들의 (회원, 상품)마다 다시 맞춘다.
 * 상품은 실제로 구매한 상품 기준이다: 옮겨진 후기는 원래 상품으로 센다 (옮겨 간 상품으로는 적립하지 않는다).
 */
async function syncPointsFor(tx: Tx, rows: { customerId: number | null; productId: number; movedFromProductId: number | null }[]) {
  const seen = new Set<string>();
  for (const r of rows) {
    if (!r.customerId) continue;
    const productId = reviewOriginOf(r);
    const k = `${r.customerId}:${productId}`;
    if (seen.has(k)) continue;
    seen.add(k);
    await syncReviewPoints(tx, r.customerId, productId);
  }
}

/**
 * 후기 하나 고치기: 노출·베스트·고정(1 최상단 / 0 / -1 최하단)·답글 (빈 답글이면 삭제), 연결 상품, 가져온 후기의 작성일. 어디서 노출을 바꾸든 적립금을 맞춘다.
 * 별점과 내용은 고객이 남긴 그대로 둔다 (관리자가 바꿀 길을 두지 않는다).
 * - 상품 옮기기: 모든 후기. 상품 상세의 후기 목록·평점·후기 수는 저장해 둔 값이 아니라 reviews.product_id 로 그때그때 센다.
 *   구매 후기를 다른 상품으로 옮기면 그 상품의 구매 인증 후기가 아니게 된다: moved_from_product_id 에 원래 구매한 상품을 적는다
 *   (원래 상품 = 주문 상품의 상품, 주문 상품이 없으면 처음 옮기기 전의 상품). 원래 상품으로 되돌리면 비워서 다시 구매 인증 후기가 된다.
 *   가져온 후기는 옮겨도 moved_from_product_id 를 쓰지 않는다 (처음부터 구매 인증 후기가 아니다).
 *   후기 적립금은 원래 구매한 상품 기준 그대로다: 옮겨 간 상품으로는 주지 않고, 옮겼다고 회수하지도 않는다.
 * - 작성일(한국 날짜 YYYY-MM-DD): 가져온 후기(source=imported)만. 잘못 들어온 원래 날짜를 바로잡는 용도다.
 *   이 쇼핑몰에서 쓴 구매 후기의 작성일은 바꾸지 못한다.
 * 돌려주는 값: 상품을 옮겼으면 moved(옛·새 상품 번호, movedFrom = 옮긴 뒤의 moved_from_product_id), 날짜를 바꿨으면 dated. 작업 기록에 남긴다.
 */
export async function updateReview(
  adminId: number,
  id: number,
  input: { status?: "visible" | "hidden"; best?: boolean; pin?: -1 | 0 | 1; reply?: string; date?: string; productId?: number },
): Promise<{ moved?: { from: number; to: number; movedFrom: number | null }; dated?: { from: string; to: string } }> {
  const set: Partial<typeof reviews.$inferInsert> = {};
  if (input.status) set.status = input.status;
  if (input.best !== undefined) set.best = input.best;
  if (input.pin !== undefined) set.pin = input.pin;
  if (input.reply !== undefined) {
    // 답글은 태그 없는 글로 저장한다 (화면에서는 글자로만 보여 준다)
    const reply = plainReply(input.reply);
    Object.assign(set, reply ? { adminReply: reply, repliedAt: new Date(), repliedBy: adminId } : { adminReply: null, repliedAt: null, repliedBy: null });
  }
  if (!Object.keys(set).length && input.date === undefined && input.productId === undefined) return {};
  const result = await db.transaction(async (tx) => {
    const [before] = await tx
      .select({ ...pointKey, orderItemId: reviews.orderItemId, createdAt: reviews.createdAt, source: reviews.source })
      .from(reviews)
      .where(and(eq(reviews.id, id), isNull(reviews.deletedAt)))
      .for("update");
    if (!before) throw notFound("후기");
    const out: { moved?: { from: number; to: number; movedFrom: number | null }; dated?: { from: string; to: string } } = {};
    if (input.date !== undefined) {
      if (reviewSource(before.source) !== "imported") throw badRequest("이 쇼핑몰에서 작성된 구매 후기의 작성일은 바꿀 수 없습니다.");
      const from = kstYmd(before.createdAt);
      // 날짜만 바꾸고 시각은 그대로 둔다 (같은 날 안의 순서 유지)
      if (input.date !== from) {
        set.createdAt = reviewDateAt(input.date, before.createdAt);
        out.dated = { from, to: input.date };
      }
    }
    if (input.productId !== undefined && input.productId !== before.productId) {
      const [p] = await tx
        .select({ id: products.id })
        .from(products)
        .where(and(eq(products.id, input.productId), isNull(products.deletedAt)));
      if (!p) throw notFound("상품");
      set.productId = input.productId;
      let movedFromProductId: number | null = null;
      if (reviewSource(before.source) === "purchase") {
        // 원래 구매한 상품: 주문 상품이 있으면 그 상품, 없으면 처음 옮기기 전의 상품
        let origin = reviewOriginOf(before);
        if (before.orderItemId) {
          const [item] = await tx.select({ productId: orderItems.productId }).from(orderItems).where(eq(orderItems.id, before.orderItemId));
          if (item) origin = item.productId;
        }
        movedFromProductId = input.productId === origin ? null : origin;
      }
      set.movedFromProductId = movedFromProductId;
      out.moved = { from: before.productId, to: input.productId, movedFrom: movedFromProductId };
    }
    if (!Object.keys(set).length) return out;
    const updated = await tx.update(reviews).set(set).where(eq(reviews.id, id)).returning(pointKey);
    if (input.status || out.moved) await syncPointsFor(tx, out.moved ? [before, ...updated] : updated);
    return out;
  });
  touch();
  return result;
}

/**
 * 선택 수정: 승인(노출)·숨김·베스트 지정/해제. 여러 개를 한 트랜잭션으로.
 * 이미 그 상태인 후기는 건드리지 않아, 적립금도 실제로 바뀐 (회원, 상품)만 다시 맞춘다. 돌려주는 값은 실제로 바뀐 수.
 */
export async function bulkUpdateReviews(ids: number[], input: { status?: "visible" | "hidden"; best?: boolean }) {
  if (!ids.length) throw badRequest("후기를 고르세요.");
  const set: Partial<typeof reviews.$inferInsert> = {};
  if (input.status) set.status = input.status;
  if (input.best !== undefined) set.best = input.best;
  if (!Object.keys(set).length) return 0;
  const changed = or(input.status ? ne(reviews.status, input.status) : undefined, input.best !== undefined ? ne(reviews.best, input.best) : undefined);
  const n = await db.transaction(async (tx) => {
    const updated = await tx.update(reviews).set(set).where(and(inArray(reviews.id, ids), isNull(reviews.deletedAt), changed)).returning(pointKey);
    if (input.status) await syncPointsFor(tx, updated);
    return updated.length;
  });
  touch();
  return n;
}

/**
 * 선택 삭제: 바로 지우지 않고 휴지통에 넣는다 (deletedAt + 숨김). 숨김이 되므로 후기 적립금은 여기서 회수된다.
 * 복구하면 숨김 상태로 돌아오고, 다시 노출하면 적립금도 다시 준다. 사진 파일은 휴지통에서 완전히 지울 때 지운다 (purgeReviews).
 * 돌려주는 값: 넣은 수(n)·번호(ids)와, 적립금이 바뀌었을 수 있는 (회원, 구매 상품) 쌍(pairs).
 */
export async function deleteReviews(ids: number[]) {
  if (!ids.length) throw badRequest("후기를 고르세요.");
  const trashed = await db.transaction(async (tx) => {
    const rows = await tx
      .update(reviews)
      .set({ deletedAt: new Date(), status: "hidden" })
      .where(and(inArray(reviews.id, ids), isNull(reviews.deletedAt)))
      .returning({ id: reviews.id, ...pointKey });
    await syncPointsFor(tx, rows);
    return rows;
  });
  touch();
  return { n: trashed.length, ids: trashed.map((r) => r.id), pairs: trashed.map((r) => ({ customerId: r.customerId, productId: reviewOriginOf(r) })) };
}

/** 휴지통에 있는 후기 (최근에 넣은 것부터) */
export async function listTrashedReviews() {
  return db
    .select({
      id: reviews.id,
      productName: products.name,
      authorName: reviews.authorName,
      rating: reviews.rating,
      content: reviews.content,
      images: reviews.images,
      createdAt: reviews.createdAt,
      deletedAt: reviews.deletedAt,
    })
    .from(reviews)
    .innerJoin(products, eq(products.id, reviews.productId))
    .where(isNotNull(reviews.deletedAt))
    .orderBy(desc(reviews.deletedAt))
    .limit(500);
}

/** 휴지통에서 꺼낸다. 숨김 상태로 돌아온다 */
export async function restoreReviews(ids: number[]) {
  const rows = await db
    .update(reviews)
    .set({ deletedAt: null })
    .where(and(inArray(reviews.id, ids), isNotNull(reviews.deletedAt)))
    .returning({ id: reviews.id });
  return rows.length;
}

/**
 * 휴지통의 후기를 완전히 지운다 (되돌릴 수 없음). 휴지통에 없는 후기는 건드리지 않는다. 적립금은 넣을 때 이미 회수했다.
 * 올린 사진 파일(우리 저장소의 것만)도 함께 지운다. 다른 후기가 같은 사진을 쓰면 남긴다. 파일 삭제가 실패해도 후기 삭제는 그대로 끝난다.
 */
export async function purgeReviews(ids: number[]) {
  const rows = await db
    .delete(reviews)
    .where(and(inArray(reviews.id, ids), isNotNull(reviews.deletedAt)))
    .returning({ id: reviews.id, images: reviews.images });
  touch();
  const urls = [...new Set(rows.flatMap((r) => r.images))].filter(isUploadedImageUrl);
  if (urls.length) {
    try {
      const still = await db
        .select({ url: sql<string>`unnest(${reviews.images})` })
        .from(reviews)
        .where(sql`${reviews.images} && ${sql`array[${sql.join(urls.map((u) => sql`${u}`), sql`, `)}]::text[]`}`);
      const used = new Set(still.map((x) => x.url));
      await removeUploadedImages(urls.filter((u) => !used.has(u)));
    } catch (e) {
      console.error("[reviews] 후기 사진 삭제 실패:", e);
    }
  }
  return rows.length;
}

/** 후기 연결 화면의 상품 검색 */
export async function searchProductsForReview(q: string) {
  const like = likeText(q);
  return db
    .select({
      id: products.id,
      name: products.name,
      reviews: sql<number>`(select count(*)::int from reviews r where r.product_id = "products"."id" and r.status = 'visible')`,
    })
    .from(products)
    .where(and(isNull(products.deletedAt), or(ilike(products.name, like), ilike(products.code, like), /^\d{1,9}$/.test(q) ? eq(products.id, Number(q)) : undefined)))
    .orderBy(desc(products.id))
    .limit(40);
}

// ---------------------------------------------------------------- 후기 연결 그룹 관리

export async function listLinkGroups() {
  const groups = await db
    .select({ g: reviewLinkGroups, categoryName: categories.name })
    .from(reviewLinkGroups)
    .leftJoin(categories, eq(categories.id, reviewLinkGroups.categoryId))
    .orderBy(desc(reviewLinkGroups.id));
  const items = groups.length
    ? await db
        .select({ groupId: reviewLinkProducts.groupId, id: products.id, name: products.name })
        .from(reviewLinkProducts)
        .innerJoin(products, eq(products.id, reviewLinkProducts.productId))
        .where(inArray(reviewLinkProducts.groupId, groups.map((x) => x.g.id)))
    : [];
  return groups.map(({ g, categoryName }) => ({ ...g, categoryName, products: items.filter((i) => i.groupId === g.id).map(({ id, name }) => ({ id, name })) }));
}

export async function saveLinkGroup(id: number | null, input: { name: string; categoryId: string | null; productIds: number[]; active: boolean }) {
  const productIds = [...new Set(input.productIds)];
  if (!input.categoryId && productIds.length < 2) throw badRequest("상품을 두 개 이상 고르거나 분류를 고르세요.");
  if (input.categoryId) {
    const [c] = await db.select({ id: categories.id }).from(categories).where(eq(categories.id, input.categoryId));
    if (!c) throw notFound("분류");
  }
  const kst = new Date(Date.now() + 9 * 3_600_000).toISOString();
  const name = input.name.trim() || `후기 연결 ${kst.slice(5, 10)} ${kst.slice(11, 16)}`;
  const gid = await db.transaction(async (tx) => {
    let gid = id;
    if (gid) {
      const updated = await tx.update(reviewLinkGroups).set({ name, categoryId: input.categoryId, active: input.active }).where(eq(reviewLinkGroups.id, gid)).returning({ id: reviewLinkGroups.id });
      if (!updated.length) throw notFound("후기 연결");
    } else {
      [{ id: gid }] = await tx.insert(reviewLinkGroups).values({ name, categoryId: input.categoryId, active: input.active }).returning({ id: reviewLinkGroups.id });
    }
    await tx.delete(reviewLinkProducts).where(eq(reviewLinkProducts.groupId, gid!));
    if (!input.categoryId) {
      const found = await tx.select({ id: products.id }).from(products).where(inArray(products.id, productIds));
      if (found.length !== productIds.length) throw badRequest("없는 상품이 있습니다.");
      await tx.insert(reviewLinkProducts).values(productIds.map((productId) => ({ groupId: gid!, productId })));
    }
    return gid!;
  });
  touch();
  return gid;
}

export async function deleteLinkGroup(id: number) {
  const deleted = await db.delete(reviewLinkGroups).where(eq(reviewLinkGroups.id, id)).returning({ id: reviewLinkGroups.id });
  if (!deleted.length) throw notFound("후기 연결");
  touch();
}

/** 대시보드: 승인 대기 후기 수 */
export async function pendingReviewCount() {
  const [{ n }] = await db.select({ n: count() }).from(reviews).where(and(eq(reviews.status, "pending"), isNull(reviews.deletedAt)));
  return n;
}
