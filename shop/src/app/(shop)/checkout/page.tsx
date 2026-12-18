import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { CheckoutClient } from "@/components/shop/CheckoutClient";
import { CheckoutSteps } from "@/components/shop/CheckoutSteps";
import { Container, PageTitle, Skeleton } from "@/components/shop/ui";
import { CHECKOUT_LOGIN_HREF, checkoutGate } from "@/lib/checkout";
import { availableMethods, cardProviderId } from "@/lib/server/payments/config";
import { getCustomer } from "@/lib/server/customer/auth";
import { getSettings } from "@/lib/server/settings";

export const metadata: Metadata = { title: "주문서" };

export default function CheckoutPage(props: PageProps<"/checkout">) {
  return (
    <Container size="medium">
      <PageTitle>주문서 작성</PageTitle>
      <CheckoutSteps current={1} />
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Checkout {...props} />
      </Suspense>
    </Container>
  );
}

async function Checkout({ searchParams }: PageProps<"/checkout">) {
  const [query, customer, { pay, checkout }] = await Promise.all([searchParams, getCustomer(), getSettings()]);
  // 비회원 주문 판정은 여기 한 곳에서 한다 (바로구매·장바구니 어느 쪽으로 와도 같다).
  // 로그인 화면의 '비회원으로 주문하기' 를 누르면 ?guest=1 로 돌아온다. 회원만 받는 상점은 guest=1 을 직접 쳐도 로그인으로 보낸다
  if (checkoutGate(checkout.guestOrder, { loggedIn: !!customer, guestParam: query.guest === "1" }) === "login") redirect(CHECKOUT_LOGIN_HREF);
  // 결제수단: 설정에서 켠 것 중 지금 받을 수 있는 것 (카드결제는 결제 공급자의 키가 있거나 데모 결제가 켜져 있을 때)
  const methods = await availableMethods(pay);
  return (
    <CheckoutClient
      methods={methods}
      bankAccounts={pay.bankAccounts}
      deadlineHours={pay.bankDeadlineHours}
      cardMock={methods.includes("card") && cardProviderId(pay) === "mock"}
      guest={!customer}
      customsCode={checkout.customsCode}
    />
  );
}
