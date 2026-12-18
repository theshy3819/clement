import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PixelEvent } from "@/components/analytics/MetaPixel";
import { CheckoutDraftClear } from "@/components/shop/CheckoutDraftClear";
import { CheckoutSteps } from "@/components/shop/CheckoutSteps";
import { OrderDetailView } from "@/components/shop/OrderDetailView";
import { Container, PageTitle, Skeleton, btn } from "@/components/shop/ui";
import { purchaseEventId } from "@/lib/meta-events";
import { isCard } from "@/lib/shop-types";
import { orderViewer } from "@/lib/server/order-access";
import { findOwnOrder, toOrderDetail } from "@/lib/server/orders";

export const metadata: Metadata = { title: "주문 완료" };

export default function OrderCompletePage(props: PageProps<"/order/complete">) {
  return (
    <Container size="narrow">
      <Suspense fallback={<Skeleton className="h-80" />}>
        <Complete {...props} />
      </Suspense>
    </Container>
  );
}

async function Complete({ searchParams }: PageProps<"/order/complete">) {
  const raw = (await searchParams).orderNo;
  const orderNo = Array.isArray(raw) ? raw[0] : raw;
  if (!orderNo) notFound();
  // 주문한 회원 본인, 주문한 브라우저, [재결제] 비회원 주문조회로 인증한 브라우저가 볼 수 있다
  const { customer, who } = await orderViewer();
  const order = await findOwnOrder(orderNo, who);
  if (!order) notFound();
  const view = await toOrderDetail(order);
  const cancelled = view.status === "cancelled" || view.status === "expired";
  // 카드 승인은 됐지만 입금 처리하지 못한 주문 (재고 부족, 결제 확인 필요): 완료가 아니다
  const held = order.status === "pending_payment" && (order.refundNeeded || !!order.payIssue);
  const title =
    cancelled
      ? "취소된 주문입니다"
      : held
        ? "결제를 확인하고 있습니다"
      : view.bankTransfer
        ? "주문이 접수되었습니다"
        : view.payable
          ? "결제가 아직 끝나지 않았습니다"
          : "주문이 완료되었습니다";
  // 메타 구매 전환: 결제가 끝난 카드 주문만 픽셀로 보낸다. 주문번호로 한 번만 센다.
  // 서버(전환 API)도 같은 시점에 같은 event_id 로 보낸다. 무통장은 입금 처리 때 서버만 보낸다 (lib/server/meta-purchase.ts)
  const purchased = isCard(view.paymentMethod) && view.status !== "pending_payment" && view.status !== "cancelled" && view.status !== "expired";
  return (
    <div className="pb-16">
      {purchased && (
        <PixelEvent
          event="Purchase"
          items={view.items.map((i) => ({ id: i.productId, quantity: i.quantity, item_price: i.unitPrice }))}
          value={view.total}
          eventId={purchaseEventId(view.orderNo)}
          onceKey={purchaseEventId(view.orderNo)}
        />
      )}
      <PageTitle
        sub={
          cancelled || held
            ? undefined
            : view.bankTransfer
              ? "아래 계좌로 입금하시면 확인 후 배송을 준비합니다."
              : view.payable
                ? "결제를 마치면 주문이 접수됩니다."
                : customer
                  ? "주문 내역은 마이페이지에서 확인할 수 있어요."
                  : "주문번호와 휴대폰 번호로 주문을 조회할 수 있어요. 주문번호를 적어 두세요."
        }
      >
        {title}
      </PageTitle>
      {/* 주문이 남아 있으면 쓰던 주문서는 더 필요 없다. 취소된 주문이면 다시 주문할 때 쓰도록 둔다 */}
      {!cancelled && <CheckoutDraftClear />}
      {!cancelled && !held && <CheckoutSteps current={view.bankTransfer || view.payable ? 2 : 3} />}
      {held && (
        <p role="status" className="mb-5 rounded-lg bg-[#fff0f0] px-4 py-3 text-[13px] leading-5 text-[#d93036]">
          {order.refundNeeded
            ? "결제는 확인됐지만 그 사이 품절된 상품이 있습니다. 결제는 취소(환불)해 드리며 고객센터에서 연락드리겠습니다."
            : "결제 내용을 확인하고 있습니다. 확인이 끝나면 주문이 접수되며, 문제가 있으면 고객센터에서 연락드리겠습니다."}
        </p>
      )}
      <OrderDetailView order={view} canCancel />
      <div className="mt-8 flex gap-2">
        {cancelled ? (
          <Link href="/cart" className={`${btn.outline} flex-1`}>
            장바구니 보기
          </Link>
        ) : (
          <Link href={customer ? "/mypage#orders" : "/orders/lookup"} className={`${btn.outline} flex-1`}>
            {customer ? "주문 내역" : "주문 조회"}
          </Link>
        )}
        <Link href="/" className={`${btn.primary} flex-1`}>
          쇼핑 계속하기
        </Link>
      </div>
    </div>
  );
}
