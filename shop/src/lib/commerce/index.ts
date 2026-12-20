import { getSettings } from "@/lib/server/settings";
import { dbProvider } from "./db";
import { mockProvider } from "./mock";
import type { CommerceProvider, Product } from "./types";

export type * from "./types";

/**
 * 정가를 숨긴 모양으로 바꾼다: 정가 자리에 지금 판매가를 넣고 할인가·기간 할인 표시를 지운다.
 * 화면(상품 카드·상품 상세)은 할인가가 있을 때만 정가 취소선과 할인율을 그리므로, 이렇게 내려 주면 판매가만 보인다.
 * 실제로 받는 금액은 바뀌지 않는다 (장바구니·주문은 DB 값으로 다시 계산한다).
 */
export function withoutListPrice<T extends Product>(p: T): T {
  if (p.salePrice === undefined) return p;
  const next = { ...p, price: p.salePrice };
  delete next.salePrice;
  delete next.saleEndsAt;
  return next;
}

/** 설정 '정가 취소선 표시'(display.listPriceStrike)를 끈 상점인지 */
const hideListPrice = async () => !(await getSettings()).display.listPriceStrike;

/** 상품을 내려 주는 조회마다 '정가 취소선 표시' 설정을 입힌다 (켜 둔 상점은 받은 그대로) */
function withDisplay(base: CommerceProvider): CommerceProvider {
  const list = async (items: Promise<Product[]>) => ((await hideListPrice()) ? (await items).map(withoutListPrice) : items);
  return {
    getCategories: () => base.getCategories(),
    getHomeBanners: () => base.getHomeBanners(),
    getHomeSections: async () => {
      const sections = await base.getHomeSections();
      return (await hideListPrice()) ? sections.map((s) => ({ ...s, products: s.products.map(withoutListPrice) })) : sections;
    },
    getProducts: (params) => list(base.getProducts(params)),
    getProductPage: async (query) => {
      const page = await base.getProductPage(query);
      return (await hideListPrice()) ? { ...page, products: page.products.map(withoutListPrice) } : page;
    },
    getProduct: async (id) => {
      const product = await base.getProduct(id);
      return product && (await hideListPrice()) ? withoutListPrice(product) : product;
    },
    getRelatedProducts: (id) => list(base.getRelatedProducts(id)),
  };
}

const db = withDisplay(dbProvider);

/** 기본은 자체 DB. COMMERCE_PROVIDER=mock 이면 DB 없이 더미 데이터로 화면만 볼 수 있다. */
export function getCommerce(): CommerceProvider {
  return process.env.COMMERCE_PROVIDER === "mock" ? mockProvider : db;
}
