"use client";

import { useEffect, useState } from "react";
import { ProductGrid } from "@/components/home/ProductSlider";
import { EmptyState, GridSkeleton } from "@/components/shop/ui";
import { api } from "@/lib/client/api";
import type { Product } from "@/lib/commerce";

/** 내 보관함 (최근에 담은 순). 판매가 끝난 상품은 빠진다 */
export function WishlistProducts() {
  const [products, setProducts] = useState<Product[] | null>(null);

  useEffect(() => {
    let alive = true;
    api<{ ids: number[] }>("/api/wishlist")
      .then(({ ids }) => (ids.length ? api<{ products: Product[] }>(`/api/products?ids=${ids.join(",")}`).then((r) => r.products) : []))
      .catch(() => [])
      .then((list) => alive && setProducts(list));
    return () => {
      alive = false;
    };
  }, []);

  if (products === null) return <GridSkeleton />;
  if (!products.length) return <EmptyState title="보관함에 담은 상품이 없어요." desc="상품 상세의 하트를 누르면 여기에 모아 드려요." action={{ href: "/", label: "쇼핑하러 가기" }} />;
  return (
    <>
      <p className="mb-5 text-[13px] text-sub">
        보관한 상품 <b className="text-ink">{products.length}</b>개
      </p>
      <ProductGrid products={products} eagerCount={4} />
    </>
  );
}