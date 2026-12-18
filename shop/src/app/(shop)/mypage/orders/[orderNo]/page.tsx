import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { ReviewWriter } from "@/components/account/ReviewWriter";
import { OrderDetailView } from "@/components/shop/OrderDetailView";
import { Container, PageTitle, Skeleton } from "@/components/shop/ui";
import { getCustomer } from "@/lib/server/customer/auth";
import { getCustomerOrder } from "@/lib/server/customer/orders";
import { listReviewableItems } from "@/lib/server/reviews";

export const metadata: Metadata = { title: "주문 상세" };

export default function MyOrderPage(
  props: PageProps<"/mypage/orders/[orderNo]">,
) {
  return (
    <Container size="narrow">
      <Link
        href="/mypage"
        className="mt-6 inline-block text-[13px] text-sub hover:text-ink"
      >
        ← 주문 내역
      </Link>
      <PageTitle>주문 상세</PageTitle>
      <Suspense fallback={<Skeleton className="h-80" />}>
        <MyOrder {...props} />
      </Suspense>
    </Container>
  );
}

async function MyOrder({ params }: PageProps<"/mypage/orders/[orderNo]">) {
  const { orderNo } = await params;
  const me = await getCustomer();
  if (!me)
    redirect(`/login?next=${encodeURIComponent(`/mypage/orders/${orderNo}`)}`);
  const [order, reviewable] = await Promise.all([getCustomerOrder(me.id, orderNo), listReviewableItems(me.id, orderNo)]);
  if (!order) notFound();
  return (
    <div className="pb-16">
      <OrderDetailView order={order} canCancel />
      <ReviewWriter items={reviewable} />
    </div>
  );
}
