// 쇼핑몰 상품 목록 쿼리의 ORDER BY (DB 연결 없이 SQL 만 만든다. 단위 테스트: list-order.test.ts)
import { asc, desc, sql, type SQL } from "drizzle-orm";
import * as schema from "@/lib/db/schema";
import type { StoreSort } from "@/lib/product-list";

const { products } = schema;

/**
 * 목록 쿼리가 SELECT 에 넣는 품절 여부 열 이름. ORDER BY 는 이 이름으로 정렬해
 * 가용재고 서브쿼리를 한 번만 계산한다 (Postgres 는 ORDER BY 에 SELECT 열 이름을 그대로 쓸 수 있다).
 */
export const SOLD_OUT_COLUMN = "sold_out";

/**
 * 목록 순서. 어떤 정렬이든 품절 상품은 맨 뒤로 가고, 품절끼리·판매 중끼리는 같은 기준으로 줄 선다.
 * - 추천순: (분류 목록이면) 진열 고정·자동 규칙 순서(base) → 기본 진열 순서 → 상품번호. 고정한 상품도 품절이면 뒤로 간다
 * - 신상품순: 상품번호 큰 순
 * - 가격순: 지금 판매가(selling) 순, 같으면 기본 진열 순서
 */
export function shopListOrder(sort: StoreSort | undefined, selling: SQL, base: SQL[] = []): SQL[] {
  const soldOutLast = sql`${sql.identifier(SOLD_OUT_COLUMN)} asc`;
  const tail = [asc(products.sort), asc(products.id)];
  if (sort === "new") return [soldOutLast, desc(products.id)];
  if (sort === "price_asc") return [soldOutLast, sql`${selling} asc`, ...tail];
  if (sort === "price_desc") return [soldOutLast, sql`${selling} desc`, ...tail];
  return [soldOutLast, ...base, ...tail];
}
