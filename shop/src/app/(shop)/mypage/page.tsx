import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { LogoutButton } from "@/components/account/ProfileForms";
import { Container, EmptyState, PageTitle, Skeleton, btn } from "@/components/shop/ui";
import { won } from "@/lib/format";
import { getCustomer } from "@/lib/server/customer/auth";
import { orderPageOf, pageCustomerOrders, UNPAID_CANCEL_PREVIEW } from "@/lib/server/customer/orders";
import { usableCouponCount } from "@/lib/server/coupons";
import { gradeBenefitText } from "@/lib/grade-calc";
import { gradeSummary, pendingPurchasePoints } from "@/lib/server/grades";
import { unseenInquiryAnswerCount } from "@/lib/server/inquiries";
import { unseenQuestionAnswerCount } from "@/lib/server/questions";
import { pointBalance } from "@/lib/server/points";
import { cardPayHref, statusLabelFor } from "@/lib/shop-types";

export const metadata: Metadata = { title: "마이페이지" };

export default function MyPage(props: PageProps<"/mypage">) {
  return (
    <Container size="medium">
      <PageTitle>마이페이지</PageTitle>
      <Suspense fallback={<Skeleton className="h-64" />}>
        <MyPageContent {...props} />
      </Suspense>
    </Container>
  );
}

const dt = (d: Date) => d.toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" });

/** 주문 내역 주소 (쪽·보기). 눌렀을 때 주문 내역 자리로 내려가게 #orders 를 붙인다 */
const ordersHref = (page: number, unpaid: boolean) => {
  const q = new URLSearchParams();
  if (unpaid) q.set("view", "unpaid");
  if (page > 1) q.set("page", String(page));
  const s = q.toString();
  return `/mypage${s ? `?${s}` : ""}#orders`;
};

const pageLink = "grid h-11 min-w-11 place-items-center rounded-md px-2 sm:h-9 sm:min-w-9";

