import { sql } from "drizzle-orm";
import { products } from "@/lib/db/schema";

// 상품 대표 사진 하나를 고를 때 쓰는 규칙 (장바구니·주문내역·관리자 목록 같은 작은 사진 칸).
// 대표 이미지(image_url)는 '이미지' 칸 첫 장이라, 그 칸을 비우고 '썸네일'(전환 썸네일)만 넣은 상품은 비어 있다.
// 그런 상품은 전환 썸네일 첫 장을 쓴다 (쇼핑몰 목록 카드와 같은 사진).

/** Drizzle 쿼리용: coalesce(image_url, thumb_slides[1]) */
export const productThumbUrl = sql<string | null>`coalesce(${products.imageUrl}, ${products.thumbSlides}[1])`;

/** 별칭을 쓰는 SQL 문장용 (예: productThumbSql("op") → coalesce(op.image_url, op.thumb_slides[1])) */
export const productThumbSql = (alias: string) => sql.raw(`coalesce(${alias}.image_url, ${alias}.thumb_slides[1])`);

/** 이미 읽어 온 상품 행에서 고를 때 */
export const productThumbOf = (p: { imageUrl: string | null; thumbSlides: string[] }) => p.imageUrl ?? p.thumbSlides[0] ?? null;
