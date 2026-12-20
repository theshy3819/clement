// 관리자 상품 목록의 검색 조건을 상품 수정 화면까지 들고 갔다가, 저장·삭제 뒤 같은 목록으로 돌아오게 한다.
// 수정 화면 주소에 ?list=<목록의 쿼리 글자> 로 싣는다. 주소에 실려 있어 새 탭으로 열거나 새로 고쳐도 남는다.

import { FILTER_KEYS } from "./admin-product-filter";

/** 상품 목록이 읽는 조건 (검색 조건 + 정렬 + 쪽). 이 밖의 값은 버린다 */
const LIST_KEYS = [...FILTER_KEYS, "sort", "page"] as const;

type Raw = Record<string, string | string[] | undefined> | URLSearchParams | string;

/** 목록 조건만 남긴 쿼리 글자. 조건이 없으면 "" */
export function productListQuery(raw: Raw): string {
  const get = (k: string) => {
    if (typeof raw === "string" || raw instanceof URLSearchParams) return new URLSearchParams(raw).get(k) ?? "";
    const v = raw[k];
    return (Array.isArray(v) ? v[0] : v) ?? "";
  };
  const out = new URLSearchParams();
  for (const k of LIST_KEYS) {
    const v = get(k).trim().slice(0, 200);
    // 1쪽은 기본값이라 싣지 않는다
    if (v && !(k === "page" && v === "1")) out.set(k, v);
  }
  return out.toString();
}

/** 검색 조건만 (정렬·쪽을 뺀 것). 열 제목 정렬 링크와 쪽 링크가 여기에 붙인다 */
export function productFilterQuery(raw: Raw): string {
  const out = new URLSearchParams(productListQuery(raw));
  out.delete("sort");
  out.delete("page");
  return out.toString();
}

/** 그 조건의 상품 목록 주소 */
export const productListHref = (listQuery: string) => (listQuery ? `/admin/products?${listQuery}` : "/admin/products");

/** 목록 조건을 실은 상품 수정 주소 */
export const productEditHref = (id: number, listQuery: string) => (listQuery ? `/admin/products/${id}?list=${encodeURIComponent(listQuery)}` : `/admin/products/${id}`);