async function MyPageContent({ searchParams }: PageProps<"/mypage">) {
  const me = await getCustomer();
  if (!me) redirect("/login?next=/mypage");
  const sp = await searchParams;
  const unpaid = sp.view === "unpaid";
  const [list, points, coupons, grade, earning, newInquiryAnswers, newQuestionAnswers] = await Promise.all([
    pageCustomerOrders(me.id, { page: orderPageOf(sp.page), view: unpaid ? "unpaidCancel" : "main" }),
    pointBalance(me.id),
    usableCouponCount(me.id),
    gradeSummary(me.id),
    pendingPurchasePoints(me.id),
    unseenInquiryAnswerCount(me.id),
    unseenQuestionAnswerCount(me.id),
  ]);
  // 적립 예정 = 아직 쓸 수 없는 적립 + 배송완료 때 받을 구매 적립
  const pendingPoints = points.pending + earning;
  const { orders, page, pages, counts } = list;
  const active = counts.active;
  // 결제 전에 취소돼 상품이 장바구니로 돌아간 주문은 숨기지 않고 아래에 접어 둔다 (거래 기록은 고객이 볼 수 있어야 한다)
  const unpaidCancelled = list.unpaidPreview;
  const from = Math.max(1, Math.min(page - 2, pages - 4));
  const nums = Array.from({ length: Math.min(5, pages) }, (_, i) => from + i);

  return (
    <div className="space-y-8 pb-16">
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-brand-soft px-6 py-6">
        <div>
          <p className="text-[18px] font-bold text-ink">{me.name}님, 안녕하세요</p>
          <p className="mt-1 text-[13px] text-sub">{[me.nickname, me.email].filter(Boolean).join(" · ") || "카카오 계정으로 가입"}</p>
        </div>
        <div className="flex items-center gap-4 text-[13px]">
          <Link href="/mypage/profile" className="font-semibold text-ink underline underline-offset-2">
            내 정보 수정
          </Link>
          <LogoutButton className="text-sub hover:text-ink" />
        </div>
      </section>

      {/* 회원 등급: 등급을 쓰는 상점에서만 보인다 */}
      {grade && (grade.grade || grade.next) && (
        <section aria-label="회원 등급" className="rounded-xl border border-line px-5 py-4">
          <p className="text-[13px] text-sub">회원 등급</p>
          <p className="mt-1 text-[18px] font-bold text-ink">{grade.grade?.name ?? "등급 없음"}</p>
          {grade.grade && gradeBenefitText(grade.grade) && <p className="mt-0.5 text-[13px] text-brand">{gradeBenefitText(grade.grade)}</p>}
          {grade.next && (
            <p className="mt-1.5 text-[12px] leading-5 text-sub">
              다음 등급 <b className="text-ink">{grade.next.grade.name}</b>까지{" "}
              {[grade.next.spendLeft > 0 ? `${won(grade.next.spendLeft)} 더 구매` : "", grade.next.ordersLeft > 0 ? `주문 ${grade.next.ordersLeft.toLocaleString()}건 더 완료` : ""].filter(Boolean).join(", ")}
              하면 올라가요.
              {gradeBenefitText(grade.next.grade) && ` (${gradeBenefitText(grade.next.grade)})`}
            </p>
          )}
          <p className="mt-1 text-[12px] text-sub">
            누적 구매 {won(grade.stats.spent)} · 배송완료 주문 {grade.stats.orders.toLocaleString()}건
          </p>
        </section>
      )}

      <section className="grid grid-cols-2 gap-3">
        <Link href="/mypage/points" className="rounded-xl border border-line px-5 py-4 hover:border-ink">
          <p className="text-[13px] text-sub">적립금</p>
          <p className="mt-1 text-[18px] font-bold text-ink">{won(points.available)}</p>
          {pendingPoints > 0 && <p className="mt-0.5 text-[12px] text-brand">적립 예정 {won(pendingPoints)}</p>}
        </Link>
        <Link href="/mypage/coupons" className="rounded-xl border border-line px-5 py-4 hover:border-ink">
          <p className="text-[13px] text-sub">쿠폰</p>
          <p className="mt-1 text-[18px] font-bold text-ink">{coupons}장</p>
          <p className="mt-0.5 text-[12px] text-sub">쿠폰 받기 · 코드 등록</p>
        </Link>
      </section>

      <nav aria-label="내 활동" className="grid grid-cols-2 gap-2 text-[13px] sm:flex sm:flex-wrap">
        <Link href="/mypage/addresses" className="flex-1 rounded-xl border border-line px-5 py-3 text-center font-semibold text-ink hover:border-ink">
          배송지 관리
        </Link>
        <Link href="/mypage/wishlist" className="flex-1 rounded-xl border border-line px-5 py-3 text-center font-semibold text-ink hover:border-ink">
          보관함
        </Link>
        <Link href="/mypage/restock" className="flex-1 rounded-xl border border-line px-5 py-3 text-center font-semibold text-ink hover:border-ink">
          재입고 알림
        </Link>
        <Link href="/mypage/reviews" className="flex-1 rounded-xl border border-line px-5 py-3 text-center font-semibold text-ink hover:border-ink">
          내 후기
        </Link>
        <Link href="/mypage/questions" className="flex-1 rounded-xl border border-line px-5 py-3 text-center font-semibold text-ink hover:border-ink">
          내 상품문의
          <NewAnswerBadge count={newQuestionAnswers} />
        </Link>
        <Link href="/mypage/inquiries" className="flex-1 rounded-xl border border-line px-5 py-3 text-center font-semibold text-ink hover:border-ink">
          1:1 문의
          <NewAnswerBadge count={newInquiryAnswers} />
        </Link>
        <Link href="/mypage/claims" className="flex-1 rounded-xl border border-line px-5 py-3 text-center font-semibold text-ink hover:border-ink">
          취소·반품·교환
        </Link>
      </nav>

      <section id="orders" className="scroll-mt-24">
        <div className="mb-3 flex items-baseline justify-between">
          <h2 className="text-[17px] font-bold text-ink">{unpaid ? `결제 전 취소 ${counts.unpaidCancel}건` : "주문 내역"}</h2>
          {unpaid ? (
            <Link href={ordersHref(1, false)} className="text-[13px] text-sub underline underline-offset-2 hover:text-ink">
              전체 주문 내역
            </Link>
          ) : (
            active > 0 && <span className="text-[13px] text-brand">배송 진행 중 {active}건</span>
          )}
        </div>
        {unpaid && <p className="mb-3 text-[12px] leading-5 text-sub">결제(입금) 전에 취소했거나 결제 기한이 지나 취소된 주문입니다. 상품은 장바구니에 다시 담겼어요.</p>}
        {counts.all === 0 ? (
          <EmptyState title="아직 주문한 상품이 없어요." action={{ href: "/", label: "쇼핑하러 가기" }} />
        ) : orders.length === 0 ? (
          <p className="border-y border-line py-10 text-center text-[13px] text-sub">{unpaid ? "결제 전에 취소된 주문이 없어요." : "진행 중이거나 완료된 주문이 없어요."}</p>
        ) : (
          <OrderList orders={orders} />
        )}
        {pages > 1 && (
          <nav aria-label="주문 내역 쪽 이동" className="mt-6 flex flex-wrap items-center justify-center gap-1 text-[13px]">
            {page > 1 && (
              <Link href={ordersHref(page - 1, unpaid)} rel="prev" className={`${pageLink} text-sub hover:text-ink`}>
                이전
              </Link>
            )}
            {nums.map((p) => (
              <Link key={p} href={ordersHref(p, unpaid)} aria-label={`${p}쪽`} aria-current={p === page ? "page" : undefined} className={`${pageLink} ${p === page ? "bg-ink font-bold text-white" : "text-sub hover:text-ink"}`}>
                {p}
              </Link>
            ))}
            {page < pages && (
              <Link href={ordersHref(page + 1, unpaid)} rel="next" className={`${pageLink} text-sub hover:text-ink`}>
                다음
              </Link>
            )}
          </nav>
        )}
        {!unpaid && page > 1 && counts.unpaidCancel > 0 && (
          <p className="mt-4 text-[13px]">
            <Link href={ordersHref(1, true)} className="font-semibold text-ink underline underline-offset-2">
              결제 전 취소 {counts.unpaidCancel}건 보기
            </Link>
          </p>
        )}
        {unpaidCancelled.length > 0 && (
          <details className="group mt-4 rounded-xl border border-line">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 text-[13px] font-semibold text-ink [&::-webkit-details-marker]:hidden">
              결제 전 취소 {counts.unpaidCancel}건
              <svg viewBox="0 0 24 24" aria-hidden className="h-4 w-4 shrink-0 text-sub transition-transform group-open:rotate-180 motion-reduce:transition-none" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="m6 9 6 6 6-6" />
              </svg>
            </summary>
            <div className="border-t border-line px-4">
              <p className="pt-3 text-[12px] leading-5 text-sub">결제(입금) 전에 취소했거나 결제 기한이 지나 취소된 주문입니다. 상품은 장바구니에 다시 담겼어요.</p>
              <OrderList orders={unpaidCancelled} flat />
              {counts.unpaidCancel > UNPAID_CANCEL_PREVIEW && (
                <p className="border-t border-line py-3 text-center text-[13px]">
                  <Link href={ordersHref(1, true)} className="font-semibold text-ink underline underline-offset-2">
                    결제 전 취소 {counts.unpaidCancel}건 모두 보기
                  </Link>
                </p>
              )}
            </div>
          </details>
        )}
        <p className="mt-4 text-[12px] text-sub">
          로그인하지 않고 주문한 내역은{" "}
          <Link href="/orders/lookup" className="underline underline-offset-2">
            비회원 주문조회
          </Link>
          에서 확인하세요.
        </p>
      </section>
    </div>
  );
}

