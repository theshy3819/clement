import type { Metadata } from "next";
import { Container, EmptyState } from "@/components/shop/ui";

export const metadata: Metadata = { title: "페이지를 찾을 수 없습니다", robots: { index: false } };

/** 없는 상품·분류·주소. 응답 코드 404 는 proxy.ts(상품·분류)와 Next(없는 경로)가 정한다 */
export default function ShopNotFound() {
  return (
    <Container size="narrow">
      <EmptyState title="페이지를 찾을 수 없습니다" desc="판매가 끝났거나 주소가 바뀐 상품일 수 있어요." action={{ href: "/", label: "홈으로" }} />
    </Container>
  );
}
