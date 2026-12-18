import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Suspense } from "react";
import { PointGrantForm } from "@/components/admin/PointGrantForm";
import { adminBtn, adminInput, fmtDate, fmtPhone, PageHeader, Pagination, TableSkeleton } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/server/admin/auth";
import { listAdminPoints, pointKindLabel } from "@/lib/server/points";
import { schema } from "@/lib/db";

export const metadata: Metadata = { title: "적립금 관리" };

export default function PointsPage(props: PageProps<"/admin/points">) {
  return (
    <>
      <PageHeader title="적립금 관리" desc="모든 회원의 적립금 지급·사용·회수 내역입니다. 이메일을 누르면 그 회원의 내역만 봅니다. 지급·차감은 대표 관리자만 할 수 있습니다." />
      <Suspense fallback={<TableSkeleton />}>
        <Body {...props} />
      </Suspense>
    </>
  );
}

async function Body({ searchParams }: PageProps<"/admin/points">) {
  const admin = await requireAdmin("members");
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const q = one(sp.q).trim().slice(0, 100);
  const memo = one(sp.memo).trim().slice(0, 100);
  const kind = (schema.pointKind.enumValues as readonly string[]).includes(one(sp.kind)) ? one(sp.kind) : "";
  const page = Math.min(100_000, Math.max(1, Math.floor(Number(one(sp.page))) || 1));
  const { rows, total, sum, members, pages } = await listAdminPoints({ q, memo, kind, page });
  const href = (p: number) => `/admin/points?${new URLSearchParams({ ...(q && { q }), ...(memo && { memo }), ...(kind && { kind }), page: String(p) })}`;

  return (
    <div className="space-y-4">
      {admin.role === "owner" && <PointGrantForm />}
      <Form action="/admin/points" className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        <input name="q" defaultValue={q} maxLength={100} placeholder="이름·휴대폰·이메일" aria-label="회원 검색" className={`${adminInput} sm:max-w-[220px]`} />
        <input name="memo" defaultValue={memo} maxLength={100} placeholder="내용" aria-label="내용 검색" className={`${adminInput} sm:max-w-[180px]`} />
        <select name="kind" defaultValue={kind} aria-label="종류" className={`${adminInput} sm:max-w-[170px]`}>
          <option value="">종류 전체</option>
          {schema.pointKind.enumValues.map((k) => (
            <option key={k} value={k}>
              {pointKindLabel[k]}
            </option>
          ))}
        </select>
        <button className={adminBtn.primary}>검색</button>
      </Form>
      <p className="text-[13px] text-sub">
        {(q || memo || kind) && (
          <Link href="/admin/points" className={`${adminBtn.small} mr-2`}>
            전체목록
          </Link>
        )}
        {total.toLocaleString()}건 · 회원 {members.toLocaleString()}명 · 합계 <b className={sum < 0 ? "text-[#d93036]" : "text-ink"}>{sum.toLocaleString()}원</b>
        {q && members === 1 && " (이 회원의 잔액)"}
      </p>
      <div className="overflow-x-auto rounded-xl border border-line bg-white">
        <table className="w-full min-w-[900px] text-[13px]">
          <thead className="border-b border-line bg-[#fafafa] text-left text-[12px] text-sub">
            <tr>
              <th className="px-4 py-3 font-semibold">회원</th>
              <th className="px-4 py-3 font-semibold">휴대폰</th>
              <th className="px-4 py-3 font-semibold">종류</th>
              <th className="px-4 py-3 font-semibold">내용</th>
              <th className="px-4 py-3 text-right font-semibold">적립금</th>
              <th className="px-4 py-3 font-semibold">일시</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="px-4 py-2.5">
                  <Link href={`/admin/members/${r.customerId}`} className="font-semibold text-ink hover:underline">
                    {r.name}
                  </Link>
                  {r.email && (
                    <Link href={`/admin/points?q=${encodeURIComponent(r.email)}`} title="이 회원의 적립금 내역만 보기" className="block text-[12px] text-sub hover:text-ink hover:underline">
                      {r.email}
                    </Link>
                  )}
                </td>
                <td className="px-4 py-2.5 text-sub">{fmtPhone(r.phone)}</td>
                <td className="px-4 py-2.5 text-ink">{pointKindLabel[r.kind]}</td>
                <td className="px-4 py-2.5 text-sub">
                  {r.memo}
                  {r.orderNo && <span className="block text-[12px]">주문 {r.orderNo}</span>}
                  {r.adminName && <span className="block text-[12px]">처리 {r.adminName}</span>}
                  {r.delta > 0 && r.expiresAt && <span className="block text-[12px]">유효기간 {fmtDate(r.expiresAt, false)}까지</span>}
                </td>
                <td className={`px-4 py-2.5 text-right font-semibold ${r.delta < 0 ? "text-[#d93036]" : "text-ink"}`}>
                  {r.delta > 0 ? "+" : ""}
                  {r.delta.toLocaleString()}
                </td>
                <td className="px-4 py-2.5 text-sub">{fmtDate(r.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <p className="py-14 text-center text-[13px] text-sub">내역이 없습니다.</p>}
      </div>
      <Pagination page={page} pages={pages} href={href} />
    </div>
  );
}
