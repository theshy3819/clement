import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Suspense } from "react";
import { adminBtn, adminInput, PageHeader, Pagination, ProductStatusBadge, TableSkeleton } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/server/admin/auth";
import { WISH_RANK_PAGE_SIZE, wishlistRank } from "@/lib/server/wishlist";

export const metadata: Metadata = { title: "보관함현황" };

export default function WishlistRankPage(props: PageProps<"/admin/stats/wishlist">) {
  return (
    <>
      <PageHeader title="보관함현황" desc="고객이 보관함에 가장 많이 넣은 상품 순입니다. 기간은 보관함에 담은 날(한국 시간) 기준이며, 비워 두면 전체 기간입니다." />
      <Suspense fallback={<TableSkeleton />}>
        <Body {...props} />
      </Suspense>
    </>
  );
}

async function Body({ searchParams }: PageProps<"/admin/stats/wishlist">) {
  await requireAdmin("stats");
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;
  const { rows, from, to, page, pages, total, wishes } = await wishlistRank({ from: one(sp.from), to: one(sp.to), page: Number(one(sp.page)) || 1 });
  const href = (p: number) => `/admin/stats/wishlist?${new URLSearchParams({ ...(from && { from }), ...(to && { to }), page: String(p) })}`;
  return (
    <div className="space-y-4">
      <Form action="/admin/stats/wishlist" className="flex flex-wrap items-center gap-2 text-[13px] text-ink">
        <input type="date" name="from" defaultValue={from} aria-label="시작일" className={`${adminInput} max-w-[170px]`} />
        <span>~</span>
        <input type="date" name="to" defaultValue={to} aria-label="종료일" className={`${adminInput} max-w-[170px]`} />
        <button className={adminBtn.primary}>검색</button>
        <span className="ml-auto text-[12px] text-sub">
          상품 {total.toLocaleString()}개 · 보관 {wishes.toLocaleString()}건
        </span>
      </Form>
      <div className="overflow-x-auto rounded-xl border border-line bg-white">
        <table className="w-full min-w-[560px] text-[13px]">
          <thead className="border-b border-line bg-[#fafafa] text-left text-[12px] text-sub">
            <tr>
              <th className="w-20 px-4 py-3 font-semibold">순위</th>
              <th className="px-4 py-3 font-semibold">상품명</th>
              <th className="w-28 px-4 py-3 text-right font-semibold">건수</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((r, i) => (
              <tr key={r.productId}>
                <td className="px-4 py-2.5 text-sub">{(page - 1) * WISH_RANK_PAGE_SIZE + i + 1}</td>
                <td className="px-4 py-2.5">
                  {r.deleted ? (
                    <span className="text-sub">{r.name} (지운 상품)</span>
                  ) : (
                    <Link href={`/admin/products/${r.productId}`} className="font-semibold text-ink hover:text-brand">
                      {r.name}
                    </Link>
                  )}{" "}
                  <span className="text-[12px] text-sub">#{r.productId}</span> {!r.deleted && r.status !== "active" && <ProductStatusBadge status={r.status} />}
                </td>
                <td className="px-4 py-2.5 text-right font-semibold text-ink">{r.count.toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <p className="py-16 text-center text-[13px] text-sub">보관함에 담긴 상품이 없습니다.</p>}
      </div>
      <Pagination page={page} pages={pages} href={href} />
    </div>
  );
}