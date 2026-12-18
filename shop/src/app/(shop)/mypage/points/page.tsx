import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Container, PageTitle, Skeleton } from "@/components/shop/ui";
import { won } from "@/lib/format";
import { getCustomer } from "@/lib/server/customer/auth";
import { pendingPurchasePoints } from "@/lib/server/grades";
import { EXPIRING_SOON_DAYS, pointsExpiringSoon } from "@/lib/server/point-expiry";
import { listPointLedger, pointBalance, pointKindLabel } from "@/lib/server/points";
import { getSettings } from "@/lib/server/settings";

export const metadata: Metadata = { title: "적립금" };

export default function PointsPage() {
  return (
    <Container size="medium">
      <PageTitle>적립금</PageTitle>
      <Suspense fallback={<Skeleton className="h-64" />}>
        <Content />
      </Suspense>
    </Container>
  );
}

const dt = (d: Date) => d.toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" });

async function Content() {
  const me = await getCustomer();
  if (!me) redirect("/login?next=/mypage/points");
  const [balance, rows, { points }, earning, expiring] = await Promise.all([pointBalance(me.id), listPointLedger(me.id, 100), getSettings(), pendingPurchasePoints(me.id), pointsExpiringSoon(me.id)]);

  return (
    <div className="space-y-6 pb-16">
      <section className="grid grid-cols-2 gap-3 rounded-2xl bg-brand-soft px-6 py-5">
        <div>
          <p className="text-[13px] text-sub">사용 가능</p>
          <p className="mt-1 text-[22px] font-extrabold text-ink">{won(balance.available)}</p>
        </div>
        <div>
          <p className="text-[13px] text-sub">적립 예정</p>
          {/* 아직 쓸 수 없는 적립 + 배송완료 때 받을 구매 적립 */}
          <p className="mt-1 text-[22px] font-extrabold text-brand">{won(balance.pending + earning)}</p>
        </div>
      </section>
      {expiring.amount > 0 && (
        <p className="rounded-xl border border-line px-5 py-3.5 text-[14px] text-ink">
          {EXPIRING_SOON_DAYS}일 안에 소멸 예정 <strong className="font-extrabold text-brand">{won(expiring.amount)}</strong>
          {expiring.firstAt && <span className="ml-1.5 text-[12px] text-sub">(가장 빠른 소멸 {dt(expiring.firstAt)})</span>}
        </p>
      )}
      <ul className="space-y-1 text-[12px] leading-5 text-sub">
        {points.minUse > 0 && <li>· {won(points.minUse)} 이상 모이면 주문할 때 쓸 수 있습니다.</li>}
        {points.minOrder > 0 && <li>· 쿠폰 적용 후 상품 금액 {won(points.minOrder)} 이상 주문에 쓸 수 있습니다.</li>}
        {points.maxUse > 0 && <li>· 한 주문에 최대 {won(points.maxUse)}까지 {won(points.unit)} 단위로 쓸 수 있습니다.</li>}
        {(points.reviewBonus > 0 || points.reviewPhotoBonus > 0) && (
          <li>
            · 후기가 공개되면 글 후기 {won(points.reviewBonus)}, 사진 후기 {won(points.reviewPhotoBonus)}을 드립니다 (상품마다 한 번). 후기를 지우면 회수됩니다.
          </li>
        )}
        {earning > 0 && <li>· 구매 적립 {won(earning)}은 진행 중인 주문이 배송완료되면 적립됩니다. 취소·반품하면 그만큼 줄어듭니다.</li>}
        <li>· 주문이 취소되면 쓴 적립금은 돌려드립니다.</li>
        {points.expireDays > 0 && <li>· 적립금은 받은 날부터 {points.expireDays.toLocaleString()}일 동안 쓸 수 있습니다. 먼저 소멸하는 적립금부터 사용됩니다.</li>}
      </ul>

      {rows.length === 0 ? (
        <p className="py-16 text-center text-[14px] text-sub">적립금 내역이 없습니다.</p>
      ) : (
        <ul className="divide-y divide-line border-y border-line">
          {rows.map((r) => (
            <li key={r.id} className="flex items-center gap-4 py-3.5">
              <div className="min-w-0 flex-1">
                <p className="text-[14px] font-semibold text-ink">
                  {pointKindLabel[r.kind]}
                  {r.memo && <span className="ml-1.5 font-normal text-sub">{r.memo}</span>}
                </p>
                <p className="mt-0.5 text-[12px] text-sub">
                  {dt(r.createdAt)}
                  {r.orderNo && (
                    <>
                      {" · "}
                      <Link href={`/mypage/orders/${r.orderNo}`} className="font-mono underline underline-offset-2">
                        {r.orderNo}
                      </Link>
                    </>
                  )}
                  {r.pending && <span className="text-brand"> · {dt(r.availableAt)}부터 사용</span>}
                  {r.delta > 0 && r.expiresAt && <span> · {dt(r.expiresAt)}까지 사용</span>}
                </p>
              </div>
              <p className={`shrink-0 text-[15px] font-bold ${r.delta > 0 ? "text-brand" : "text-ink"}`}>
                {r.delta > 0 ? "+" : ""}
                {won(r.delta)}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
