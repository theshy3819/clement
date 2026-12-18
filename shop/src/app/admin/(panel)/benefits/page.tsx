import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { BenefitDeleteButton } from "@/components/admin/BenefitDeleteButton";
import { DiscountGroupMoveButton } from "@/components/admin/DiscountGroupMoveButton";
import { adminBtn, fmtDate, PageHeader, TableSkeleton } from "@/components/admin/ui";
import { can } from "@/lib/admin-permissions";
import { won } from "@/lib/format";
import { requireAdmin } from "@/lib/server/admin/auth";
import { listAdminBenefits, listDiscountGroups } from "@/lib/server/benefits";

export const metadata: Metadata = { title: "고객 혜택" };

const stateText = { on: "진행중", wait: "시작 전", end: "종료", off: "진행안함" } as const;
const stateClass = { on: "bg-[#e9f8ef] text-[#18794e]", wait: "bg-[#fff4e5] text-[#b25e00]", end: "bg-[#f2f2f2] text-sub", off: "bg-[#f2f2f2] text-sub" } as const;

export default function BenefitsPage() {
  return (
    <>
      <PageHeader
        title="고객 혜택"
        desc="기간 동안 고른 상품을 정가에서 할인합니다. PC·모바일, 회원·비회원 모두 같은 할인가입니다. 저장하면 바로, 시작·종료는 몇 분 안에 반영됩니다. 상품 자체 할인가가 더 싸면 그 값을 쓰고, 혜택끼리 겹치면 가장 싼 값 하나만 씁니다."
        action={
          <Link href="/admin/benefits/new" className={adminBtn.primary}>
            혜택 등록
          </Link>
        }
      />
      <Suspense fallback={<TableSkeleton />}>
        <Body />
      </Suspense>
    </>
  );
}

async function Body() {
  const admin = await requireAdmin("products");
  const [rows, groups] = await Promise.all([listAdminBenefits(), listDiscountGroups()]);
  const editable = can(admin, "products", "write");
  const scope = (b: (typeof rows)[number]) =>
    b.scope === "all" ? "전체 상품" : b.scope === "items" ? `특정 상품 ${b.items}개` : b.scope === "exclude" ? `전체 상품 (제외 ${b.items}개)` : `분류: ${b.categoryNames.join(", ")}`;
  return (
    <>
      {groups.length > 0 && (
        <section className="mb-5 rounded-xl border border-line bg-white p-4">
          <h2 className="text-[14px] font-bold text-ink">상품에 직접 넣은 할인</h2>
          <p className="mt-1 text-[12px] leading-5 text-sub">
            엑셀의 &apos;할인가&apos;나 상품 수정 화면에서 상품마다 넣은 할인을 할인율별로 묶었습니다. &apos;혜택으로 옮기기&apos;를 누르면 그 묶음이 아래 혜택 목록으로 들어와 할인율·기간·대상 상품을 한 번에 고칠 수 있습니다. 옮겨도 판매가는 바뀌지 않습니다.
          </p>
          <ul className="mt-3 divide-y divide-line">
            {groups.map((g) => (
              <li key={g.pct} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5 text-[13px]">
                <span className="w-14 font-bold text-ink">{g.pct}%</span>
                <span className="w-20 text-ink">{g.productIds.length.toLocaleString()}개</span>
                <span className="min-w-0 flex-1 truncate text-sub">
                  {g.samples.join(", ")}
                  {g.productIds.length > g.samples.length ? " 외" : ""}
                  {g.skipped > 0 && <span className="ml-2 text-[#b25e00]">· 금액이 딱 맞지 않거나, 기간 할인이 있거나, 고객 혜택 적용 안 함이라 그대로 두는 상품 {g.skipped.toLocaleString()}개</span>}
                </span>
                {editable && g.productIds.length > 0 && <DiscountGroupMoveButton pct={g.pct} count={g.productIds.length} />}
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="overflow-x-auto rounded-xl border border-line bg-white">
      <table className="w-full min-w-[900px] text-[13px]">
        <caption className="sr-only">고객 혜택 목록</caption>
        <thead className="border-b border-line bg-[#fafafa] text-left text-[12px] text-sub">
          <tr>
            <th className="px-4 py-3 font-semibold">상태</th>
            <th className="px-4 py-3 font-semibold">혜택명</th>
            <th className="px-4 py-3 font-semibold">할인</th>
            <th className="px-4 py-3 font-semibold">상품범위</th>
            <th className="px-4 py-3 font-semibold">시작일</th>
            <th className="px-4 py-3 font-semibold">종료일</th>
            <th className="px-4 py-3 text-right font-semibold">지금 할인중인 상품</th>
            <th className="px-4 py-3 font-semibold">관리</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((b) => (
            <tr key={b.id}>
              <td className="px-4 py-2.5">
                <span className={`rounded px-1.5 py-0.5 text-[12px] font-semibold ${stateClass[b.state]}`}>{stateText[b.state]}</span>
              </td>
              <td className="px-4 py-2.5 font-semibold text-ink">
                {editable ? (
                  <Link href={`/admin/benefits/${b.id}`} className="hover:underline">
                    {b.name}
                  </Link>
                ) : (
                  b.name
                )}
              </td>
              <td className="px-4 py-2.5 text-ink">
                {b.type === "percent" ? `${b.value}%` : won(b.value)}
                <span className="block text-[11px] text-sub">
                  {b.unit.toLocaleString()}원 단위 {b.rounding === "floor" ? "내림" : b.rounding === "ceil" ? "올림" : "반올림"}
                </span>
              </td>
              <td className="px-4 py-2.5 text-sub">{scope(b)}</td>
              <td className="px-4 py-2.5 text-sub">{fmtDate(b.startsAt)}</td>
              <td className="px-4 py-2.5 text-sub">{b.endsAt ? fmtDate(b.endsAt) : "끝나는 날 없음"}</td>
              <td className="px-4 py-2.5 text-right text-ink">{b.state === "on" ? `${b.applied.toLocaleString()}개` : "-"}</td>
              <td className="px-4 py-2.5 text-right">
                {editable && (
                  <span className="flex justify-end gap-1">
                    <Link href={`/admin/benefits/${b.id}`} className={adminBtn.small}>
                      수정
                    </Link>
                    <BenefitDeleteButton id={b.id} name={b.name} />
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 && <p className="py-14 text-center text-[13px] text-sub">만든 혜택이 없습니다.</p>}
      </div>
    </>
  );
}
