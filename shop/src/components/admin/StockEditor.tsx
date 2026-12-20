"use client";

import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/client/api";
import { thumbSrc } from "@/lib/image";
import { adminBtn, adminInput, ProductStatusBadge } from "./ui";
import { ErrorNote, useAdminAction } from "./useAdminAction";

export type StockRow = {
  id: number;
  productId: number;
  productName: string;
  productCode: string | null;
  imageUrl: string | null;
  productStatus: "active" | "hidden" | "soldout";
  kind: string;
  optionName: string;
  sku: string | null;
  stock: number;
  reserved: number;
  available: number;
  notifyQty: number;
  /** 재입고 알림을 기다리는 사람 수 */
  waiting?: number;
};

/** 재고 관리 (itemstocklist + optionstocklist): 창고재고·통보수량을 고친 줄만 저장 */
export function StockEditor({ rows, editable }: { rows: StockRow[]; editable: boolean }) {
  const { busy, error, run } = useAdminAction();
  const [edit, setEdit] = useState<Record<number, { stock: string; notifyQty: string }>>({});
  const [saved, setSaved] = useState(false);
  const changed = rows.filter((r) => {
    const e = edit[r.id];
    return e && (Number(e.stock) !== r.stock || Number(e.notifyQty) !== r.notifyQty);
  });
  const val = (r: StockRow) => edit[r.id] ?? { stock: String(r.stock), notifyQty: String(r.notifyQty) };
  const set = (r: StockRow, patch: Partial<{ stock: string; notifyQty: string }>) => {
    setSaved(false);
    setEdit((m) => ({ ...m, [r.id]: { ...val(r), ...patch } }));
  };

  async function save() {
    const body = changed.map((r) => ({ id: r.id, stock: Number(edit[r.id].stock) || 0, baseStock: r.stock, notifyQty: Number(edit[r.id].notifyQty) || 0 }));
    if (await run(() => api("/api/admin/stock", { method: "PUT", body: { rows: body } }))) {
      setEdit({});
      setSaved(true);
    }
  }

  return (
    <div className="space-y-3">
      {/* 화면 위에 붙어 있는 버튼 줄: 상품판매순위 / 일괄수정 */}
      <div className="sticky top-[64px] z-10 flex flex-wrap items-center justify-end gap-2 rounded-xl border border-line bg-white/95 px-4 py-2.5 shadow-sm backdrop-blur lg:top-2">
        {saved && <span className="text-[13px] font-semibold text-brand">저장했습니다.</span>}
        <ErrorNote error={error} />
        {editable && changed.length > 0 && <span className="text-[12px] text-sub">바꾼 {changed.length}줄</span>}
        <Link href="/admin/stats/products" className={adminBtn.outline}>
          상품판매순위
        </Link>
        {editable && (
          <button type="button" disabled={busy || !changed.length} onClick={save} className={adminBtn.brand}>
            일괄수정
          </button>
        )}
      </div>
      <div className="overflow-x-auto rounded-xl border border-line bg-white">
        <table className="w-full min-w-[1000px] text-[13px]">
          <thead className="border-b border-line bg-[#fafafa] text-left text-[12px] text-sub">
            <tr>
              <th className="px-4 py-3 font-semibold">상품명</th>
              <th className="px-4 py-3 font-semibold">옵션항목</th>
              <th className="px-4 py-3 font-semibold">옵션타입</th>
              <th className="px-4 py-3 text-right font-semibold">창고재고</th>
              <th className="px-4 py-3 text-right font-semibold">주문대기</th>
              <th className="px-4 py-3 text-right font-semibold">가용재고</th>
              <th className="w-28 px-4 py-3 font-semibold">재고수정</th>
              <th className="w-24 px-4 py-3 font-semibold">통보수량</th>
              <th className="px-4 py-3 font-semibold">관리</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((r) => {
              const v = val(r);
              const dirty = changed.includes(r);
              return (
                <tr key={r.id} className={dirty ? "bg-[#f7f5ff]" : ""}>
                  <td className="px-4 py-2">
                    <div className="flex items-center gap-2.5">
                      {r.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={thumbSrc(r.imageUrl)} alt="" loading="lazy" className="h-10 w-10 shrink-0 rounded border border-line object-cover" />
                      ) : (
                        <span className="h-10 w-10 shrink-0 rounded border border-line bg-[#f4f4f5]" />
                      )}
                      <span>
                        <Link href={`/admin/products/${r.productId}`} className="font-semibold text-ink hover:text-brand">
                          {r.productName}
                        </Link>{" "}
                        {r.productStatus !== "active" && <ProductStatusBadge status={r.productStatus} />}
                        <span className="block text-[12px] text-sub">{r.productCode || `#${r.productId}`}</span>
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-2 text-ink">
                    {r.optionName}
                    {r.sku && <span className="ml-1 text-[12px] text-sub">({r.sku})</span>}
                    {!!r.waiting && <span className="ml-1.5 inline-block whitespace-nowrap rounded bg-[#fff4e5] px-1.5 py-0.5 text-[11px] font-semibold text-[#b25e00]">재입고 알림 {r.waiting.toLocaleString()}명</span>}
                  </td>
                  <td className="px-4 py-2 text-sub">{r.kind === "supply" ? "추가옵션" : "선택옵션"}</td>
                  <td className="px-4 py-2 text-right text-ink">
                    {r.stock.toLocaleString()}
                    {r.available <= r.notifyQty && <b className="ml-0.5 text-[#d93036]">!</b>}
                  </td>
                  <td className="px-4 py-2 text-right text-sub">{r.reserved.toLocaleString()}</td>
                  <td className={`px-4 py-2 text-right font-bold ${r.available <= 0 ? "text-[#d93036]" : r.available <= r.notifyQty ? "text-[#b25e00]" : "text-ink"}`}>{r.available.toLocaleString()}</td>
                  <td className="px-4 py-2">
                    <input inputMode="numeric" disabled={!editable} value={v.stock} onChange={(e) => set(r, { stock: e.target.value.replace(/\D/g, "") })} aria-label={`${r.optionName} 창고재고`} className={`${adminInput} text-right`} />
                  </td>
                  <td className="px-4 py-2">
                    <input inputMode="numeric" disabled={!editable} value={v.notifyQty} onChange={(e) => set(r, { notifyQty: e.target.value.replace(/\D/g, "") })} aria-label={`${r.optionName} 통보수량`} className={`${adminInput} text-right`} />
                  </td>
                  <td className="px-4 py-2">
                    <Link href={`/admin/products/${r.productId}`} className={adminBtn.small}>
                      수정
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 && <p className="py-16 text-center text-[13px] text-sub">조건에 맞는 옵션이 없습니다.</p>}
      </div>
    </div>
  );
}
