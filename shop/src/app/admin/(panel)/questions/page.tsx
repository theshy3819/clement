import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Suspense } from "react";
import { can } from "@/lib/admin-permissions";
import { QuestionBoard } from "@/components/admin/QuestionBoard";
import { adminBtn, adminInput, PageHeader, Pagination, TableSkeleton } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/server/admin/auth";
import { listAdminQuestions } from "@/lib/server/questions";

export const metadata: Metadata = { title: "상품 문의" };

export default function QuestionsAdminPage(props: PageProps<"/admin/questions">) {
  return (
    <>
      <PageHeader title="상품 문의" desc="답변하지 않은 문의가 먼저 보이고 처음부터 펼쳐져 있습니다. 질문을 누르면 문의 내용과 답변이 열립니다. 비밀글은 작성자와 관리자만 볼 수 있습니다." />
      <Suspense fallback={<TableSkeleton />}>
        <Questions {...props} />
      </Suspense>
    </>
  );
}

async function Questions({ searchParams }: PageProps<"/admin/questions">) {
  const admin = await requireAdmin("reviews");
  const editable = can(admin, "reviews", "write");
  // 작성자 이름 → 그 회원의 주문 내역. 회원 메뉴를 볼 수 있는 관리자에게만 잇는다
  const memberLink = can(admin, "members");
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const q = one(sp.q).trim().slice(0, 100);
  const status = ["visible", "hidden"].includes(one(sp.status)) ? one(sp.status) : "";
  const answered = ["yes", "no"].includes(one(sp.answered)) ? one(sp.answered) : "";
  const page = Math.min(100_000, Math.max(1, Math.floor(Number(one(sp.page))) || 1));
  const { rows, total, pages } = await listAdminQuestions({ q: q || undefined, status, answered, page });
  const href = (p: number) => `/admin/questions?${new URLSearchParams({ ...(q && { q }), ...(status && { status }), ...(answered && { answered }), page: String(p) })}`;
  const filtered = !!(q || status || answered);

  return (
    <div className="space-y-4">
      <p className="text-[13px] text-ink">
        {filtered && (
          <Link href="/admin/questions" className={`${adminBtn.small} mr-2`}>
            전체목록
          </Link>
        )}
        {filtered ? "검색된 문의" : "전체 문의"} <b>{total.toLocaleString()}건</b>
      </p>
      <Form action="/admin/questions" className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        <input name="q" defaultValue={q} maxLength={100} placeholder="상품명·제목·내용·작성자" aria-label="검색어" className={`${adminInput} col-span-2 sm:max-w-[240px]`} />
        <select name="answered" defaultValue={answered} className={`${adminInput} sm:max-w-[120px]`} aria-label="답변">
          <option value="">답변 전체</option>
          <option value="no">답변 대기</option>
          <option value="yes">답변 완료</option>
        </select>
        <select name="status" defaultValue={status} className={`${adminInput} sm:max-w-[110px]`} aria-label="노출">
          <option value="">노출 전체</option>
          <option value="visible">노출</option>
          <option value="hidden">숨김</option>
        </select>
        <button className={`${adminBtn.primary} col-span-2`}>검색</button>
      </Form>

      <QuestionBoard
        // 답변 여부가 바뀌면 펼침 상태를 다시 잡는다 (답변한 문의는 접힌다)
        key={rows.map(({ r }) => `${r.id}:${r.answeredAt ? 1 : 0}`).join()}
        editable={editable}
        memberLink={memberLink}
        rows={rows.map(({ r, productName, productImage }) => ({
          id: r.id,
          productId: r.productId,
          productName,
          productImage,
          authorName: r.authorName,
          customerId: r.customerId,
          title: r.title,
          content: r.content,
          secret: r.secret,
          status: r.status,
          answer: r.answer,
          answeredAt: r.answeredAt?.toISOString() ?? null,
          answerSeenAt: r.answerSeenAt?.toISOString() ?? null,
          createdAt: r.createdAt.toISOString(),
        }))}
      />
      <Pagination page={page} pages={pages} href={href} />
    </div>
  );
}
