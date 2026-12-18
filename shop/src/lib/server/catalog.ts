import { revalidateTag } from "next/cache";
import { CATALOG_TAG } from "@/lib/commerce/db";

/** 상품·재고가 바뀌면 목록/카테고리 캐시를 비워 품절 표시와 가격이 바로 반영되게 한다. */
export function invalidateCatalog() {
  try {
    revalidateTag(CATALOG_TAG, { expire: 0 });
  } catch {
    // 요청 컨텍스트 밖(스크립트 등)에서는 무시
  }
}
