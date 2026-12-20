import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { CouponCodeForm } from "@/components/account/CouponCodeForm";
import { Container, PageTitle, Skeleton } from "@/components/shop/ui";
import { listCustomerCoupons } from "@/lib/server/coupons";
import { getCustomer } from "@/lib/server/customer/auth";

export const metadata: Metadata = { title: "쿠폰" };

export default function CouponsPage() {
  return (
    <Container size="medium">
      <PageTitle>쿠폰</PageTitle>
      <Suspense fallback={<Skeleton className="h-64" />}>
        <Content />
      </Suspense>
    </Container>
  );
}

const dt = (d: Date) => d.toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" });
const stateLabel = { usable: "사용 가능", upcoming: "사용 대기", used: "사용 완료", expired: "기간 만료" } as const;

async function Content() {
  const me = await getCustomer();
  if (!me) redirect("/login?next=/mypage/coupons");
  const coupons = await listCustomerCoupons(me.id);
  const order = { usable: 0, upcoming: 1, used: 2, expired: 3 } as const;
  const sorted = [...coupons].sort((a, b) => order[a.state] - order[b.state]);

  return (
    <div className="space-y-6 pb-16">
      <CouponCodeForm />
      <Link href="/coupons" className="flex items-center justify-between rounded-xl border border-line px-5 py-4 text-[14px] font-semibold text-ink hover:border-ink">
        <span>쿠폰존에서 받을 수 있는 쿠폰 보기</span>
        <span aria-hidden>→</span>
      </Link>
      {sorted.length === 0 ? (
        <p className="py-16 text-center text-[14px] text-sub">보유한 쿠폰이 없습니다.</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {sorted.map((c) => (
            <li key={c.id} className={`rounded-xl border px-5 py-4 ${c.state === "usable" ? "border-brand/40 bg-white" : "border-line bg-[#fafafa] opacity-70"}`}>
              <div className="flex items-start justify-between gap-2">
                <p className="text-[15px] font-bold text-ink">{c.name}</p>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${c.state === "usable" ? "bg-brand-soft text-brand" : "bg-[#eee] text-sub"}`}>
                  {stateLabel[c.state]}
                </span>
              </div>
              <p className="mt-1 text-[13px] text-brand">{c.description}</p>
              <p className="mt-2 text-[12px] text-sub">{c.state === "used" && c.usedAt ? `${dt(c.usedAt)} 사용` : `${c.startsAt ? `${dt(c.startsAt)}부터 ` : ""}${dt(c.expiresAt)}까지`}</p>
            </li>
          ))}
        </ul>
      )}
      <p className="text-[12px] text-sub">
        주문서에서 주문서 쿠폰 한 장과 상품마다 상품 쿠폰 한 장을 쓸 수 있습니다. 결제 전에 취소된 주문의 쿠폰은 돌려드리지만, 결제 뒤 취소·반품한 주문의 쿠폰은 돌려드리지 않습니다.{" "}
        <Link href="/coupons" className="font-semibold text-brand underline">
          쿠폰존에서 쿠폰 받기
        </Link>
      </p>
    </div>
  );
}
