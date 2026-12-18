import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Suspense } from "react";
import { adminBtn, adminInput, fmtDate, fmtPhone, PageHeader, Pagination, TableSkeleton } from "@/components/admin/ui";
import { won } from "@/lib/format";
import { requireAdmin } from "@/lib/server/admin/auth";
import { listMembers, memberSummary } from "@/lib/server/admin/members";

export const metadata: Metadata = { title: "회원 관리" };

export default function MembersPage(props: PageProps<"/admin/members">) {
  return (
    <>
      <PageHeader title="회원 관리" desc="구매 금액은 결제 금액에서 환불을 뺀 값입니다. 적립금은 지금 쓸 수 있는 금액입니다." />
      <Suspense fallback={<TableSkeleton />}>
        <Members {...props} />
      </Suspense>
    </>
  );
}

async function Members({ searchParams }: PageProps<"/admin/members">) {
  const admin = await requireAdmin("members");
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const q = one(sp.q).trim();
  const status = ["withdrawn", "all"].includes(one(sp.status)) ? one(sp.status) : "";
  const marketing = one(sp.marketing) === "1";
  const page = Math.max(1, Number(one(sp.page)) || 1);
  const [{ rows, total, pages }, summary] = await Promise.all([listMembers({ q: q || undefined, status, marketing, page }), memberSummary()]);
  const filtered = !!q || !!status || marketing;
  const href = (p: number) => `/admin/members?${new URLSearchParams({ ...(q && { q }), ...(status && { status }), ...(marketing && { marketing: "1" }), page: String(p) })}`;

  return (
    <div className="space-y-4">
      <p className="text-[13px] text-sub">
        총 회원 <b className="text-ink">{summary.total.toLocaleString()}</b>명 · 오늘 가입 <b className="text-ink">{summary.today.toLocaleString()}</b>명 · 탈퇴{" "}
        <b className="text-ink">{summary.withdrawn.toLocaleString()}</b>명
      </p>
      <Form action="/admin/members" className="flex flex-wrap items-center gap-2">
        <input name="q" defaultValue={q} aria-label="회원 검색" placeholder="이름·이메일·휴대폰·회원번호" className={`${adminInput} w-full sm:max-w-[260px]`} />
        <select name="status" defaultValue={status} aria-label="회원 상태" className={`${adminInput} max-w-[130px]`}>
          <option value="">이용 중</option>
          <option value="withdrawn">탈퇴</option>
          <option value="all">전체</option>
        </select>
        <label className="flex items-center gap-1.5 px-1 text-[13px] text-ink">
          <input type="checkbox" name="marketing" value="1" defaultChecked={marketing} /> 마케팅 수신 동의만
        </label>
        <button className={adminBtn.primary}>검색</button>
        {filtered && (
          <Link href="/admin/members" className={adminBtn.outline}>
            전체 목록
          </Link>
        )}
        {admin.role === "owner" && (
          <a
            href={`/api/admin/members/export?${new URLSearchParams({ ...(q && { q }), ...(status && { status }), ...(marketing && { marketing: "1" }) })}`}
            className={`${adminBtn.outline} ml-auto`}
          >
            CSV 내려받기 ({total.toLocaleString()}명)
          </a>
        )}
      </Form>

      <div className="overflow-x-auto rounded-xl border border-line bg-white">
        <table className="w-full min-w-[1060px] text-[13px]">
          <thead className="border-b border-line bg-[#fafafa] text-left text-[12px] text-sub">
            <tr>
              <th className="px-4 py-3 font-semibold">회원</th>
              <th className="px-4 py-3 font-semibold">상태</th>
              <th className="px-4 py-3 font-semibold">등급</th>
              <th className="px-4 py-3 font-semibold">휴대폰</th>
              <th className="px-4 py-3 text-right font-semibold">주문</th>
              <th className="px-4 py-3 text-right font-semibold">구매 금액</th>
              <th className="px-4 py-3 text-right font-semibold">적립금</th>
              <th className="px-4 py-3 font-semibold">마케팅</th>
              <th className="px-4 py-3 font-semibold">가입일</th>
              <th className="px-4 py-3 font-semibold">최근 로그인</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((m) => (
              <tr key={m.id} className="hover:bg-[#fafafa]">
                <td className="px-4 py-2.5">
                  <Link href={`/admin/members/${m.id}`} className="block">
                    <span className="font-semibold text-ink hover:text-brand">{m.withdrawnAt ? "(탈퇴 회원)" : m.name}</span>
                    <span className="block text-[12px] text-sub">
                      #{m.id} · {m.withdrawnAt ? "-" : m.email}
                    </span>
                  </Link>
                </td>
                <td className="px-4 py-2.5">
                  {m.withdrawnAt ? (
                    <span className="inline-flex rounded-full bg-[#f4f4f5] px-2.5 py-0.5 text-[12px] font-bold whitespace-nowrap text-sub">탈퇴</span>
                  ) : (
                    <span className="inline-flex rounded-full bg-[#e9f8ef] px-2.5 py-0.5 text-[12px] font-bold whitespace-nowrap text-[#18794e]">이용 중</span>
                  )}
                </td>
                <td className="px-4 py-2.5 whitespace-nowrap text-ink">
                  {m.gradeName ?? <span className="text-sub">-</span>}
                  {m.gradeName && m.gradeLocked && <span className="ml-1 text-[11px] text-[#b25e00]">(직접 지정)</span>}
                </td>
                <td className="px-4 py-2.5 text-ink">{m.withdrawnAt ? "-" : fmtPhone(m.phone)}</td>
                <td className="px-4 py-2.5 text-right text-ink">{m.orderCount}</td>
                <td className="px-4 py-2.5 text-right font-semibold text-ink">{won(m.spent)}</td>
                <td className="px-4 py-2.5 text-right">
                  {m.withdrawnAt ? (
                    <span className="text-sub">-</span>
                  ) : (
                    // 이 회원의 적립금 내역으로 (적립금 관리의 회원 검색은 이메일·이름으로 찾는다)
                    <Link href={`/admin/points?${new URLSearchParams({ q: m.email || m.name })}`} title="적립금 내역 보기" className={`underline-offset-2 hover:underline ${m.points < 0 ? "text-[#d93036]" : "text-ink"}`}>
                      {won(m.points)}
                    </Link>
                  )}
                </td>
                <td className="px-4 py-2.5 text-sub">{[m.marketingEmail && "이메일", m.marketingSms && "문자"].filter(Boolean).join("·") || "-"}</td>
                <td className="px-4 py-2.5 text-sub">{fmtDate(m.createdAt, false)}</td>
                <td className="px-4 py-2.5 text-sub">{m.lastLoginAt ? fmtDate(m.lastLoginAt, false) : "-"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <p className="py-16 text-center text-[13px] text-sub">조건에 맞는 회원이 없습니다.</p>}
      </div>
      <div className="flex items-center justify-between">
        <p className="text-[12px] text-sub">{filtered ? "조건에 맞는 회원" : "이용 중인 회원"} {total.toLocaleString()}명</p>
        <Pagination page={page} pages={pages} href={href} />
      </div>
    </div>
  );
}
