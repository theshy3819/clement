import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Suspense } from "react";
import { ReplyActions } from "@/components/admin/ReplyActions";
import { adminBtn, adminInput, fmtDate, PageHeader, Pagination, TableSkeleton } from "@/components/admin/ui";
import { can } from "@/lib/admin-permissions";
import { getSettings } from "@/lib/server/settings";
import { requireAdmin } from "@/lib/server/admin/auth";
import { listAdminInquiries } from "@/lib/server/inquiries";
import { thumbSrc } from "@/lib/image";

export const metadata: Metadata = { title: "1:1 문의" };

export default function InquiriesAdminPage(props: PageProps<"/admin/inquiries">) {
  return (
    <>
      <PageHeader title="1:1 문의" desc="고객이 마이페이지에서 남긴 문의입니다. 답변을 저장하거나 고치면(내용이 바뀐 경우만) 고객에게 답변 메일이 갑니다. 고객만 볼 수 있고 공개되지 않습니다." />
      <Suspense fallback={<TableSkeleton />}>
        <Body {...props} />
      </Suspense>
    </>
  );
}

async function Body({ searchParams }: PageProps<"/admin/inquiries">) {
  const admin = await requireAdmin("reviews");
  const editable = can(admin, "reviews", "write");
  // 작성자 이름 → 그 회원의 주문 내역. 회원 메뉴를 볼 수 있는 관리자에게만 잇는다
  const memberLink = can(admin, "members");
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const q = one(sp.q).trim();
  const answered = ["yes", "no"].includes(one(sp.answered)) ? one(sp.answered) : "";
  const type = one(sp.type).trim().slice(0, 30);
  const page = Math.min(100_000, Math.max(1, Math.floor(Number(one(sp.page))) || 1));
  const [{ rows, total, pages }, { inquiryTypes }] = await Promise.all([listAdminInquiries({ q, answered, type, page }), getSettings()]);
  // 설정에서 뺀 예전 유형으로 찾는 중이면 그 값도 목록에 둔다
  const typeOptions = type && !inquiryTypes.includes(type) ? [...inquiryTypes, type] : inquiryTypes;
  const href = (p: number) => `/admin/inquiries?${new URLSearchParams({ ...(q && { q }), ...(answered && { answered }), ...(type && { type }), page: String(p) })}`;

  return (
    <div className="space-y-4">
      <Form action="/admin/inquiries" className="flex flex-wrap gap-2">
        <input name="q" defaultValue={q} aria-label="검색어" placeholder="제목·내용·주문번호·이름·이메일" className={`${adminInput} max-w-[260px]`} />
        <select name="answered" defaultValue={answered} className={`${adminInput} max-w-[120px]`} aria-label="답변">
          <option value="">답변 전체</option>
          <option value="no">답변 대기</option>
          <option value="yes">답변 완료</option>
        </select>
        <select name="type" defaultValue={type} className={`${adminInput} max-w-[160px]`} aria-label="문의 종류">
          <option value="">종류 전체</option>
          {typeOptions.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        <button className={adminBtn.primary}>검색</button>
      </Form>

      <ul className="space-y-3">
        {rows.map(({ r, name, email }) => (
          <li key={r.id} className="rounded-xl border border-line bg-white p-4">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-sub">
              <span className={`rounded px-1.5 py-0.5 font-bold ${r.answeredAt ? "bg-brand/10 text-brand" : "bg-[#fff0f0] text-[#d93036]"}`}>{r.answeredAt ? "답변완료" : "답변대기"}</span>
              {/* 고객이 마이페이지에서 답변을 읽었는지 */}
              {r.answeredAt && (r.answerSeenAt ? <span>고객 확인함 · {fmtDate(r.answerSeenAt)}</span> : <span className="font-semibold text-[#b25e00]">아직 안 읽음</span>)}
              <span className="font-semibold text-ink">{r.type}</span>
              {memberLink ? (
                <Link href={`/admin/members/${r.customerId}#orders`} title="이 회원의 주문 내역 보기" className="underline decoration-line underline-offset-2 hover:text-ink hover:decoration-ink">
                  {name} ({email})
                </Link>
              ) : (
                <span>
                  {name} ({email})
                </span>
              )}
              <span>{fmtDate(r.createdAt)}</span>
              {r.orderNo && (
                <Link href={`/admin/orders?${new URLSearchParams({ q: r.orderNo })}`} className="font-semibold text-ink hover:text-brand">
                  주문 {r.orderNo}
                </Link>
              )}
            </div>
            <p className="mt-2 text-[14px] font-semibold text-ink">{r.title}</p>
            <p className="mt-1 whitespace-pre-line text-[13px] leading-6 text-ink">{r.content}</p>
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
            {r.answer && (
              <div className="mt-3 rounded-lg bg-[#f7f7f8] p-3 text-[13px]">
                <p className="text-[12px] font-bold text-ink">답변 · {fmtDate(r.answeredAt)}</p>
                <p className="mt-1 whitespace-pre-line leading-6 text-sub">{r.answer}</p>
              </div>
            )}
            {editable && (
              <div className="mt-3">
                <ReplyActions key={r.answer ?? ""} endpoint={`/api/admin/inquiries/${r.id}`} field="answer" initial={r.answer} label="답변" placeholder="답변 내용 (고객에게 메일로도 보내집니다)" />
              </div>
            )}
          </li>
        ))}
      </ul>
      {rows.length === 0 && <p className="rounded-xl border border-line bg-white py-16 text-center text-[13px] text-sub">조건에 맞는 문의가 없습니다.</p>}
      <div className="flex items-center justify-between">
        <p className="text-[12px] text-sub">총 {total.toLocaleString()}건</p>
        <Pagination page={page} pages={pages} href={href} />
      </div>
    </div>
  );
}
