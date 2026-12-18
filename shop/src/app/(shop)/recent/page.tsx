import type { Metadata } from "next";
import { RecentProducts } from "@/components/product/RecentProducts";
import { Container, PageTitle } from "@/components/shop/ui";

export const metadata: Metadata = { title: "최근 본 상품", robots: { index: false } };

export default function RecentPage() {
  return (
    <Container>
      <PageTitle sub="이 기기에서 최근에 본 상품을 20개까지 보여 드려요.">최근 본 상품</PageTitle>
      <div className="pb-16">
        <RecentProducts />
      </div>
    </Container>
  );
}
