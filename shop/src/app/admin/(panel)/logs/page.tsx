import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Suspense } from "react";
import { adminBtn, adminInput, fmtDate, PageHeader, Pagination, TableSkeleton } from "@/components/admin/ui";
import { isExportAction, LOG_GROUPS, logActionLabel, logTargetHref, type LogGroup } from "@/lib/admin-log-labels";
import { requireAdmin } from "@/lib/server/admin/auth";
import { listAdminLogs, listLogAdmins } from "@/lib/server/admin/logs";

export const metadata: Metadata = { title: "작업 기록" };

export default function AdminLogsPage(props: PageProps<"/admin/logs">) {
  return (
    <>
      <PageHeader title="작업 기록" desc="관리자가 언제 무엇을 했는지 남는 기록입니다. 회원·주문 파일을 내려받은 기록도 여기서 확인합니다. 대표 관리자만 볼 수 있습니다." />
      <Suspense fallback={<TableSkeleton />}>
        <Logs {...props} />
      </Suspense>
    </>
  );
}

/** 상세 값(JSON)을 읽기 좋게. 너무 길면 줄인다 */
function detailText(detail: unknown) {
  if (detail === null || detail === undefined) return "";
  try {
    const text = JSON.stringify(detail, null, 2);
    return text.length > 6000 ? `${text.slice(0, 6000)}\n… (길어서 줄였습니다)` : text;
  } catch {
    return String(detail);
  }
}

async function Logs({ searchParams }: PageProps<"/admin/logs">) {
  await requireAdmin("owner");
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const q = one(sp.q).trim().slice(0, 80);
  const group = (LOG_GROUPS.some((g) => g.key === one(sp.group)) ? one(sp.group) : "") as LogGroup | "";
  const adminId = Math.max(0, Math.floor(Number(one(sp.admin))) || 0);
  const day = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "");
  const from = day(one(sp.from));
  const to = day(one(sp.to));
  const page = Math.max(1, Math.floor(Number(one(sp.page))) || 1);
  const [{ rows, total, pages }, admins] = await Promise.all([listAdminLogs({ adminId: adminId || undefined, group, q, from, to, page }), listLogAdmins()]);
  const filtered = !!(q || group || adminId || from || to);
  const href = (p: number) =>
    `/admin/logs?${new URLSearchParams({ ...(q && { q }), ...(group && { group }), ...(adminId && { admin: String(adminId) }), ...(from && { from }), ...(to && { to }), page: String(p) })}`;

  return (
    <div className="space-y-4">
      <Form action="/admin/logs" className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
        <select name="admin" defaultValue={adminId ? String(adminId) : ""} aria-label="관리자" className={`${adminInput} sm:max-w-[180px]`}>
          <option value="">관리자 전체</option>
          {admins.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name} ({a.email})
            </option>
          ))}
        </select>
        <select name="group" defaultValue={group} aria-label="종류" className={`${adminInput} sm:max-w-[210px]`}>
          <option value="">종류 전체</option>
          {LOG_GROUPS.map((g) => (
            <option key={g.key} value={g.key}>
              {g.label}
            </option>
          ))}
        </select>
        <input type="date" name="from" defaultValue={from} aria-label="시작일" className={`${adminInput} sm:max-w-[150px]`} />
        <input type="date" name="to" defaultValue={to} aria-label="종료일" className={`${adminInput} sm:max-w-[150px]`} />
        <input name="q" defaultValue={q} maxLength={80} aria-label="대상 검색" placeholder="대상 (주문번호·상품번호 등)" className={`${adminInput} col-span-2 sm:max-w-[240px]`} />
        <button className={adminBtn.primary}>검색</button>
        {filtered && (
          <Link href="/admin/logs" className={adminBtn.outline}>
            전체 목록
          </Link>
        )}
      </Form>

      <div className="overflow-x-auto rounded-xl border border-line bg-white">
        <table className="w-full min-w-[760px] text-[13px]">
          <thead className="border-b border-line bg-[#fafafa] text-left text-[12px] text-sub">
            <tr>
              <th className="w-[130px] px-4 py-3 font-semibold">시각</th>
              <th className="w-[160px] px-4 py-3 font-semibold">관리자</th>
              <th className="w-[220px] px-4 py-3 font-semibold">작업</th>
              <th className="px-4 py-3 font-semibold">대상 · 상세</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((r) => {
              const link = logTargetHref(r.target);
              const detail = detailText(r.detail);
              return (
                <tr key={r.id} className="align-top">
                  <td className="px-4 py-2.5 whitespace-nowrap text-sub">{fmtDate(r.createdAt)}</td>
                  <td className="px-4 py-2.5">
                    {r.adminName ? (
                      <>
                        <span className="font-semibold text-ink">{r.adminName}</span>
                        <span className="block truncate text-[12px] text-sub">{r.adminEmail}</span>
                      </>
                    ) : (
                      <span className="text-sub">{r.adminId ? `#${r.adminId}` : "(삭제된 계정)"}</span>
                    )}
                  </td>
                  <td className="px-4 py-2.5">
                    <span className="text-ink">{logActionLabel(r.action)}</span>
                    {isExportAction(r.action) && <span className="ml-1.5 inline-flex rounded-full bg-[#fff4e5] px-2 py-0.5 text-[11px] font-bold whitespace-nowrap text-[#b25e00]">개인정보</span>}
                    {r.action === "auth.login_failed" && <span className="ml-1.5 inline-flex rounded-full bg-[#fff0f0] px-2 py-0.5 text-[11px] font-bold whitespace-nowrap text-[#d93036]">실패</span>}
                    <span className="block font-mono text-[11px] text-[#aaa]">{r.action}</span>
                  </td>
                  <td className="px-4 py-2.5">
                    {link ? (
                      <Link href={link} className="font-mono text-[12px] text-ink underline-offset-2 hover:underline">
                        {r.target}
                      </Link>
                    ) : (
                      <span className="font-mono text-[12px] break-all text-ink">{r.target}</span>
                    )}
                    {detail && (
                      <details className="mt-1">
                        <summary className="cursor-pointer text-[12px] text-sub hover:text-ink">상세 보기</summary>
                        <pre className="mt-1.5 max-h-72 max-w-[640px] overflow-auto rounded-lg bg-[#f8f8fa] p-3 font-mono text-[11px] leading-5 whitespace-pre-wrap break-all text-ink">{detail}</pre>
                      </details>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 && <p className="py-16 text-center text-[13px] text-sub">{filtered ? "조건에 맞는 기록이 없습니다." : "아직 기록이 없습니다."}</p>}
      </div>
      <div className="flex items-center justify-between">
        <p className="text-[12px] text-sub">총 {total.toLocaleString()}건</p>
        <Pagination page={page} pages={pages} href={href} />
      </div>
    </div>
  );
}
