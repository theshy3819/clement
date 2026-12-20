import type { Metadata } from "next";
import { Suspense } from "react";
import { PointBulkForm } from "@/components/admin/PointBulkForm";
import { fmtDate, PageHeader, TableSkeleton } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/server/admin/auth";
import { countBulkPointTargets, listBulkPointGrants } from "@/lib/server/points";

export const metadata: Metadata = { title: "적립금 일괄 지급" };

export default function PointBulkPage() {
  return (
    <>
      <PageHeader title="적립금 일괄 지급" desc="이용 중인 모든 회원에게 같은 금액의 적립금을 한 번에 지급합니다. 대표 관리자만 할 수 있습니다. 한 명에게 주거나 빼려면 [적립금 관리]를 쓰세요." />
      <Suspense fallback={<TableSkeleton rows={4} />}>
        <Body />
      </Suspense>
    </>
  );
}

async function Body() {
  await requireAdmin("owner");
  const [targets, history] = await Promise.all([countBulkPointTargets(), listBulkPointGrants()]);
  return (
    <div className="space-y-6">
      <PointBulkForm targets={targets} />
      <section className="space-y-3">
        <h2 className="text-[15px] font-bold text-ink">일괄 지급 내역</h2>
        <div className="overflow-x-auto rounded-xl border border-line bg-white">
          <table className="w-full min-w-[640px] text-[13px]">
            <thead className="border-b border-line bg-[#fafafa] text-left text-[12px] text-sub">
              <tr>
                <th className="px-4 py-3 font-semibold">지급일시</th>
                <th className="px-4 py-3 font-semibold">내용</th>
                <th className="px-4 py-3 text-right font-semibold">1인당</th>
                <th className="px-4 py-3 text-right font-semibold">인원</th>
                <th className="px-4 py-3 text-right font-semibold">총액</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {history.map((h) => (
                <tr key={h.ref}>
                  <td className="px-4 py-2.5 text-sub">{fmtDate(h.createdAt)}</td>
                  <td className="px-4 py-2.5 text-ink">{h.memo}</td>
                  <td className="px-4 py-2.5 text-right text-ink">{h.amount.toLocaleString()}원</td>
                  <td className="px-4 py-2.5 text-right text-ink">{h.members.toLocaleString()}명</td>
                  <td className="px-4 py-2.5 text-right font-semibold text-ink">{h.total.toLocaleString()}원</td>
                </tr>
              ))}
            </tbody>
          </table>
          {history.length === 0 && <p className="py-12 text-center text-[13px] text-sub">일괄 지급한 내역이 없습니다.</p>}
        </div>
      </section>
    </div>
  );
}