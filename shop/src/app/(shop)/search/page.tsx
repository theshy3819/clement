import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { headers } from "next/headers";
import { after, connection } from "next/server";
import { Suspense } from "react";
import { ProductListing } from "@/components/shop/ProductListing";
import { Container, GridSkeleton } from "@/components/shop/ui";
import { getCommerce } from "@/lib/commerce";
import { parseListState } from "@/lib/product-list";
import { clientIp } from "@/lib/server/rate-limit";
import { logSearch, normalizeQuery, popularKeywords } from "@/lib/server/search";
import { getSettings } from "@/lib/server/settings";

export const metadata: Metadata = { title: "검색", robots: { index: false } };

export default function SearchPage(props: PageProps<"/search">) {
  return (
    <Container>
      <div className="mx-auto max-w-[720px] pb-4 pt-6 lg:pt-12">
        <h1 className="sr-only">상품 검색</h1>
        <Suspense fallback={<div className="h-12" />}>
          <SearchBox {...props} />
        </Suspense>
        <Suspense fallback={<div className="mt-4 h-8" />}>
          <Popular />
        </Suspense>
      </div>
      <Suspense fallback={<GridSkeleton />}>
        <Results {...props} />
      </Suspense>
    </Container>
  );
}

const queryOf = async (sp: PageProps<"/search">["searchParams"]) => {
  const q = (await sp).q;
  return normalizeQuery(typeof q === "string" ? q : "");
};

async function SearchBox({ searchParams }: PageProps<"/search">) {
  const q = await queryOf(searchParams);
  return (
    <Form action="/search" role="search" className="flex gap-2">
      <input
        name="q"
        type="search"
        defaultValue={q}
        maxLength={50}
        autoFocus={!q}
        placeholder="상품명을 입력하세요"
        aria-label="검색어"
        className="h-12 min-w-0 flex-1 rounded-lg border border-ink px-4 text-[15px] outline-none"
      />
      <button className="h-12 shrink-0 rounded-lg bg-ink px-5 text-[14px] font-semibold text-white">검색</button>
    </Form>
  );
}

async function Popular() {
  const { words, auto } = await popularKeywords();
  if (!words.length) return null;
  return (
    <div className="mt-4">
      {/* 관리자가 직접 고른 목록이면 '추천 검색어', 검색 기록으로 자동 집계한 순위면 '인기검색어' */}
      <p className="mb-2 text-[13px] font-bold text-ink">{auto ? "인기검색어" : "추천 검색어"}</p>
      <ol className="flex flex-wrap gap-2">
        {words.map((w, i) => (
          <li key={w}>
            <Link href={`/search?${new URLSearchParams({ q: w })}`} className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-[13px] text-ink hover:border-ink">
              <b className="text-brand">{i + 1}</b>
              {w}
            </Link>
          </li>
        ))}
      </ol>
    </div>
  );
}

async function Results({ searchParams }: PageProps<"/search">) {
  const q = await queryOf(searchParams);
  if (!q) return <div className="pb-16" />;
  const [sp, settings, h] = await Promise.all([searchParams, getSettings(), headers()]);
  const state = parseListState(sp, settings.badges.map((b) => b.id));
  const result = await getCommerce().getProductPage({ search: q, ...state });
  const ip = clientIp(h);
  // 요청 때만 실행 (미리 그리기 중에는 기록하지 않는다)
  await connection();
  // 응답을 보낸 뒤 기록 (인기검색어 자동 집계용). 쪽을 넘기거나 필터를 바꿀 때는 다시 세지 않는다
  const first = state.page === 1 && !sp.sort && !sp.min && !sp.max && !sp.stock && !sp.badge;
  if (first) after(() => logSearch(q, ip).catch(() => {}));
  return (
    <div className="pb-16">
      <ProductListing
        pathname="/search"
        state={state}
        result={result}
        badges={settings.badges.map((b) => ({ id: b.id, text: b.text }))}
        keep={{ q }}
        lead={
          <>
            <b className="text-ink">‘{q}’</b> 검색 결과
          </>
        }
        empty={{ title: "검색 결과가 없습니다", desc: "단어를 줄이거나 다른 말로 찾아보세요.", action: { href: "/", label: "홈으로" } }}
      />
    </div>
  );
}
