import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ProductListing } from "@/components/shop/ProductListing";
import { Container, GridSkeleton, Skeleton } from "@/components/shop/ui";
import { getCommerce } from "@/lib/commerce";
import { findCategory } from "@/lib/commerce/home";
import { parseListState } from "@/lib/product-list";
import { getSettings } from "@/lib/server/settings";

export async function generateMetadata({ params }: PageProps<"/category/[id]">): Promise<Metadata> {
  const found = findCategory(await getCommerce().getCategories(), (await params).id);
  if (!found) return { title: "분류를 찾을 수 없습니다", robots: { index: false } };
  const { category, parent } = found;
  return { title: parent ? `${category.name} - ${parent.name}` : category.name, description: `${parent ? `${parent.name} ` : ""}${category.name} 상품 모음` };
}

export default function CategoryPage(props: PageProps<"/category/[id]">) {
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
        <CategoryContent {...props} />
      </Suspense>
    </Container>
  );
}

async function CategoryContent({ params, searchParams }: PageProps<"/category/[id]">) {
  const { id } = await params;
  const commerce = getCommerce();
  const [tree, settings, sp] = await Promise.all([commerce.getCategories(), getSettings(), searchParams]);
  const found = findCategory(tree, id);
  if (!found) notFound();

  // 정렬·필터·쪽 번호는 주소에서 읽고, 그 쪽의 상품만 가져온다
  const state = parseListState(sp, settings.badges.map((b) => b.id));
  const result = await commerce.getProductPage({ categoryId: id, ...state });

  const { category, parent } = found;
  const chipsOf = parent ?? (category.children ? category : null);

  return (
    <>
      <div className="pb-5 pt-6 lg:pt-12">
        {parent && (
          <Link href={`/category/${parent.id}`} className="text-[12px] text-sub hover:text-ink">
            {parent.name}
          </Link>
        )}
        <h1 className="text-[22px] font-bold tracking-tight text-ink lg:text-[28px]">{category.name}</h1>
      </div>

      {chipsOf?.children && (
        <nav aria-label="하위 카테고리" className="no-scrollbar -mx-4 mb-6 flex gap-2 overflow-x-auto px-4 lg:mx-0 lg:px-0">
          {[{ id: chipsOf.id, name: "전체" }, ...chipsOf.children].map((c) => {
            const active = c.id === id;
            return (
              <Link
                key={c.id}
                href={`/category/${c.id}`}
                aria-current={active ? "page" : undefined}
                className={`shrink-0 border px-4 py-2 text-[13px] font-semibold tracking-[0.02em] transition-colors ${
                  active ? "border-ink bg-ink text-white" : "border-line text-sub hover:border-ink hover:text-ink"
                }`}
              >
                {c.name}
              </Link>
            );
          })}
        </nav>
      )}

      <ProductListing
        pathname={`/category/${id}`}
        state={state}
        result={result}
        badges={settings.badges.map((b) => ({ id: b.id, text: b.text }))}
        empty={{ title: "준비 중인 상품입니다", desc: "곧 새로운 상품으로 찾아올게요.", action: { href: "/", label: "홈으로" } }}
      />
    </>
  );
}
