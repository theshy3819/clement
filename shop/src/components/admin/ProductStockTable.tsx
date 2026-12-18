"use client";

import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/client/api";
import { adminBtn, adminInput, ProductStatusBadge } from "./ui";
import { ErrorNote, useAdminAction } from "./useAdminAction";

export type ProductStockRow = {
  productId: number;
  productName: string;
  productStatus: "active" | "hidden" | "soldout";
  options: number;
  stock: number;
  reserved: number;
  available: number;
  low: boolean;
  variantId: number;
  notifyQty: number;
};

/** 상품재고관리 (itemstocklist): 상품별 재고 합계. 옵션이 하나뿐인 상품은 여기서 바로 고치고, 여러 개면 옵션재고 화면으로 간다 */
export function ProductStockTable({ rows, editable }: { rows: ProductStockRow[]; editable: boolean }) {
  const { busy, error, run } = useAdminAction();
  const [edit, setEdit] = useState<Record<number, { stock: string; notifyQty: string }>>({});
  const [saved, setSaved] = useState(false);
  const single = (r: ProductStockRow) => r.options === 1;
  const val = (r: ProductStockRow) => edit[r.productId] ?? { stock: String(r.stock), notifyQty: String(r.notifyQty) };
  const changed = rows.filter((r) => {
    const e = edit[r.productId];
    return single(r) && e && (Number(e.stock) !== r.stock || Number(e.notifyQty) !== r.notifyQty);
  });
  const set = (r: ProductStockRow, patch: Partial<{ stock: string; notifyQty: string }>) => {
    setSaved(false);
    setEdit((m) => ({ ...m, [r.productId]: { ...val(r), ...patch } }));
  };

  async function save() {
    const body = changed.map((r) => ({ id: r.variantId, stock: Number(edit[r.productId].stock) || 0, baseStock: r.stock, notifyQty: Number(edit[r.productId].notifyQty) || 0 }));
    if (await run(() => api("/api/admin/stock", { method: "PUT", body: { rows: body } }))) {
      setEdit({});
      setSaved(true);
    }
  }

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto rounded-xl border border-line bg-white">
        <table className="w-full min-w-[900px] text-[13px]">
          <thead className="border-b border-line bg-[#fafafa] text-left text-[12px] text-sub">
            <tr>
              <th className="px-4 py-3 font-semibold">상품코드</th>
              <th className="px-4 py-3 font-semibold">상품명</th>
              <th className="px-4 py-3 text-right font-semibold">창고재고</th>
              <th className="px-4 py-3 text-right font-semibold">주문대기</th>
              <th className="px-4 py-3 text-right font-semibold">가재고</th>
              <th className="w-32 px-4 py-3 font-semibold">재고수정</th>
              <th className="w-28 px-4 py-3 font-semibold">통보수량</th>
              <th className="px-4 py-3 font-semibold">판매</th>
              <th className="px-4 py-3 text-right font-semibold">관리</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((r) => {
              const v = val(r);
              return (
                <tr key={r.productId} className={changed.includes(r) ? "bg-[#f7f5ff]" : ""}>
                  <td className="px-4 py-2 text-sub">#{r.productId}</td>
                  <td className="px-4 py-2">
                    <Link href={`/admin/products/${r.productId}`} className="font-semibold text-ink hover:text-brand">
                      {r.productName}
                    </Link>
                    {r.low && <span className="ml-1.5 rounded bg-[#fff4e5] px-1.5 py-0.5 text-[11px] font-semibold text-[#b25e00]">재고 부족</span>}
                  </td>
                  <td className="px-4 py-2 text-right text-ink">{r.stock.toLocaleString()}</td>
                  <td className="px-4 py-2 text-right text-sub">{r.reserved.toLocaleString()}</td>
                  <td className={`px-4 py-2 text-right font-bold ${r.available <= 0 ? "text-[#d93036]" : r.low ? "text-[#b25e00]" : "text-ink"}`}>{r.available.toLocaleString()}</td>
                  {single(r) ? (
                    <>
                      <td className="px-4 py-2">
                        <input inputMode="numeric" disabled={!editable} value={v.stock} onChange={(e) => set(r, { stock: e.target.value.replace(/\D/g, "") })} aria-label={`${r.productName} 창고재고`} className={`${adminInput} text-right`} />
                      </td>
                      <td className="px-4 py-2">
                        <input inputMode="numeric" disabled={!editable} value={v.notifyQty} onChange={(e) => set(r, { notifyQty: e.target.value.replace(/\D/g, "") })} aria-label={`${r.productName} 통보수량`} className={`${adminInput} text-right`} />
                      </td>
                    </>
                  ) : (
                    <td colSpan={2} className="px-4 py-2 text-[12px] text-sub">
                      옵션 {r.options}개 · 옵션재고에서 수정
                    </td>
                  )}
                  <td className="px-4 py-2">
                    <ProductStatusBadge status={r.productStatus} />
                  </td>
                  <td className="px-4 py-2 text-right">
                    <Link href={`/admin/products/stock?q=${r.productId}`} className={adminBtn.small}>
                      옵션재고
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 && <p className="py-16 text-center text-[13px] text-sub">조건에 맞는 상품이 없습니다.</p>}
      </div>
      {editable && (
        <div className="sticky bottom-0 flex items-center justify-end gap-3 rounded-xl border border-line bg-white p-3">
          {saved && <span className="text-[13px] font-semibold text-brand">저장했습니다.</span>}
          <ErrorNote error={error} />
          <button type="button" disabled={busy || !changed.length} onClick={save} className={adminBtn.primary}>
            바꾼 {changed.length}줄 저장
          </button>
        </div>
      )}
    </div>
  );
}
