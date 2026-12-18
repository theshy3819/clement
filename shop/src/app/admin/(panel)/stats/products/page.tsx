import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Fragment, Suspense } from "react";
import { adminBtn, adminInput, PageHeader, Pagination, TableSkeleton } from "@/components/admin/ui";
import { won } from "@/lib/format";
import { requireAdmin } from "@/lib/server/admin/auth";
import { listCategoryOptions } from "@/lib/server/admin/products";
import { productSalesRank, RANK_PAGE_SIZE, RANK_STATUSES, statsPresets } from "@/lib/server/admin/stats";

export const metadata: Metadata = { title: "상품판매순위" };

export default function ProductRankPage(props: PageProps<"/admin/stats/products">) {
  return (
    <>
      <PageHeader
        title="상품판매순위"
        desc="주문일(한국 시간) 기준, 상품별 선택옵션 수량을 상태별로 셉니다. 판매 = 입금·준비·배송·완료·교환. 판매금액은 판매된 줄의 상품금액(추가옵션 포함)이며 주문 쿠폰·적립금은 나누지 않습니다. 분류는 추가 분류·하위 분류까지 봅니다."
      />
      <Suspense fallback={<TableSkeleton />}>
        <Body {...props} />
      </Suspense>
    </>
  );
}

async function Body({ searchParams }: PageProps<"/admin/stats/products">) {
  await requireAdmin("stats");
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;
  const category = one(sp.category);
  const [data, categories] = await Promise.all([
    productSalesRank({ from: one(sp.from), to: one(sp.to), category, sort: one(sp.sort), page: Number(one(sp.page)) || 1 }),
    listCategoryOptions(),
  ]);
  const { range, sort, page, pages, rows, total } = data;
  const qs = (over: Record<string, string | undefined>) => {
    const q = { from: range.from, to: range.to, ...(category && { category }), sort, ...over };
    return new URLSearchParams(Object.entries(q).filter((e): e is [string, string] => !!e[1])).toString();
  };
  const head = (key: string, label: string) => (
    <th className="px-3 py-3 text-right font-semibold">
      <Link href={`/admin/stats/products?${qs({ sort: key, page: undefined })}`} className={sort === key ? "text-ink underline" : "hover:text-ink"}>
        {label}
        {sort === key && " ↓"}
      </Link>
    </th>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1.5">
        {statsPresets().map((p) => (
          <Link
            key={p.label}
            href={`/admin/stats/products?${qs({ from: p.from, to: p.to, page: undefined })}`}
            className={`inline-flex h-8 items-center rounded-full border px-3 text-[12px] font-semibold ${p.from === range.from && p.to === range.to ? "border-ink bg-ink text-white" : "border-line bg-white text-sub hover:border-ink"}`}
          >
            {p.label}
          </Link>
        ))}
      </div>
      <Form action="/admin/stats/products" className="flex flex-wrap items-center gap-2">
        <input type="date" name="from" defaultValue={range.from} aria-label="시작일" className={`${adminInput} w-40`} />~
        <input type="date" name="to" defaultValue={range.to} aria-label="종료일" className={`${adminInput} w-40`} />
        <select name="category" defaultValue={category ?? ""} aria-label="분류" className={`${adminInput} max-w-[200px]`}>
          <option value="">분류 전체</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
        <input type="hidden" name="sort" value={sort} />
        <button className={adminBtn.primary}>조회</button>
        <a href={`/api/admin/stats/products?${qs({ page: undefined })}`} className={`${adminBtn.outline} ml-auto`}>
          CSV 내려받기
        </a>
      </Form>
      <p className="text-[13px] text-sub">
        {range.from} ~ {range.to} · 상품 {total.toLocaleString()}개
      </p>
      <div className="overflow-x-auto rounded-xl border border-line bg-white">
        <table className="w-full min-w-[1100px] text-[13px]">
          <thead className="border-b border-line bg-[#fafafa] text-left text-[12px] text-sub">
            <tr>
              <th className="px-3 py-3 font-semibold">순위</th>
              <th className="px-3 py-3 font-semibold">상품</th>
              {head("sold", "판매")}
              {head("amount", "판매금액")}
              {RANK_STATUSES.map(([s, l]) => (
                <Fragment key={s}>{head(s, l)}</Fragment>
              ))}
              {head("all", "전체")}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((r, i) => (
              <tr key={r.productId}>
                <td className="px-3 py-2.5 text-sub">{(page - 1) * RANK_PAGE_SIZE + i + 1}</td>
                <td className="px-3 py-2.5">
                  <Link href={`/admin/products/${r.productId}`} className="font-semibold text-ink hover:underline">
                    {r.name}
                  </Link>{" "}
                  <span className="text-[12px] text-sub">#{r.productId}</span>
                </td>
                <td className="px-3 py-2.5 text-right font-bold text-ink">{r.sold.toLocaleString()}</td>
                <td className="px-3 py-2.5 text-right text-ink">{won(r.amount)}</td>
                {RANK_STATUSES.map(([s]) => (
                  <td key={s} className={`px-3 py-2.5 text-right ${r.byStatus[s] ? (s === "cancelled" || s === "returned" || s === "soldout" ? "text-[#d93036]" : "text-ink") : "text-[#ccc]"}`}>
                    {r.byStatus[s].toLocaleString()}
                  </td>
                ))}
                <td className="px-3 py-2.5 text-right text-sub">{r.all.toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <p className="py-14 text-center text-[13px] text-sub">이 기간에 주문된 상품이 없습니다.</p>}
      </div>
      <Pagination page={page} pages={pages} href={(p) => `/admin/stats/products?${qs({ page: String(p) })}`} />
    </div>
  );
}
