import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { MarkAnswersSeen } from "@/components/account/AnswerSeen";
import { DeleteQuestionButton } from "@/components/review/DeleteQuestionButton";
import { day } from "@/components/review/Stars";
import { Container, PageTitle, Skeleton } from "@/components/shop/ui";
import { getCustomer } from "@/lib/server/customer/auth";
import { listMyQuestions } from "@/lib/server/questions";

export const metadata: Metadata = { title: "내 상품문의" };

export default function MyQuestionsPage() {
  return (
    <Container size="medium">
      <PageTitle sub="답변 전 문의만 삭제할 수 있습니다.">내 상품문의</PageTitle>
      <Suspense fallback={<Skeleton className="h-64" />}>
        <Content />
      </Suspense>
    </Container>
  );
}

async function Content() {
  const me = await getCustomer();
  if (!me) redirect("/login?next=/mypage/questions");
  const rows = await listMyQuestions(me.id);

  if (rows.length === 0) return <p className="py-16 text-center text-[14px] text-sub">작성한 문의가 없습니다. 상품 상세의 상품문의에서 남길 수 있습니다.</p>;
  // 이 화면에 답변이 그대로 보이므로, 아직 안 읽은 답변은 화면이 뜨면 읽음으로 남긴다 ('새 답변' 표시는 이번 방문 동안 보인다)
  const unseen = rows.filter(({ r }) => r.answeredAt && !r.answerSeenAt).map(({ r }) => r.id);
  return (
    <ul className="divide-y divide-line border-y border-line pb-16">
      <MarkAnswersSeen kind="questions" ids={unseen} />
      {rows.map(({ r, productName }) => (
        <li key={r.id} className="py-5">
          <div className="flex flex-wrap items-center gap-2 text-[12px] text-sub">
            <span className={`rounded px-1.5 py-0.5 font-bold ${r.answeredAt ? "bg-brand/10 text-brand" : "bg-[#f2f2f2]"}`}>
              {r.answeredAt ? "답변완료" : "답변대기"}
            </span>
            {r.answeredAt && !r.answerSeenAt && <span className="rounded bg-brand px-1.5 py-0.5 font-bold text-on-brand">새 답변</span>}
            <span>{day(r.createdAt.toISOString())}</span>
            {r.secret && <span>비밀글</span>}
            {r.status === "hidden" && <span className="rounded bg-[#f2f2f2] px-1.5 py-0.5 font-semibold">비공개 처리됨</span>}
          </div>
          <Link href={`/product/${r.productId}#qna`} className="mt-1.5 block text-[12px] text-sub hover:underline">
            {productName}
          </Link>
          <p className="mt-1 text-[14px] font-semibold text-ink">{r.title}</p>
          <p className="mt-1 whitespace-pre-line text-[14px] leading-6 text-ink">{r.content}</p>
          {r.answer ? (
            <div className="mt-3 rounded-lg bg-[#f7f7f8] p-3.5">
              <p className="text-[12px] font-bold text-ink">
                답변 {r.answeredAt && <span className="ml-1 font-normal text-[#999]">{day(r.answeredAt.toISOString())}</span>}
              </p>
              <p className="mt-1 whitespace-pre-line text-[13px] leading-6 text-sub">{r.answer}</p>
            </div>
          ) : (
            <div className="mt-2">
              <DeleteQuestionButton id={r.id} />
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
