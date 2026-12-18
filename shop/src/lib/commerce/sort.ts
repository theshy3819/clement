// 쇼핑몰 상품 목록 순서 중 DB 없이 쓰는 부분 (단위 테스트: sort.test.ts)
//
// 규칙: 어떤 순서로 보여 주든 품절 상품은 맨 뒤. 품절끼리, 판매 중끼리는 원래 순서를 지킨다.
// 분류·검색·브랜드 목록은 DB 쿼리가 품절을 뒤로 보내 온다 (list-order.ts).
// 메인 진열·관련 상품처럼 받은 목록을 다시 줄 세우는 곳과 데모 데이터(mock.ts)는 여기를 거친다.
import type { Product } from "./types";

/** 품절 상품만 맨 뒤로 (나머지 순서는 그대로, 받은 배열은 바꾸지 않는다) */
export function soldOutLast<T extends Pick<Product, "soldOut">>(list: readonly T[]): T[] {
  return list.filter((p) => !p.soldOut).concat(list.filter((p) => p.soldOut));
}
