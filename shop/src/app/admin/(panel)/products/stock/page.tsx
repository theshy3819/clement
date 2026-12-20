import type { Metadata } from "next";
import Form from "next/form";
import { Suspense } from "react";
import { StockEditor } from "@/components/admin/StockEditor";
import { adminBtn, adminInput, PageHeader, Pagination, TableSkeleton } from "@/components/admin/ui";
import { can } from "@/lib/admin-permissions";
import { requireAdmin } from "@/lib/server/admin/auth";
import { listCategoryOptions, listStock } from "@/lib/server/admin/products";
import { restockWaitingCounts } from "@/lib/server/restock";

export const metadata: Metadata = { title: "재고 관리" };

export default function StockPage(props: PageProps<"/admin/products/stock">) {
  return (
    <>
      <PageHeader
        title="재고 관리"
        desc="창고재고는 배송 처리할 때 줄어듭니다. 주문대기는 아직 배송 전인 주문·입금·준비 수량(결제 전 카드 주문 제외)이고, 가용재고 = 창고재고 − 주문대기 입니다. 가용재고가 통보수량 이하면 재고 부족으로 표시됩니다. 저장할 때 그 사이 배송으로 빠진 수량은 덮어쓰지 않습니다. 상품 수정에서 재고를 '사용안함'으로 둔 옵션은 여기에 나오지 않습니다."
      />
      <Suspense fallback={<TableSkeleton />}>
        <Body {...props} />
      </Suspense>
    </>
  );
}

async function Body({ searchParams }: PageProps<"/admin/products/stock">) {
  const admin = await requireAdmin("products");
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const f = { q: one(sp.q).trim(), category: one(sp.category), kind: one(sp.kind), low: one(sp.low) === "1" };
  const page = Math.max(1, Number(one(sp.page)) || 1);
  const [data, categories] = await Promise.all([listStock({ q: f.q, categoryId: f.category || undefined, kind: f.kind, low: f.low, page }), listCategoryOptions()]);
  // 옵션별 재입고 알림 대기 인원 (이 쪽에 나온 옵션만)
  const waiting = await restockWaitingCounts(data.rows.map((r) => r.id));
  const href = (p: number) =>
    `/admin/products/stock?${new URLSearchParams({ ...(f.q && { q: f.q }), ...(f.category && { category: f.category }), ...(f.kind && { kind: f.kind }), ...(f.low && { low: "1" }), page: String(p) })}`;
  return (
    <div className="space-y-4">
      <Form action="/admin/products/stock" className="flex flex-wrap items-center gap-2">
        <input name="q" defaultValue={f.q} aria-label="검색어" placeholder="상품명·옵션명·SKU·상품번호" className={`${adminInput} max-w-[240px]`} />
        <select name="category" defaultValue={f.category} aria-label="분류" className={`${adminInput} max-w-[180px]`}>
          <option value="">분류 전체</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
        <select name="kind" defaultValue={f.kind} aria-label="옵션 종류" className={`${adminInput} max-w-[130px]`}>
          <option value="">옵션 전체</option>
          <option value="option">선택옵션</option>
          <option value="supply">추가옵션</option>
        </select>
        <label className="flex items-center gap-1.5 px-1 text-[13px] text-ink">
          <input type="checkbox" name="low" value="1" defaultChecked={f.low} /> 재고 부족만
        </label>
        <button className={adminBtn.primary}>검색</button>
        <span className="ml-auto text-[12px] text-sub">총 {data.total.toLocaleString()}줄 · 가용재고 적은 순</span>
      </Form>
      <StockEditor
        key={`${page}-${data.rows.map((r) => `${r.id}:${r.stock}:${r.notifyQty}`).join()}`}
        rows={data.rows.map((r) => ({ ...r, waiting: waiting.get(r.id) ?? 0 }))}
        editable={can(admin, "products", "write")}
      />
      <Pagination page={page} pages={data.pages} href={href} />
    </div>
  );
}
