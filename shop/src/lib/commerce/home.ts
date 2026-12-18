import type { Banner, Category, HomeSection, Product } from "./types";

// 조건으로 상품을 모으는 분류(인기·할인·신상품 등)는 분류의 자동 규칙(categories.auto_rule)으로 만든다.
// 규칙 종류와 화면 이름은 lib/category-auto-rule.ts, 상품을 모으는 SQL 은 lib/commerce/db.ts.

/** 트리에서 카테고리와 상위 카테고리를 찾는다. */
export function findCategory(tree: Category[], id: string): { category: Category; parent: Category | null } | null {
  for (const c of tree) {
    if (c.id === id) return { category: c, parent: null };
    const child = c.children?.find((s) => s.id === id);
    if (child) return { category: child, parent: c };
  }
  return null;
}

export const filterByCategory = (products: Product[], categoryId: string) =>
  products.filter((p) => p.categoryIds.some((c) => c === categoryId || c.startsWith(`${categoryId}-`)));

// 메인 화면 구성 (더미 데이터용. DB 를 쓰는 상점은 관리자 > 배너 관리 · 메인 진열에서 정한다).

/** 데모 큰 배너. 그림은 public/demo (npm run demo:images). scripts/seed.ts 가 같은 내용을 DB 에 넣는다 */
export const homeBanners: Banner[] = [
  {
    id: "b1",
    eyebrow: "이번 주 혜택",
    title: "매일 쓰는 것들\n최대 25% 할인",
    subtitle: "자주 찾는 상품을 좋은 가격에 만나 보세요",
    href: "/category/sale",
    imageUrl: "/demo/banner-sale-pc.webp",
    mobileImageUrl: "/demo/banner-sale-mobile.webp",
    background: "linear-gradient(135deg, #2f5d62 0%, #1d3d42 100%)",
    dark: true,
  },
  {
    id: "b2",
    eyebrow: "NEW",
    title: "새로 들어온 상품",
    subtitle: "이번 달에 새로 준비한 상품을 모았습니다",
    href: "/category/new",
    imageUrl: "/demo/banner-new-pc.webp",
    mobileImageUrl: "/demo/banner-new-mobile.webp",
    background: "linear-gradient(135deg, #8a5a44 0%, #5b3a2c 100%)",
    dark: true,
  },
];

export function buildHomeSections(products: Product[]): HomeSection[] {
  const inTop = (top: string) => filterByCategory(products, top);
  const sections: HomeSection[] = [
    {
      id: "best",
      title: "BEST",
      subtitle: "가장 많이 찾는 상품",
      layout: "slider",
      products: products.filter((p) => p.badges?.some((b) => b.id === "BEST")),
    },
    {
      id: "new",
      title: "NEW",
      subtitle: "새로 들어온 상품",
      layout: "grid",
      products: products.filter((p) => p.badges?.some((b) => b.id === "NEW")),
      moreHref: "/category/new",
    },
    {
      id: "living",
      title: "생활·주방",
      subtitle: "집에서 매일 쓰는 물건",
      layout: "slider",
      products: inTop("living"),
      moreHref: "/category/living",
    },
    {
      id: "food",
      title: "식품",
      subtitle: "커피와 간식, 식탁에 올리는 것들",
      layout: "slider",
      products: inTop("food"),
      moreHref: "/category/food",
    },
    {
      id: "beauty",
      title: "뷰티",
      subtitle: "순하게 쓰는 기초와 바디 제품",
      layout: "slider",
      products: inTop("beauty"),
      moreHref: "/category/beauty",
    },
  ];
  return sections.filter((s) => s.products.length > 0);
}
