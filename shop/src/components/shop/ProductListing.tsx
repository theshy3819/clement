// 고객 화면 상품 목록 한 벌 (분류 · 검색 · 브랜드가 함께 쓴다): 정렬·필터 줄 + 상품 격자 + 쪽 번호.
// 정렬·필터·쪽 번호는 모두 주소의 쿼리 값이라, 뒤로 가기·새로 고침·주소 공유에 그대로 남는다 (lib/product-list.ts).
import Link from "next/link";
import type { ReactNode } from "react";
import { ProductGrid } from "@/components/home/ProductSlider";
import type { ProductPage } from "@/lib/commerce";
import { activeFilterCount, clearFilters, listStateHref, pageWindow, type ProductListState } from "@/lib/product-list";
import { ProductListControls } from "./ProductListControls";
import { EmptyState } from "./ui";

type Props = {
  /** 이 목록의 주소 (쿼리 값 제외). 쪽 번호·필터 지우기 링크를 만든다 */
  pathname: string;
  state: ProductListState;
  result: ProductPage;
  /** 배지 필터에 보일 배지 (쇼핑몰 설정의 배지 목록) */
  badges: { id: string; text: string }[];
  /** 정렬·필터를 바꿔도 남길 주소 값 (검색어 q 등) */
  keep?: Record<string, string>;
  /** 건수 앞에 붙일 말 */
  lead?: ReactNode;
  /** 필터 없이도 상품이 없을 때 보일 안내 */
  empty: { title: string; desc?: string; action?: { href: string; label: string } };
};

export function ProductListing({ pathname, state, result, badges, keep = {}, lead, empty }: Props) {
  const filtered = activeFilterCount(state) > 0;
  // 필터도 없고 상품도 없으면 정렬·필터 줄을 보일 이유가 없다
  if (!result.total && !filtered) return <EmptyState {...empty} />;
  const at = { ...state, page: result.page };
  return (
    <ProductListControls state={at} total={result.total} badges={badges} keep={keep} lead={lead}>
      {result.total ? (
        <>
          <ProductGrid products={result.products} eagerCount={4} />
          <Pagination pathname={pathname} state={at} pages={result.pages} keep={keep} />
        </>
      ) : (
        <EmptyState title="조건에 맞는 상품이 없습니다" desc="가격 범위를 넓히거나 필터를 풀어 보세요." action={{ href: listStateHref(pathname, clearFilters(state), keep), label: "필터 지우기" }} />
      )}
    </ProductListControls>
  );
}

const cell = "grid h-10 min-w-10 place-items-center px-2 text-[14px]";

/** 쪽 번호. 한 쪽뿐이면 그리지 않는다. 1 … 4 5 [6] 7 8 … 20 */
export function Pagination({ pathname, state, pages, keep = {} }: { pathname: string; state: ProductListState; pages: number; keep?: Record<string, string> }) {
  if (pages <= 1) return null;
  const { page } = state;
  const href = (p: number) => listStateHref(pathname, { ...state, page: p }, keep);
  const step = (label: string, p: number, text: string) =>
    p >= 1 && p <= pages ? (
      <Link href={href(p)} aria-label={label} rel={p < page ? "prev" : "next"} className={`${cell} text-ink hover:bg-[#f4f4f5]`}>
        <span aria-hidden>{text}</span>
      </Link>
    ) : (
      <span aria-hidden className={`${cell} text-[#ccc]`}>
        {text}
      </span>
    );
  return (
    <nav aria-label="쪽 번호" className="mt-12 flex justify-center lg:mt-16">
      <ul className="flex flex-wrap items-center justify-center gap-1">
        <li>{step("이전 쪽", page - 1, "‹")}</li>
        {/* 좁은 화면에서는 앞뒤 한 쪽씩만 보여 한 줄에 들어오게 한다 */}
        {pageWindow(page, pages).map((p, i) =>
          p === null ? (
            <li key={`gap-${i}`} aria-hidden className={`${cell} text-sub`}>
              …
            </li>
          ) : (
            <li key={p} className={Math.abs(p - page) > 1 && p !== 1 && p !== pages ? "hidden sm:block" : ""}>
              {p === page ? (
                <span aria-current="page" className={`${cell} bg-ink font-bold text-white`}>
                  <span className="sr-only">현재 쪽 </span>
                  {p}
                </span>
              ) : (
                <Link href={href(p)} aria-label={`${p}쪽`} className={`${cell} text-ink hover:bg-[#f4f4f5]`}>
                  {p}
                </Link>
              )}
            </li>
          ),
        )}
        <li>{step("다음 쪽", page + 1, "›")}</li>
      </ul>
    </nav>
  );
}
