import type { Metadata } from "next";
import Form from "next/form";
import { Suspense } from "react";
import { ProductStockTable } from "@/components/admin/ProductStockTable";
import { adminBtn, adminInput, PageHeader, Pagination, TableSkeleton } from "@/components/admin/ui";
import { can } from "@/lib/admin-permissions";
import { requireAdmin } from "@/lib/server/admin/auth";
import { listCategoryOptions, listProductStock } from "@/lib/server/admin/products";

export const metadata: Metadata = { title: "상품재고관리" };

export default function ItemStockPage(props: PageProps<"/admin/products/item-stock">) {
  return (
    <>
      <PageHeader
        title="상품재고관리"
        desc="상품별로 옵션 재고를 더한 값입니다. 가재고 = 창고재고 − 주문대기. 재고수정의 수치를 고치면 창고재고가 바뀝니다. 옵션이 여러 개인 상품은 [옵션재고]에서 옵션마다 고칩니다. 재고를 '사용안함'으로 둔 옵션은 더하지 않습니다."
      />
      <Suspense fallback={<TableSkeleton />}>
        <Body {...props} />
      </Suspense>
    </>
  );
}

async function Body({ searchParams }: PageProps<"/admin/products/item-stock">) {
  const admin = await requireAdmin("products");
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const f = { q: one(sp.q).trim(), category: one(sp.category), low: one(sp.low) === "1" };
  const page = Math.max(1, Number(one(sp.page)) || 1);
  const [data, categories] = await Promise.all([listProductStock({ q: f.q, categoryId: f.category || undefined, low: f.low, page }), listCategoryOptions()]);
  const href = (p: number) => `/admin/products/item-stock?${new URLSearchParams({ ...(f.q && { q: f.q }), ...(f.category && { category: f.category }), ...(f.low && { low: "1" }), page: String(p) })}`;
  return (
    <div className="space-y-4">
      <Form action="/admin/products/item-stock" className="flex flex-wrap items-center gap-2">
        <input name="q" defaultValue={f.q} aria-label="검색어" placeholder="상품명·상품번호" className={`${adminInput} max-w-[240px]`} />
        <select name="category" defaultValue={f.category} aria-label="분류" className={`${adminInput} max-w-[180px]`}>
          <option value="">분류 전체</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1.5 px-1 text-[13px] text-ink">
          <input type="checkbox" name="low" value="1" defaultChecked={f.low} /> 재고 부족만
        </label>
        <button className={adminBtn.primary}>검색</button>
        <span className="ml-auto text-[12px] text-sub">총 {data.total.toLocaleString()}개 상품 · 가재고 적은 순</span>
      </Form>
      <ProductStockTable key={`${page}-${data.rows.map((r) => `${r.productId}:${r.stock}:${r.notifyQty}`).join()}`} rows={data.rows} editable={can(admin, "products", "write")} />
      <Pagination page={page} pages={data.pages} href={href} />
    </div>
  );
}
