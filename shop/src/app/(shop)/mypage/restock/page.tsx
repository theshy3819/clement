import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { RestockList } from "@/components/account/RestockList";
import { Container, PageTitle, Skeleton } from "@/components/shop/ui";
import { getCustomer } from "@/lib/server/customer/auth";
import { listRestockAlerts } from "@/lib/server/restock";

export const metadata: Metadata = { title: "재입고 알림", robots: { index: false } };

export default function RestockPage() {
  return (
    <Container size="medium">
      <PageTitle sub="품절된 상품이 다시 들어오면 이메일로 한 번 알려 드립니다. 알린 신청은 목록에서 빠집니다.">재입고 알림</PageTitle>
      <div className="pb-16">
        <Suspense fallback={<Skeleton className="h-48" />}>
          <Body />
        </Suspense>
      </div>
    </Container>
  );
}

const dt = (d: Date) => d.toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" });

async function Body() {
  const me = await getCustomer();
  if (!me) redirect("/login?next=/mypage/restock");
  const alerts = await listRestockAlerts(me.id);
  return (
    <RestockList
      items={alerts.map((a) => ({ id: a.id, productId: a.productId, productName: a.productName, optionName: a.optionName, imageUrl: a.imageUrl, contact: a.contact, date: dt(a.createdAt), gone: a.gone }))}
    />
  );
}
