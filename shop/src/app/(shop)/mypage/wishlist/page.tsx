import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { WishlistProducts } from "@/components/product/WishlistProducts";
import { Container, GridSkeleton, PageTitle } from "@/components/shop/ui";
import { getCustomer } from "@/lib/server/customer/auth";

export const metadata: Metadata = { title: "보관함", robots: { index: false } };

export default function WishlistPage() {
  return (
    <Container>
      <PageTitle sub="상품 상세에서 하트를 눌러 담아 둔 상품입니다.">보관함</PageTitle>
      <div className="pb-16">
        <Suspense fallback={<GridSkeleton />}>
          <Body />
        </Suspense>
      </div>
    </Container>
  );
}

async function Body() {
  if (!(await getCustomer())) redirect("/login?next=/mypage/wishlist");
  return <WishlistProducts />;
}