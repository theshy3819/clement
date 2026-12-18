import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ProductListing } from "@/components/shop/ProductListing";
import { Container, GridSkeleton, Skeleton } from "@/components/shop/ui";
import { getCommerce } from "@/lib/commerce";
import { imageSources } from "@/lib/image";
import { parseListState } from "@/lib/product-list";
import { getBrandInfo, listBrands } from "@/lib/server/brands";
import { getSettings } from "@/lib/server/settings";

const nameOf = async (params: PageProps<"/brand/[name]">["params"]) => decodeURIComponent((await params).name);

export async function generateMetadata({ params }: PageProps<"/brand/[name]">): Promise<Metadata> {
  const name = await nameOf(params);
  if (!(await listBrands()).some((b) => b.name === name)) return { title: "브랜드를 찾을 수 없습니다", robots: { index: false } };
  const intro = (await getBrandInfo(name))?.intro.replace(/\s+/g, " ").trim();
  return { title: name, description: intro ? intro.slice(0, 150) : `${name} 상품 모아보기` };
}

export default function BrandPage(props: PageProps<"/brand/[name]">) {
  return (
    <Container>
      <Suspense
        fallback={
          <div className="pt-6 lg:pt-12">
            <Skeleton className="mb-8 h-8 w-40" />
            <GridSkeleton />
          </div>
        }
      >
        <Content {...props} />
      </Suspense>
    </Container>
  );
}

async function Content({ params, searchParams }: PageProps<"/brand/[name]">) {
  const name = await nameOf(params);
  const [brands, settings, sp, info] = await Promise.all([listBrands(), getSettings(), searchParams, getBrandInfo(name)]);
  // 숨긴 브랜드·없는 브랜드는 주소로 바로 들어와도 막는다
  if (!brands.some((b) => b.name === name)) notFound();
  const state = parseListState(sp, settings.badges.map((b) => b.id));
  const result = await getCommerce().getProductPage({ brand: name, ...state });
  return (
    <>
      <div className="pb-5 pt-6 lg:pt-12">
        <Link href="/brand" className="text-[12px] text-sub hover:text-ink">
          브랜드
        </Link>
        <h1 className="text-[22px] font-bold tracking-tight text-ink lg:text-[28px]">{name}</h1>
        {(info?.logoUrl || info?.intro) && (
          <div className="mt-4 flex flex-col gap-4 rounded-2xl border border-line p-5 sm:flex-row sm:items-center lg:gap-6 lg:p-6">
            {info.logoUrl && (
              // eslint-disable-next-line @next/next/no-img-element -- 관리자가 올린 브랜드 로고 (여러 크기 srcset)
              <img {...imageSources(info.logoUrl, "160px", { animate: true })} alt={`${name} 로고`} className="h-16 w-auto max-w-[160px] shrink-0 object-contain object-left lg:h-20" />
            )}
            {info.intro && <p className="whitespace-pre-line text-[13px] leading-relaxed text-sub lg:text-[14px]">{info.intro}</p>}
          </div>
        )}
      </div>
      <ProductListing
        pathname={`/brand/${encodeURIComponent(name)}`}
        state={state}
        result={result}
        badges={settings.badges.map((b) => ({ id: b.id, text: b.text }))}
        empty={{ title: "준비 중인 상품입니다", action: { href: "/brand", label: "브랜드 목록" } }}
      />
    </>
  );
}
