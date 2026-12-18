import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Container, EmptyState, Skeleton } from "@/components/shop/ui";
import { thumbSrc } from "@/lib/image";
import { listBrands } from "@/lib/server/brands";

export const metadata: Metadata = { title: "브랜드", description: "브랜드별 상품 모아보기" };

export default function BrandsPage() {
  return (
    <Container>
      <h1 className="pb-5 pt-6 text-[22px] font-bold tracking-tight text-ink lg:pt-12 lg:text-[28px]">브랜드</h1>
      <Suspense fallback={<Skeleton className="h-64" />}>
        <List />
      </Suspense>
    </Container>
  );
}

async function List() {
  const brands = await listBrands();
  if (!brands.length) return <EmptyState title="준비 중입니다" action={{ href: "/", label: "홈으로" }} />;
  return (
    <ul className="grid grid-cols-2 gap-2 pb-16 sm:grid-cols-3 lg:grid-cols-4">
      {brands.map((b) => (
        <li key={b.name}>
          <Link href={`/brand/${encodeURIComponent(b.name)}`} className="flex items-center justify-between gap-2 rounded-xl border border-line px-4 py-3.5 hover:border-ink">
            {b.logoUrl && (
              // eslint-disable-next-line @next/next/no-img-element -- 관리자가 올린 브랜드 로고
              <img src={thumbSrc(b.logoUrl)} alt="" loading="lazy" className="h-6 w-12 shrink-0 object-contain" />
            )}
            <span className="min-w-0 flex-1 truncate text-[14px] font-semibold text-ink">{b.name}</span>
            <span className="ml-2 shrink-0 text-[12px] text-sub">{b.count}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
