import { sql } from "drizzle-orm";
import { schema } from "@/lib/db";

const { reviews } = schema;

// 구매 인증 후기의 기준을 한 곳에 둔다: 이 쇼핑몰에서 구매해 쓴 후기(source = purchase)이고, 다른 상품으로 옮겨지지 않은 것.
// 관리자가 다른 상품으로 옮긴 후기는 그 상품을 산 사람의 후기가 아니므로 평균 별점·구매 후기 수에 넣지 않고 따로 표시한다.

/** 지금 붙어 있는 상품의 구매 인증 후기인가 */
export const isVerifiedReview = (r: { source: string; movedFromProductId: number | null }) => r.source === "purchase" && r.movedFromProductId == null;

/** 다른 상품에서 옮겨진 구매 후기인가 (고객 화면에 '다른 상품에서 옮겨진 후기'로 표시) */
export const isMovedReview = (r: { movedFromProductId: number | null }) => r.movedFromProductId != null;

/** isVerifiedReview 의 SQL 조건 (reviews 를 별칭 없이 쓰는 질의에서) */
export const verifiedReviewSql = sql`(${reviews.source} = 'purchase' and ${reviews.movedFromProductId} is null)`;

/** isMovedReview 의 SQL 조건 */
export const movedReviewSql = sql`(${reviews.movedFromProductId} is not null)`;

/**
 * 후기가 실제로 구매한 상품: 옮겨진 후기는 원래 상품, 아니면 지금 상품.
 * 후기 적립금은 이 상품 기준으로 센다 (옮겨 간 상품으로는 적립하지 않는다).
 */
export const reviewOriginSql = sql<number>`coalesce(${reviews.movedFromProductId}, ${reviews.productId})`;
export const reviewOriginOf = (r: { productId: number; movedFromProductId: number | null }) => r.movedFromProductId ?? r.productId;