/** 아직 읽지 않은 답변 수 (문의 목록을 열면 사라진다) */
function NewAnswerBadge({ count }: { count: number }) {
  if (count <= 0) return null;
  return <span className="ml-1.5 inline-block rounded-full bg-brand px-1.5 py-0.5 align-middle text-[11px] font-bold leading-none text-on-brand">새 답변 {count > 99 ? "99+" : count}</span>;
}

type OrderRow = Awaited<ReturnType<typeof pageCustomerOrders>>["orders"][number];

/** 주문 목록. flat: 접힌 상자 안에서 쓸 때 위아래 테두리를 뺀다 */
function OrderList({ orders, flat = false }: { orders: OrderRow[]; flat?: boolean }) {
  return (
    <ul className={`divide-y divide-line ${flat ? "" : "border-y border-line"}`}>
      {orders.map((o) => (
        <li key={o.orderNo}>
          <Link href={`/mypage/orders/${o.orderNo}`} className="flex items-center gap-4 py-4 hover:bg-[#fafafa]">
            <div className="min-w-0 flex-1">
              <p className="truncate text-[12px] text-sub">
                {dt(o.createdAt)} · <span className="font-mono">{o.orderNo}</span>
              </p>
              <p className="mt-0.5 truncate text-[14px] font-semibold text-ink">{o.itemSummary}</p>
            </div>
            <div className="shrink-0 text-right">
              <p className="text-[14px] font-bold text-ink">{won(o.total)}</p>
              <p className={`text-[12px] ${["cancelled", "expired"].includes(o.status) ? "text-sub" : "text-brand"}`}>{statusLabelFor(o.status, o.paymentMethod)}</p>
            </div>
          </Link>
          {/* [재결제] 미결제 카드 주문에만 '카드 결제하기' 버튼. 결제창을 바로 열지 않고 결제 화면으로 보낸다 */}
          {o.payable && (
            <div className="-mt-1 flex justify-end pb-4">
              <Link href={cardPayHref(o.orderNo)} prefetch={false} className={`${btn.brand} h-9 px-4 text-[13px]`}>
                카드 결제하기
              </Link>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
