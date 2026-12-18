import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { CardPayClient } from "@/components/shop/CardPayClient";
import { CheckoutSteps } from "@/components/shop/CheckoutSteps";
import { Container, PageTitle, Skeleton } from "@/components/shop/ui";
import { ORDER_NO_RE, orderViewer } from "@/lib/server/order-access";
import { findOwnOrder, hasCardAttempt, payAmountOf } from "@/lib/server/orders";
import { availableMethods, cardProviderId } from "@/lib/server/payments/config";
import { isPayNote, PAY_NOTES } from "@/lib/server/payments/return-url";
import { hasOpenAttempt } from "@/lib/server/payments/service";
import { getSettings } from "@/lib/server/settings";
import { canPayByCard, isGateMethod, type PaymentMethod } from "@/lib/shop-types";

export const metadata: Metadata = { title: "카드 결제" };

export default function CardPayPage(props: PageProps<"/order/pay/[orderNo]">) {
  return (
    <Container size="narrow">
      <PageTitle>카드 결제</PageTitle>
      <CheckoutSteps current={2} />
      <Suspense fallback={<Skeleton className="h-64" />}>
        <Pay {...props} />
      </Suspense>
    </Container>
  );
}

async function Pay({ params, searchParams }: PageProps<"/order/pay/[orderNo]">) {
  const { orderNo } = await params;
  if (!ORDER_NO_RE.test(orderNo)) notFound();
  const query = await searchParams;
  const retry = query.retry === "1";
  // [재결제] 주문 목록·상세의 '카드 결제하기' 버튼으로 들어옴
  const fromList = query.check === "1";
  const [{ customer, who }, { pay }] = await Promise.all([orderViewer(), getSettings()]);
  const order = await findOwnOrder(orderNo, who);
  // [재결제] 볼 수 없는 주문: 로그인하지 않았으면 로그인 화면으로 (주문이 있는지 없는지는 알려 주지 않는다), 로그인했으면 없는 주문으로
  if (!order) {
    if (!customer) redirect(`/login?next=${encodeURIComponent(`/order/pay/${orderNo}${fromList ? "?check=1" : ""}`)}`);
    notFound();
  }
  // 결제할 게 없는 주문은 주문 완료 화면으로 (무통장 주문, 이미 입금, 취소, 결제 확인 중)
  // [재결제] 주문 목록·주문 상세의 '카드 결제하기' 버튼과 같은 조건 (canPayByCard)
  if (!canPayByCard(order)) {
    redirect(`/order/complete?orderNo=${encodeURIComponent(orderNo)}`);
  }
  const gate = isGateMethod(order.paymentMethod);
  const [methods, openAttempt] = await Promise.all([availableMethods(pay), gate ? false : hasOpenAttempt(order.id)]);
  // 결제창을 연 적이 있을 수 있는 주문: 들어오자마자 이미 결제됐는지 한 번 묻는다.
  // 선택 어댑터의 주문은 결제창 기록(card_attempts), 그 밖의 카드 주문은 열려 있는 결제 시도(payment_attempts)로 판단한다
  const tried = gate ? order.cardAttempts == null || hasCardAttempt(order.cardAttempts) : openAttempt || hasCardAttempt(order.cardAttempts);
  // 결제창에서 결제하지 못하고 돌아온 까닭 (?pg=코드). 정해 둔 코드의 문구만 보인다
  const returnNote = retry && isPayNote(query.pg) ? PAY_NOTES[query.pg] : undefined;
  return (
    <div className="pb-16">
      <CardPayClient
        orderNo={orderNo}
        method={order.paymentMethod as PaymentMethod}
        amount={payAmountOf(order)}
        retry={retry}
        fromList={fromList}
        tried={tried}
        demo={order.paymentMethod === "card" && cardProviderId(pay) === "mock"}
        returnNote={returnNote}
        done={query.done === "1"}
        methods={methods}
        bankAccounts={pay.bankAccounts}
        deadlineHours={pay.bankDeadlineHours}
        ordererName={order.ordererName}
        detailHref={order.customerId != null ? `/mypage/orders/${orderNo}` : `/order/complete?orderNo=${encodeURIComponent(orderNo)}`}
      />
    </div>
  );
}
