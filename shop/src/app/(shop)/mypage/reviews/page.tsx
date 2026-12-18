import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ReviewDeleteButton } from "@/components/account/ReviewDeleteButton";
import { MovedBadge } from "@/components/review/ReviewCardView";
import { Stars, day } from "@/components/review/Stars";
import { Container, PageTitle, Skeleton } from "@/components/shop/ui";
import { getCustomer } from "@/lib/server/customer/auth";
import { replyLabelOf } from "@/lib/reply-label";
import { isMovedReview } from "@/lib/server/review-verified";
import { listMyReviews } from "@/lib/server/reviews";
import { getSettings } from "@/lib/server/settings";
import { thumbSrc } from "@/lib/image";

export const metadata: Metadata = { title: "내 후기" };

export default function MyReviewsPage() {
  return (
    <Container size="medium">
      <PageTitle sub={<Suspense fallback="배송 완료된 주문의 주문 상세에서 후기를 쓸 수 있습니다."><Guide /></Suspense>}>내 후기</PageTitle>
      <Suspense fallback={<Skeleton className="h-64" />}>
        <Content />
      </Suspense>
    </Container>
  );
}

/** 안내문은 상점 설정(승인제, 후기 적립금)에 맞춘다 */
async function Guide() {
  const { reviews, points } = await getSettings();
  const bonus = points.reviewBonus > 0 || points.reviewPhotoBonus > 0;
  return (
    <>
      배송 완료된 주문의 주문 상세에서 후기를 쓸 수 있습니다.
      {reviews.approval ? " 후기는 확인을 거쳐 공개됩니다." : " 후기는 쓰는 즉시 공개됩니다."}
      {bonus && " 공개되면 상품마다 한 번 적립금을 드립니다."}
    </>
  );
}

async function Content() {
  const me = await getCustomer();
  if (!me) redirect("/login?next=/mypage/reviews");
  const [rows, settings] = await Promise.all([listMyReviews(me.id), getSettings()]);
  const replyLabel = replyLabelOf(settings.branding);

  if (rows.length === 0) return <p className="py-16 text-center text-[14px] text-sub">작성한 후기가 없습니다.</p>;
  return (
    <ul className="divide-y divide-line border-y border-line pb-16">
      {rows.map(({ r, productName }) => (
        <li key={r.id} className="py-5">
          <div className="flex flex-wrap items-center gap-2 text-[12px] text-sub">
            <Stars rating={r.rating} />
            <span>{day(r.createdAt.toISOString())}</span>
            {r.status === "hidden" && <span className="rounded bg-[#f2f2f2] px-1.5 py-0.5 font-semibold">비공개 처리됨</span>}
            {r.status === "pending" && <span className="rounded bg-[#fff4e5] px-1.5 py-0.5 font-semibold text-[#b25e00]">승인 대기</span>}
            {r.best && <span className="rounded bg-brand-soft px-1.5 py-0.5 font-bold text-brand">BEST</span>}
            {/* 관리자가 다른 상품으로 옮긴 후기: 내가 산 상품과 이름이 달라 보이는 까닭을 알린다 */}
            {isMovedReview(r) && <MovedBadge />}
            <span className="ml-auto">
              <ReviewDeleteButton id={r.id} hasPoints={r.status === "visible"} />
            </span>
          </div>
          <Link href={`/product/${r.productId}#reviews`} className="mt-1.5 block text-[14px] font-semibold text-ink hover:underline">
            {productName}
            {r.optionName && <span className="ml-1.5 font-normal text-[#999]">{r.optionName}</span>}
          </Link>
          <p className="mt-1.5 whitespace-pre-line text-[14px] leading-6 text-ink">{r.content}</p>
          {r.images.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-2">
              {r.images.map((src) => (
                // eslint-disable-next-line @next/next/no-img-element -- 회원 업로드 이미지
                <img key={src} src={thumbSrc(src)} alt="후기 사진" loading="lazy" decoding="async" className="h-16 w-16 rounded-lg object-cover" />
              ))}
            </div>
          )}
          {r.adminReply && (
            <div className="mt-3 rounded-lg bg-[#f7f7f8] p-3.5">
              <p className="text-[12px] font-bold text-ink">
                {replyLabel} {r.repliedAt && <span className="ml-1 font-normal text-[#999]">{day(r.repliedAt.toISOString())}</span>}
              </p>
              <p className="mt-1 whitespace-pre-line text-[13px] leading-6 text-sub">{r.adminReply}</p>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
