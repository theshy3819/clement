import type { Metadata } from "next";
import { OrderLookupClient } from "@/components/shop/OrderLookupClient";
import { Container, PageTitle } from "@/components/shop/ui";

export const metadata: Metadata = { title: "주문 조회" };

export default function OrderLookupPage() {
  return (
    <Container size="narrow">
      <PageTitle sub="주문 시 입력한 주문번호와 휴대폰 번호로 조회할 수 있습니다.">비회원 주문조회</PageTitle>
      <OrderLookupClient />
    </Container>
  );
}
