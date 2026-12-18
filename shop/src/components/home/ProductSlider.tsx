import type { Product } from "@/lib/commerce";
import { ProductCard } from "../product/ProductCard";
import { SlideTrack } from "./SlideTrack";

/** 가로로 넘기는 한 줄 진열. 한 화면에 PC 4개, 모바일 2개. 저절로 넘어가고 PC 는 양옆 버튼으로도 넘긴다 (SlideTrack) */
export function ProductSlider({ products, label = "상품 진열" }: { products: Product[]; label?: string }) {
  return (
    <SlideTrack label={label} itemClassName="w-[calc((100%-12px)/2)] sm:w-[calc((100%-24px)/3)] lg:w-[calc((100%-60px)/4)]">
      {products.map((p) => (
        <ProductCard key={p.id} product={p} />
      ))}
    </SlideTrack>
  );
}

/**
 * 순위 진열 (WEEKLY BEST): 카드에 순위를 붙여 가로로 넘긴다.
 * PC 는 한 화면에 한 줄 4개. 모바일은 한 화면에 2개씩 두 줄(1 2 / 3 4)이고 옆으로 넘기면 다음 네 개가 나온다.
 */
export function RankSlider({ products, label = "순위 진열" }: { products: Product[]; label?: string }) {
  return (
    <SlideTrack label={label} twoRowsOnMobile itemClassName="lg:w-[calc((100%-60px)/4)]">
      {products.map((p, i) => (
        <ProductCard key={p.id} product={p} rank={i + 1} priority={i < 4} />
      ))}
    </SlideTrack>
  );
}

/**
 * eagerCount: 첫 줄처럼 바로 보이는 카드 수. 그 사진은 미루지 않고 먼저 받는다.
 * four: 넓은 PC 화면에서도 한 줄 4개로 둔다 (메인 진열). 기본은 넓은 화면에서 5개 (분류·검색 목록)
 */
export function ProductGrid({ products, eagerCount = 0, four = false }: { products: Product[]; eagerCount?: number; four?: boolean }) {
  return (
    <div className={`grid grid-cols-2 gap-x-3 gap-y-8 lg:grid-cols-4 lg:gap-x-5 lg:gap-y-14 ${four ? "" : "xl:grid-cols-5"}`}>
      {products.map((p, i) => (
        <ProductCard key={p.id} product={p} priority={i < eagerCount} />
      ))}
    </div>
  );
}
