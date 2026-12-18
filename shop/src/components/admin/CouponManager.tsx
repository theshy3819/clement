"use client";

import Link from "next/link";
import { api } from "@/lib/client/api";
import { adminBtn } from "./ui";
import { ErrorNote, useAdminAction } from "./useAdminAction";

export type CouponRow = {
  id: number;
  name: string;
  summary: string;
  issue: string;
  code: string | null;
  period: string;
  issueLimit: number | null;
  active: boolean;
  /** 사용 기간(또는 발급 기간)이 끝난 쿠폰 */
  ended: boolean;
  issued: number;
  used: number;
  discount: number;
};

const stateOf = (c: CouponRow) =>
  c.ended ? { label: "기간 끝", cls: "bg-[#fff0f0] text-[#d93036]" } : c.active ? { label: "사용 중", cls: "bg-[#e9f8ef] text-[#18794e]" } : { label: "중지", cls: "bg-[#f4f4f5] text-sub" };

function State({ c }: { c: CouponRow }) {
  const s = stateOf(c);
  return <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[12px] font-bold ${s.cls}`}>{s.label}</span>;
}

export function CouponManager({ coupons, canEdit }: { coupons: CouponRow[]; canEdit: boolean }) {
  const { busy, error, run } = useAdminAction();

  const actions = (c: CouponRow) => (
    <>
      <Link href={`/admin/coupons/${c.id}`} className={adminBtn.small}>
        수정
      </Link>
      <button type="button" disabled={busy} onClick={() => run(() => api(`/api/admin/coupons/${c.id}`, { method: "PATCH", body: { active: !c.active } }))} className={adminBtn.small}>
        {c.active ? "중지" : "다시 사용"}
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() =>
          window.confirm(`'${c.name}' 쿠폰을 지울까요?${c.issued - c.used > 0 ? `\n고객이 아직 안 쓴 ${(c.issued - c.used).toLocaleString()}장도 회수됩니다.` : ""}`) &&
          run(() => api(`/api/admin/coupons/${c.id}`, { method: "DELETE" }))
        }
        className={`${adminBtn.small} text-[#d93036]`}
      >
        삭제
      </button>
    </>
  );
  const nameOf = (c: CouponRow) =>
    canEdit ? (
      <Link href={`/admin/coupons/${c.id}`} className="font-semibold text-ink hover:underline">
        {c.name}
      </Link>
    ) : (
      <span className="font-semibold text-ink">{c.name}</span>
    );
  const issueOf = (c: CouponRow) => (
    <>
      {c.issue}
      {c.code && <span className="ml-1.5 rounded bg-[#f0f0f2] px-1.5 py-0.5 font-mono text-[12px] break-all">{c.code}</span>}
    </>
  );

  return (
    <div className="space-y-3">
      <ErrorNote error={error} />
      {coupons.length === 0 ? (
        <p className="rounded-xl border border-line bg-white py-14 text-center text-[13px] text-sub">만든 쿠폰이 없습니다.</p>
      ) : (
        <>
          {/* 좁은 화면: 카드 */}
          <ul className="space-y-2 lg:hidden">
            {coupons.map((c) => (
              <li key={c.id} className="rounded-xl border border-line bg-white p-4 text-[13px]">
                <div className="flex items-start justify-between gap-2">
                  <p className="min-w-0 break-all">{nameOf(c)}</p>
                  <State c={c} />
                </div>
                <p className="mt-1 text-brand">{c.summary}</p>
                <p className="mt-1 text-ink">{issueOf(c)}</p>
                <p className="mt-1 text-[12px] text-sub">{c.period}</p>
                <p className="mt-1 text-[12px] text-sub">
                  발급 {c.issued.toLocaleString()}
                  {c.issueLimit !== null && ` / ${c.issueLimit.toLocaleString()}장`} · 사용 {c.used.toLocaleString()} · 할인 {c.discount.toLocaleString()}원
                </p>
                {canEdit && <div className="mt-3 flex flex-wrap gap-1.5">{actions(c)}</div>}
              </li>
            ))}
          </ul>
          {/* 넓은 화면: 표 */}
          <div className="hidden overflow-x-auto rounded-xl border border-line bg-white lg:block">
            <table className="w-full text-[13px]">
              <thead className="border-b border-line bg-[#fafafa] text-left text-[12px] text-sub">
                <tr>
                  <th scope="col" className="px-4 py-3 font-semibold">상태</th>
                  <th scope="col" className="px-4 py-3 font-semibold">쿠폰 이름</th>
                  <th scope="col" className="px-4 py-3 font-semibold">혜택</th>
                  <th scope="col" className="px-4 py-3 font-semibold">발급 방식</th>
                  <th scope="col" className="px-4 py-3 font-semibold">사용 기간</th>
                  <th scope="col" className="px-4 py-3 text-right font-semibold">발급 / 사용</th>
                  <th scope="col" className="px-4 py-3 text-right font-semibold">할인한 금액</th>
                  {canEdit && <th scope="col" className="px-4 py-3 font-semibold">관리</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {coupons.map((c) => (
                  <tr key={c.id}>
                    <td className="px-4 py-2.5">
                      <State c={c} />
                    </td>
                    <td className="px-4 py-2.5">{nameOf(c)}</td>
                    <td className="px-4 py-2.5 text-brand">{c.summary}</td>
                    <td className="px-4 py-2.5 text-ink">{issueOf(c)}</td>
                    <td className="px-4 py-2.5 text-sub">{c.period}</td>
                    <td className="px-4 py-2.5 text-right text-ink">
                      {c.issued.toLocaleString()}
                      {c.issueLimit !== null && <span className="text-sub"> / {c.issueLimit.toLocaleString()}장</span>}
                      <span className="block text-[12px] text-sub">사용 {c.used.toLocaleString()}</span>
                    </td>
                    <td className="px-4 py-2.5 text-right text-ink">{c.discount.toLocaleString()}원</td>
                    {canEdit && (
                      <td className="px-4 py-2.5">
                        <div className="flex gap-1 whitespace-nowrap">{actions(c)}</div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
