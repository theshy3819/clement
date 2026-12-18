"use client";

import { useState } from "react";
import { api } from "@/lib/client/api";
import { SearchPick } from "./SearchPick";
import { adminBtn, adminInput } from "./ui";
import { ErrorNote, useAdminAction } from "./useAdminAction";

export type LinkGroup = {
  id: number;
  name: string;
  categoryId: string | null;
  categoryName: string | null;
  active: boolean;
  products: { id: number; name: string }[];
};

type Draft = { id: number | null; name: string; mode: "items" | "category"; categoryId: string; products: { id: number; name: string }[]; active: boolean };
const EMPTY: Draft = { id: null, name: "", mode: "items", categoryId: "", products: [], active: true };

/** 후기 연결: 묶인 상품끼리 후기를 함께 보여 준다 */
export function ReviewLinkManager({ groups, categories, editable }: { groups: LinkGroup[]; categories: { id: string; label: string }[]; editable: boolean }) {
  const { busy, error, run } = useAdminAction();
  const [d, setD] = useState<Draft | null>(null);

  async function save() {
    if (!d) return;
    const body = { name: d.name, categoryId: d.mode === "category" ? d.categoryId || null : null, productIds: d.mode === "items" ? d.products.map((p) => p.id) : [], active: d.active };
    const ok = await run(() => (d.id ? api(`/api/admin/review-links/${d.id}`, { method: "PUT", body }) : api("/api/admin/review-links", { body })));
    if (ok) setD(null);
  }

  return (
    <div className="space-y-4">
      <ErrorNote error={error} />
      <ul className="space-y-2">
        {groups.map((g) => (
          <li key={g.id} className={`rounded-xl border border-line bg-white p-4 ${g.active ? "" : "opacity-60"}`}>
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-[14px] font-bold text-ink">{g.name}</p>
              {!g.active && <span className="rounded bg-[#f2f2f2] px-1.5 py-0.5 text-[12px] text-sub">사용 안 함</span>}
              {editable && (
                <span className="ml-auto flex gap-1">
                  <button
                    type="button"
                    className={adminBtn.small}
                    onClick={() => setD({ id: g.id, name: g.name, mode: g.categoryId ? "category" : "items", categoryId: g.categoryId ?? "", products: g.products, active: g.active })}
                  >
                    수정
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    className={`${adminBtn.small} text-[#d93036]`}
                    onClick={() => window.confirm(`'${g.name}' 연결을 지울까요? 후기는 그대로 남습니다.`) && run(() => api(`/api/admin/review-links/${g.id}`, { method: "DELETE" }))}
                  >
                    삭제
                  </button>
                </span>
              )}
            </div>
            <p className="mt-1.5 text-[13px] text-sub">
              {g.categoryId ? `분류 '${g.categoryName ?? g.categoryId}' 와 하위 분류의 모든 상품 (나중에 등록한 상품 포함)` : g.products.map((p) => `${p.name} #${p.id}`).join(" · ")}
            </p>
          </li>
        ))}
        {groups.length === 0 && <li className="rounded-xl border border-line bg-white py-12 text-center text-[13px] text-sub">만든 후기 연결이 없습니다.</li>}
      </ul>

      {editable &&
        (d ? (
          <section className="space-y-3 rounded-xl border border-line bg-white p-5">
            <p className="text-[14px] font-bold text-ink">{d.id ? "후기 연결 수정" : "새 후기 연결"}</p>
            <input value={d.name} maxLength={60} onChange={(e) => setD({ ...d, name: e.target.value })} aria-label="후기 연결 이름" placeholder="이름 (비우면 '후기 연결 월-일 시:분')" className={adminInput} />
            <div className="flex gap-4 text-[13px]">
              <label className="flex items-center gap-1.5">
                <input type="radio" checked={d.mode === "items"} onChange={() => setD({ ...d, mode: "items" })} /> 상품 직접 고르기 (2개 이상)
              </label>
              <label className="flex items-center gap-1.5">
                <input type="radio" checked={d.mode === "category"} onChange={() => setD({ ...d, mode: "category" })} /> 분류 통째로
              </label>
            </div>
            {d.mode === "items" ? (
              <>
                <SearchPick<{ id: number; name: string; reviews: number }>
                  endpoint="/api/admin/reviews"
                  placeholder="상품명·상품코드·번호로 검색"
                  render={(p) => `${p.name} #${p.id} · 후기 ${p.reviews}`}
                  disabledIds={d.products.map((p) => p.id)}
                  onPick={(p) => setD({ ...d, products: [...d.products, { id: p.id, name: p.name }] })}
                />
                <ul className="flex flex-wrap gap-1.5">
                  {d.products.map((p) => (
                    <li key={p.id} className="flex items-center gap-1 rounded-full bg-[#f0f0f2] px-2.5 py-1 text-[12px]">
                      {p.name} #{p.id}
                      <button type="button" aria-label={`${p.name} 빼기`} onClick={() => setD({ ...d, products: d.products.filter((x) => x.id !== p.id) })} className="text-sub">
                        ×
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <select value={d.categoryId} onChange={(e) => setD({ ...d, categoryId: e.target.value })} aria-label="분류" className={adminInput}>
                <option value="">분류를 고르세요</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            )}
            <label className="flex items-center gap-1.5 text-[13px]">
              <input type="checkbox" checked={d.active} onChange={(e) => setD({ ...d, active: e.target.checked })} /> 사용
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setD(null)} className={adminBtn.outline}>
                취소
              </button>
              <button type="button" disabled={busy} onClick={save} className={adminBtn.primary}>
                저장
              </button>
            </div>
          </section>
        ) : (
          <button type="button" onClick={() => setD(EMPTY)} className={adminBtn.primary}>
            새 후기 연결
          </button>
        ))}
    </div>
  );
}
