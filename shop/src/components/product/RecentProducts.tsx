"use client";

import { useEffect, useState } from "react";
import { ProductGrid } from "@/components/home/ProductSlider";
import { EmptyState, GridSkeleton } from "@/components/shop/ui";
import { api } from "@/lib/client/api";
import { clearRecent, readRecent } from "@/lib/client/recent";
import type { Product } from "@/lib/commerce";

/** 이 브라우저에서 최근에 본 상품 (최신순). 판매가 끝난 상품은 빠진다 */
export function RecentProducts() {
  const [products, setProducts] = useState<Product[] | null>(null);

  useEffect(() => {
    let alive = true;
    const ids = readRecent();
    const load = ids.length ? api<{ products: Product[] }>(`/api/products?ids=${ids.join(",")}`).then((r) => r.products) : Promise.resolve([]);
    load.catch(() => []).then((list) => alive && setProducts(list));
    return () => {
      alive = false;
    };
  }, []);

  if (products === null) return <GridSkeleton />;
  if (!products.length) return <EmptyState title="최근 본 상품이 없어요." desc="상품을 둘러보면 여기에 모아 드려요." action={{ href: "/", label: "쇼핑하러 가기" }} />;
  return (
    <>
      <div className="mb-5 flex items-center justify-between text-[13px] text-sub">
        <p>
          최근 본 상품 <b className="text-ink">{products.length}</b>개
        </p>
        <button
          type="button"
          className="underline underline-offset-4 hover:text-ink"
          onClick={() => {
            clearRecent();
            setProducts([]);
          }}
        >
          전체 삭제
        </button>
      </div>
      <ProductGrid products={products} eagerCount={4} />
    </>
  );
}
