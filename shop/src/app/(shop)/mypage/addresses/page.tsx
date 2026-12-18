import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AddressBook } from "@/components/shop/AddressBook";
import { Container, PageTitle, Skeleton } from "@/components/shop/ui";
import { listAddresses, MAX_ADDRESSES } from "@/lib/server/customer/addresses";
import { getCustomer } from "@/lib/server/customer/auth";

export const metadata: Metadata = { title: "배송지 관리" };

export default function MyAddressesPage() {
  return (
    <Container size="narrow">
      <PageTitle sub="저장한 배송지는 주문할 때 바로 고를 수 있습니다. 기본 배송지는 주문서에 먼저 채워집니다.">배송지 관리</PageTitle>
      <Suspense fallback={<Skeleton className="h-64" />}>
        <Content />
      </Suspense>
    </Container>
  );
}

async function Content() {
  const me = await getCustomer();
  if (!me) redirect("/login?next=/mypage/addresses");
  return <AddressBook initial={await listAddresses(me.id)} max={MAX_ADDRESSES} />;
}
