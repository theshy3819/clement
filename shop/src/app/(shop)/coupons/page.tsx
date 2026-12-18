import type { Metadata } from "next";
import { CouponZone } from "@/components/shop/CouponZone";
import { Container, PageTitle } from "@/components/shop/ui";

export const metadata: Metadata = { title: "쿠폰존" };

export default function CouponZonePage() {
  return (
    <Container size="medium">
      <PageTitle sub="받은 쿠폰은 주문서에서 쓸 수 있습니다.">쿠폰존</PageTitle>
      <CouponZone />
    </Container>
  );
}
