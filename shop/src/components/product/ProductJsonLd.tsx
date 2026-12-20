import { connection } from "next/server";
import type { ProductDetail } from "@/lib/commerce";
import { detailText } from "@/lib/detail-layout";
import { breadcrumbJsonLd, jsonLdText, productJsonLd } from "@/lib/product-jsonld";
import { siteUrl } from "@/lib/server/mail/send";
import { reviewSummary } from "@/lib/server/reviews";

/**
 * 상품 구조화 데이터 (검색 결과의 가격·재고·별점 표시용). 화면에는 아무것도 그리지 않는다.
 * 별점은 승인되어 보이는 구매 후기가 하나라도 있을 때만 넣는다 (화면의 평균 별점과 같은 값).
 * crumbs: 화면 위쪽 경로 표시와 같은 분류 순서.
 */
export async function ProductJsonLd({ product, crumbs }: { product: ProductDetail; crumbs: { name: string; path: string }[] }) {
  let site: string;
  try {
    site = siteUrl();
  } catch {
    return null; // 운영인데 SITE_URL 이 없으면 주소를 만들 수 없다
  }
  // 후기 요약은 캐시하지 않는 조회라 요청 때 실행되게 표시한다 (Cache Components 규칙)
  await connection();
  const n = Number(product.id);
  const summary = process.env.COMMERCE_PROVIDER !== "mock" && Number.isInteger(n) && n > 0 ? await reviewSummary(n) : null;
  const data = productJsonLd(
    { ...product, images: [product.imageUrl ?? product.slides?.[0] ?? "", ...product.images] },
    { site, rating: summary && summary.rated > 0 ? { count: summary.rated, average: summary.avg } : null, description: detailText(product.detailLayout) },
  );
  const trail = breadcrumbJsonLd(site, [...crumbs, { name: product.name, path: `/product/${product.id}` }]);
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdText(data) }} />
      {trail && crumbs.length > 0 && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdText(trail) }} />}
    </>
  );
}
