import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { MarkAnswersSeen } from "@/components/account/AnswerSeen";
import { InquiryWriter } from "@/components/account/InquiryWriter";
import { DeleteQuestionButton } from "@/components/review/DeleteQuestionButton";
import { day } from "@/components/review/Stars";
import { Container, PageTitle, Skeleton } from "@/components/shop/ui";
import { getSettings } from "@/lib/server/settings";
import { getCustomer } from "@/lib/server/customer/auth";
import { listMyInquiries, myRecentOrders } from "@/lib/server/inquiries";
import { thumbSrc } from "@/lib/image";

export const metadata: Metadata = { title: "1:1 문의" };

export default function MyInquiriesPage() {
  return (
    <Container size="medium">
      <PageTitle sub="답변이 달리면 메일로 알려 드립니다. 답변 전 문의만 삭제할 수 있습니다.">1:1 문의</PageTitle>
      <Suspense fallback={<Skeleton className="h-64" />}>
        <Content />
      </Suspense>
    </Container>
  );
}

async function Content() {
  const me = await getCustomer();
  if (!me) redirect("/login?next=/mypage/inquiries");
  const [rows, orders, { inquiryTypes }] = await Promise.all([listMyInquiries(me.id), myRecentOrders(me.id), getSettings()]);
  // 이 화면에 답변이 그대로 보이므로, 아직 안 읽은 답변은 화면이 뜨면 읽음으로 남긴다 ('새 답변' 표시는 이번 방문 동안 보인다)
  const unseen = rows.filter((r) => r.answeredAt && !r.answerSeenAt).map((r) => r.id);
  return (
    <div className="space-y-6 pb-16">
      <MarkAnswersSeen kind="inquiries" ids={unseen} />
      <InquiryWriter types={inquiryTypes} orders={orders.map((o) => ({ orderNo: o.orderNo, label: `${o.orderNo} (${day(o.createdAt.toISOString())})` }))} />
      {rows.length === 0 ? (
        <p className="py-12 text-center text-[14px] text-sub">남긴 문의가 없습니다.</p>
      ) : (
        <ul className="divide-y divide-line border-y border-line">
          {rows.map((r) => (
            <li key={r.id} className="py-5">
              <div className="flex flex-wrap items-center gap-2 text-[12px] text-sub">
                <span className={`rounded px-1.5 py-0.5 font-bold ${r.answeredAt ? "bg-brand/10 text-brand" : "bg-[#f2f2f2]"}`}>{r.answeredAt ? "답변완료" : "답변대기"}</span>
                {r.answeredAt && !r.answerSeenAt && <span className="rounded bg-brand px-1.5 py-0.5 font-bold text-on-brand">새 답변</span>}
                <span className="font-semibold text-ink">{r.type}</span>
                <span>{day(r.createdAt.toISOString())}</span>
                {r.orderNo && <span>주문 {r.orderNo}</span>}
              </div>
              <p className="mt-1.5 text-[14px] font-semibold text-ink">{r.title}</p>
              <p className="mt-1 whitespace-pre-line text-[14px] leading-6 text-ink">{r.content}</p>
              {r.images.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {r.images.map((src, n) => (
                    <a key={src} href={src} target="_blank" rel="noreferrer" aria-label={`첨부 사진 ${n + 1} 크게 보기`} className="block h-16 w-16 overflow-hidden rounded-lg bg-[#f2f2f2]">
                      {/* eslint-disable-next-line @next/next/no-img-element -- 고객이 올린 사진 */}
                      <img src={thumbSrc(src)} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                    </a>
                  ))}
                </div>
              )}
              {r.answer ? (
                <div className="mt-3 rounded-lg bg-[#f7f7f8] p-3.5">
                  <p className="text-[12px] font-bold text-ink">
                    답변 {r.answeredAt && <span className="ml-1 font-normal text-[#999]">{day(r.answeredAt.toISOString())}</span>}
                  </p>
                  <p className="mt-1 whitespace-pre-line text-[13px] leading-6 text-sub">{r.answer}</p>
                </div>
              ) : (
                <div className="mt-2">
                  <DeleteQuestionButton id={r.id} kind="inquiries" />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
