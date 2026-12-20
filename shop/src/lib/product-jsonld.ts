// 상품 화면의 구조화 데이터 (schema.org Product · Offer · BreadcrumbList). 검색 결과에 가격·재고·별점이 보이게 한다.
// 부수효과 없는 함수만 둔다 (값을 만드는 곳: app/(shop)/product/[id]/page.tsx).

export type JsonLdProductInput = {
  id: string;
  name: string;
  /** 상품 문구 (없으면 "") */
  description: string;
  /** 대표 사진과 추가 사진 (없는 것은 빼고 넘긴다) */
  images: string[];
  brand?: string;
  /** 정가 */
  price: number;
  /** 지금 판매가가 정가보다 낮을 때의 판매가. 회원 등급가는 넣지 않는다 (누구에게나 보이는 가격만) */
  salePrice?: number;
  /** 기간 할인이 끝나는 때 (ISO) */
  saleEndsAt?: string | null;
  soldOut?: boolean;
  /** 가격 문의 상품: 가격(Offer)을 내보내지 않는다 */
  priceInquiry?: boolean;
};

/** 별점: 승인되어 보이는 구매 후기의 수와 평균. 후기가 없으면 넘기지 않는다 */
export type JsonLdRating = { count: number; average: number };

const DESCRIPTION_MAX = 500;

const absolute = (site: string, url: string) => (/^https?:\/\//.test(url) ? url : `${site}${url.startsWith("/") ? "" : "/"}${url}`);

/** 줄바꿈·연속 공백을 한 칸으로 줄인 글 (태그는 넣지 않는 칸이지만 혹시 있으면 뗀다) */
export const plainText = (v: string, max = DESCRIPTION_MAX) =>
  v
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .trim();

/** 상품 구조화 데이터. site 는 끝에 / 가 없는 기준 주소 */
export function productJsonLd(p: JsonLdProductInput, opts: { site: string; rating?: JsonLdRating | null; description?: string }): Record<string, unknown> {
  const url = `${opts.site}/product/${p.id}`;
  const description = plainText(p.description) || plainText(opts.description ?? "");
  const images = [...new Set(p.images.filter(Boolean))].map((u) => absolute(opts.site, u));
  const rating = opts.rating && opts.rating.count > 0 && opts.rating.average > 0 ? opts.rating : null;
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: p.name,
    url,
    // 상품 번호 (카탈로그 피드의 id 와 같다)
    sku: p.id,
    ...(images.length ? { image: images } : {}),
    ...(description ? { description } : {}),
    ...(p.brand?.trim() ? { brand: { "@type": "Brand", name: p.brand.trim() } } : {}),
    ...(rating ? { aggregateRating: { "@type": "AggregateRating", ratingValue: rating.average, reviewCount: rating.count, bestRating: 5, worstRating: 1 } } : {}),
    ...(p.priceInquiry
      ? {}
      : {
          offers: {
            "@type": "Offer",
            url,
            priceCurrency: "KRW",
            price: p.salePrice ?? p.price,
            availability: p.soldOut ? "https://schema.org/OutOfStock" : "https://schema.org/InStock",
            itemCondition: "https://schema.org/NewCondition",
            ...(p.salePrice !== undefined && p.saleEndsAt ? { priceValidUntil: p.saleEndsAt.slice(0, 10) } : {}),
          },
        }),
  };
}

/** 화면의 경로 표시(상위 분류 › 분류)와 같은 순서의 BreadcrumbList. 비어 있으면 null */
export function breadcrumbJsonLd(site: string, crumbs: { name: string; path: string }[]): Record<string, unknown> | null {
  if (!crumbs.length) return null;
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.name, item: `${site}${c.path}` })),
  };
}

/**
 * <script type="application/ld+json"> 안에 넣을 글. 상품명·설명에 </script> 나 <!-- 가 들어 있어도 태그가 끊기지 않게
 * < > & 와 줄 구분 문자를 유니코드 표기로 바꾼다 (JSON 으로 읽으면 같은 값)
 */
export const jsonLdText = (data: unknown) =>
  JSON.stringify(data).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
