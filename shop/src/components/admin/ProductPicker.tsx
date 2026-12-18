"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/client/api";
import { won } from "@/lib/format";
import { adminBtn, adminInput } from "./ui";

export type PickedProduct = { id: number; name: string; price: number; status?: string; brand?: string };

/**
 * 상품 고르기: 이름·코드 단어 검색 + 분류로 좁히기, 하나씩 또는 검색 결과 모두 추가.
 * ordered 면 고른 목록의 순서를 위·아래로 바꿀 수 있다 (메인 진열).
 */
export function ProductPicker({
  value,
  onChange,
  categories,
  max,
  ordered = false,
  note,
  excludeId,
  listLabel = "진열",
  emptyText,
  stack = false,
  resultNote,
}: {
  value: PickedProduct[];
  onChange: (next: PickedProduct[]) => void;
  categories: { id: string; label: string }[];
  max?: number;
  ordered?: boolean;
  note?: (p: PickedProduct) => string | null;
  /** 검색 결과에서 뺄 상품 (관련상품에서 자기 자신) */
  excludeId?: number;
  /** ordered 목록의 이름 (기본 '진열': 진열 목록 · 진열 상품 n개) */
  listLabel?: string;
  /** ordered 목록이 비었을 때 안내 (기본은 메인 진열의 자동 채움 안내) */
  emptyText?: string;
  /** 찾기와 목록을 위아래로 쌓는다 (상품 폼처럼 칸이 좁은 곳) */
  stack?: boolean;
  /** 검색 결과 줄에 붙일 안내 (브랜드 관리: '이미 이 브랜드') */
  resultNote?: (p: PickedProduct) => string | null;
}) {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [results, setResults] = useState<PickedProduct[]>([]);
  const has = new Set(value.map((p) => p.id));
  const room = max ? max - value.length : Infinity;

  useEffect(() => {
    if (!q.trim() && !cat) return;
    let alive = true;
    const t = setTimeout(() => {
      api<{ results: PickedProduct[] }>(`/api/admin/products/search?${new URLSearchParams({ q: q.trim(), ...(cat && { category: cat }) })}`)
        .then((r) => alive && setResults(r.results))
        .catch(() => {});
    }, 250);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [q, cat]);
  const shown = q.trim() || cat ? results.filter((r) => r.id !== excludeId) : [];
  const addable = shown.filter((r) => !has.has(r.id));

  const add = (list: PickedProduct[]) => onChange([...value, ...list.slice(0, Math.max(0, room))]);
  const move = (i: number, j: number) => {
    if (j < 0 || j >= value.length) return;
    const next = [...value];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };

  return (
    <div className={`grid gap-3 ${stack ? "" : "lg:grid-cols-2"}`}>
      <div className="space-y-2">
        {ordered && <p className="text-[13px] font-bold text-ink">상품 찾기</p>}
        <div className="flex gap-2">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="상품명·상품코드·번호 (띄어 쓰면 모두 포함)" aria-label="상품 검색" className={adminInput} />
          <select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="분류로 좁히기" className={`${adminInput} max-w-[170px]`}>
            <option value="">분류 전체</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
        {shown.length > 0 && (
          <div className="rounded-lg border border-line">
            <div className="flex items-center justify-between border-b border-line px-3 py-1.5 text-[12px] text-sub">
              검색 {shown.length}개{shown.length === 100 ? " (최대 100개까지 보입니다)" : ""}
              <button type="button" disabled={!addable.length || room <= 0} onClick={() => add(addable)} className={adminBtn.small}>
                {ordered ? "모두 올리기" : "모두 추가"}
              </button>
            </div>
            <ul className="max-h-72 overflow-y-auto">
              {shown.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    disabled={has.has(r.id) || room <= 0}
                    onClick={() => add([r])}
                    className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-[13px] hover:bg-[#f5f5f7] disabled:text-[#aaa]"
                  >
                    <span className="min-w-0 truncate">
                      {r.name} <span className="text-sub">#{r.id}</span>
                      {r.status && r.status !== "active" && <span className="ml-1 text-[11px] text-[#d93036]">{r.status === "hidden" ? "판매안함" : "품절"}</span>}
                      {resultNote?.(r) && <span className="ml-1 text-[11px] font-semibold text-brand">{resultNote(r)}</span>}
                    </span>
                    <span className="shrink-0 text-sub">
                      {ordered ? won(r.price) : has.has(r.id) ? "추가됨" : won(r.price)}
                      {ordered && <b className={`ml-2 ${has.has(r.id) ? "text-[#aaa]" : "text-brand"}`}>{has.has(r.id) ? "올라감" : "올리기"}</b>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <div className={ordered ? "space-y-2" : ""}>
        {ordered && <p className="text-[13px] font-bold text-ink">{listLabel} 목록</p>}
        <div className="rounded-lg border border-line">
        <div className="flex items-center justify-between border-b border-line px-3 py-1.5 text-[12px] text-sub">
          {ordered ? listLabel : "고른"} 상품 {value.length}개{max ? ` / 최대 ${max}개` : ""}
          {value.length > 0 && (
            <button type="button" onClick={() => window.confirm("고른 상품을 모두 뺄까요?") && onChange([])} className={adminBtn.small}>
              {ordered ? "모두 내리기" : "모두 빼기"}
            </button>
          )}
        </div>
        <ul className="max-h-80 divide-y divide-line overflow-y-auto">
          {value.map((p, i) => (
            <li key={p.id} className="flex items-center gap-2 px-3 py-1.5 text-[13px]">
              {ordered && <span className="w-5 text-center text-[12px] text-sub">{i + 1}</span>}
              <span className="min-w-0 flex-1 truncate text-ink">
                {p.name} <span className="text-sub">#{p.id}</span>
                {p.status && p.status !== "active" && <span className="ml-1 text-[11px] text-[#d93036]">{p.status === "hidden" ? "판매안함" : "품절"}</span>}
              </span>
              {note && <span className="shrink-0 text-[12px] text-sub">{note(p)}</span>}
              {ordered && (
                <>
                  <button type="button" disabled={i === 0} onClick={() => onChange([p, ...value.filter((x) => x.id !== p.id)])} aria-label={`${p.name} 맨 위로`} title="맨 위로" className={adminBtn.small}>
                    ⇈
                  </button>
                  <button type="button" disabled={i === 0} onClick={() => move(i, i - 1)} aria-label={`${p.name} 위로`} className={adminBtn.small}>
                    ↑
                  </button>
                  <button type="button" disabled={i === value.length - 1} onClick={() => move(i, i + 1)} aria-label={`${p.name} 아래로`} className={adminBtn.small}>
                    ↓
                  </button>
                </>
              )}
              <button type="button" onClick={() => onChange(value.filter((x) => x.id !== p.id))} aria-label={`${p.name} 빼기`} className={adminBtn.small}>
                {ordered ? "내리기" : "×"}
              </button>
            </li>
          ))}
          {value.length === 0 && <li className="px-3 py-6 text-center text-[13px] text-sub">{ordered ? emptyText ?? "비어 있습니다. 이대로 저장하면 진열 기준으로 자동으로 채워집니다. 왼쪽에서 상품을 [올리기] 하세요." : "왼쪽에서 검색해 고르세요."}</li>}
        </ul>
        </div>
      </div>
    </div>
  );
}
