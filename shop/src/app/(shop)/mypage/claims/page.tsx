import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Container, PageTitle, Skeleton } from "@/components/shop/ui";
import { claimReasonText, claimStatusLabel, claimTypeLabel, type CustomerClaim } from "@/lib/claims";
import { won } from "@/lib/format";
import { thumbSrc } from "@/lib/image";
import { listCustomerClaims } from "@/lib/server/claims";
import { getCustomer } from "@/lib/server/customer/auth";

export const metadata: Metadata = { title: "취소·반품·교환 내역" };

export default function MyClaimsPage() {
  return (
    <Container size="medium">
      <Link href="/mypage" className="mt-6 inline-block text-[13px] text-sub hover:text-ink">
        ← 마이페이지
      </Link>
      <PageTitle sub="신청은 주문 상세에서 할 수 있습니다. 처리 결과는 메일로도 알려 드립니다.">취소·반품·교환 내역</PageTitle>
      <Suspense fallback={<Skeleton className="h-64" />}>
        <Content />
      </Suspense>
    </Container>
  );
}

const day = (s: string) => new Date(s).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" });

const tone = (c: CustomerClaim) =>
  c.status === "rejected" ? "bg-[#fff0f0] text-[#d93036]" : c.status === "withdrawn" ? "bg-[#eee] text-sub" : c.status === "completed" ? "bg-[#e9f8ef] text-[#18794e]" : "bg-brand-soft text-brand";

async function Content() {
  const me = await getCustomer();
  if (!me) redirect("/login?next=/mypage/claims");
  const rows = await listCustomerClaims(me.id);
  if (rows.length === 0) {
    return (
      <div className="pb-16">
        <p className="border-y border-line py-12 text-center text-[14px] text-sub">취소·반품·교환을 신청한 내역이 없습니다.</p>
      </div>
    );
  }
  return (
    <ul className="mb-16 divide-y divide-line border-y border-line text-[13px]">
      {rows.map((c) => (
        <li key={c.id} className="py-5">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-full px-2.5 py-0.5 text-[12px] font-bold ${tone(c)}`}>{claimStatusLabel(c.type, c.status)}</span>
            <span className="font-semibold text-ink">{claimTypeLabel[c.type]} 신청</span>
            <span className="text-sub">{day(c.createdAt)}</span>
          </div>
          <ul className="mt-2 space-y-0.5 text-[14px] text-ink">
            {c.items.map((i) => (
              <li key={i.orderItemId} className="break-words">
                {i.productName}
                <span className="text-sub">
                  {i.optionName && ` · ${i.optionName}`} · {i.quantity}개
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-2 break-words text-sub">
            사유: {claimReasonText(c.reasonCode)}
            {c.reason && <span className="mt-0.5 block whitespace-pre-line text-ink">{c.reason}</span>}
          </p>
          {c.images.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-2">
              {c.images.map((src, n) => (
                <a key={src} href={src} target="_blank" rel="noreferrer" aria-label={`첨부 사진 ${n + 1} 크게 보기`} className="block h-16 w-16 overflow-hidden rounded-lg bg-[#f2f2f2]">
                  {/* eslint-disable-next-line @next/next/no-img-element -- 고객이 올린 사진 */}
                  <img src={thumbSrc(src)} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                </a>
              ))}
            </div>
          )}
          {(c.answer || c.refundAmount > 0 || c.returnFee > 0) && (
            <div className="mt-3 rounded-lg bg-[#f7f7f8] p-3.5">
              <p className="text-[12px] font-bold text-ink">
                쇼핑몰 안내 {c.handledAt && <span className="ml-1 font-normal text-[#999]">{day(c.handledAt)}</span>}
              </p>
              {c.answer && <p className="mt-1 whitespace-pre-line break-words leading-6 text-sub">{c.answer}</p>}
              {(c.refundAmount > 0 || c.returnFee > 0) && (
                <p className="mt-1 text-sub">
                  {[c.refundAmount > 0 && `환불 금액 ${won(c.refundAmount)}`, c.returnFee > 0 && `${c.type === "exchange" ? "교환" : "반품"} 배송비 ${won(c.returnFee)}`].filter(Boolean).join(" · ")}
                </p>
              )}
            </div>
          )}
          <p className="mt-3">
            <Link href={`/mypage/orders/${encodeURIComponent(c.orderNo)}`} className="inline-flex min-h-9 items-center font-semibold text-ink underline underline-offset-2">
              주문 {c.orderNo} 보기
            </Link>
          </p>
        </li>
      ))}
    </ul>
  );
}
