"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/client/api";
import { won } from "@/lib/format";
import { adminBtn } from "./ui";
import { ErrorNote, useAdminAction } from "./useAdminAction";
import { thumbSrc } from "@/lib/image";

export type DisplayRow = { id: number; name: string; price: number; salePrice: number | null; status: string; imageUrl: string | null; tone: string; pinned: boolean;
  /** 쇼핑몰에 품절로 보임 (판매 상태 품절 또는 재고 0). 쇼핑몰 목록은 품절을 맨 뒤로 보낸다 */
  soldOut: boolean;
};

/** 진열상태 (진열함/진열안함): 쇼핑몰 목록에 나오는지. 판매안함(hidden) 상품만 진열안함 */
type ShowFilter = "all" | "shown" | "hidden";
const SHOW_FILTERS: [ShowFilter, string][] = [
  ["all", "전체"],
  ["shown", "진열함"],
  ["hidden", "진열안함"],
];
const isShown = (r: DisplayRow) => r.status !== "hidden";

type Move = "top" | "up" | "down" | "bottom" | { to: number };

/**
 * 진열 순서 표: 순서 이동(끌기) / 선택 / 순번 / 이미지 / 상품명 / 판매가 / 진열 고정.
 * 줄을 끌거나, 선택하고 표 위 도구 줄의 [맨 위로·위로·아래로·맨 아래로·N번으로]로 옮기고, [고정함·고정안함]을 바꾼 뒤 [순서 저장].
 * 도구 줄은 목록이 길어도 손이 닿게 화면 위에 붙어 있고, [순서 저장]은 표 아래에도 하나 더 있다.
 * 쇼핑몰은 고정한 상품을 맨 앞에 그 순서로 두고, 나머지는 기본 순서대로 그 뒤에 둔다.
 * 그래서 옮기면 1번부터 옮긴 자리까지 모두 고정한다 (그래야 저장한 뒤에도 화면에 보이는 자리 그대로 나온다).
 * 단, 품절 상품은 고정했더라도 쇼핑몰에서 맨 뒤로 간다. 여기서는 순서를 바꾸지 않고 '품절 · 쇼핑몰에서 맨 뒤'로 표시만 한다.
 */
export function DisplayOrderEditor({ categoryId, initial, editable }: { categoryId: string; initial: DisplayRow[]; editable: boolean }) {
  const router = useRouter();
  const { busy, error, run } = useAdminAction();
  const [rows, setRows] = useState(initial);
  const [dirty, setDirty] = useState(false);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [lastPicked, setLastPicked] = useState<number | null>(null);
  const [dragId, setDragId] = useState<number | null>(null);
  const [show, setShow] = useState<ShowFilter>("all");
  const [target, setTarget] = useState("");
  const [query, setQuery] = useState("");
  const pinnedCount = rows.filter((r) => r.pinned).length;
  const hiddenCount = rows.filter((r) => !isShown(r)).length;

  // 상품명 검색: 띄어쓰기로 나눈 말이 모두 들어 있는 상품 (대소문자·띄어쓰기 무시). 상품번호(#123, 123)로도 찾는다
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (r: DisplayRow) => {
    if (words.length === 0) return true;
    const name = r.name.toLowerCase().replace(/\s+/g, "");
    return words.every((w) => name.includes(w) || w.replace(/^#/, "") === String(r.id));
  };

  // 지금 보이는 줄 (rows 의 자리 번호). 순번은 필터·검색과 상관없이 전체 목록의 자리다
  const visible = rows.flatMap((r, i) => ((show === "all" || (show === "shown") === isShown(r)) && matches(r) ? [i] : []));
  const visiblePicked = visible.filter((i) => picked.has(rows[i].id)).length;
  const allVisiblePicked = visible.length > 0 && visiblePicked === visible.length;
  // 일부만 골랐으면 모두 선택 칸을 '일부 선택(-)' 모양으로
  const somePicked = visiblePicked > 0 && !allVisiblePicked;

  /** next 를 화면에 올린다. 1번부터 옮긴 상품 중 가장 아래 자리까지 고정 */
  function commit(next: DisplayRow[], moved: Set<number>) {
    if (next.every((r, i) => r === rows[i])) return;
    let last = -1;
    next.forEach((r, i) => {
      if (moved.has(r.id)) last = i;
    });
    setRows(next.map((r, i) => (i <= last && !r.pinned ? { ...r, pinned: true } : r)));
    setDirty(true);
  }

  /** 선택한 줄들을 묶어서 옮긴다 (서로의 순서는 그대로). 위·아래는 지금 보이는 줄 사이에서 한 칸씩, 맨 위·맨 아래·N번은 전체 목록 기준 */
  function moveSel(how: Move) {
    if (!picked.size) return window.alert("옮길 상품을 선택해 주세요.");
    const sel = (r: DisplayRow) => picked.has(r.id);
    const chosen = rows.filter(sel);
    const rest = rows.filter((r) => !sel(r));
    let next: DisplayRow[];
    if (how === "top") next = [...chosen, ...rest];
    else if (how === "bottom") next = [...rest, ...chosen];
    else if (typeof how === "object") {
      const pos = Math.min(Math.max(how.to - 1, 0), rest.length);
      next = [...rest.slice(0, pos), ...chosen, ...rest.slice(pos)];
    } else {
      next = [...rows];
      const swap = (a: number, b: number) => {
        if (sel(next[a]) && !sel(next[b])) [next[a], next[b]] = [next[b], next[a]];
      };
      if (how === "up") for (let k = 1; k < visible.length; k++) swap(visible[k], visible[k - 1]);
      else for (let k = visible.length - 2; k >= 0; k--) swap(visible[k], visible[k + 1]);
    }
    commit(next, picked);
  }

  function moveToTarget() {
    const n = Number(target);
    if (!Number.isInteger(n) || n < 1) return window.alert("옮길 진열순위(1 이상)를 넣어 주세요.");
    moveSel({ to: n });
  }

  function drop(onId: number) {
    if (dragId === null || dragId === onId) return;
    const from = rows.findIndex((r) => r.id === dragId);
    const to = rows.findIndex((r) => r.id === onId);
    const next = [...rows];
    const [r] = next.splice(from, 1);
    next.splice(to, 0, r);
    commit(next, new Set([r.id]));
    setDragId(null);
  }

  function setPinned(ids: Set<number>, pinned: boolean) {
    if (!ids.size) return window.alert("상품을 선택해 주세요.");
    setRows(rows.map((r) => (ids.has(r.id) ? { ...r, pinned } : r)));
    setDirty(true);
  }

  /** 줄 고르기. Shift 를 누른 채 누르면 마지막으로 누른 줄부터 여기까지 한꺼번에 */
  function togglePick(i: number, shift: boolean) {
    const id = rows[i].id;
    const on = !picked.has(id);
    const next = new Set(picked);
    const from = shift && lastPicked !== null ? visible.indexOf(rows.findIndex((r) => r.id === lastPicked)) : -1;
    const to = visible.indexOf(i);
    if (from >= 0 && to >= 0) for (let k = Math.min(from, to); k <= Math.max(from, to); k++) next[on ? "add" : "delete"](rows[visible[k]].id);
    else next[on ? "add" : "delete"](id);
    setPicked(next);
    setLastPicked(id);
  }

  function pickAllVisible() {
    const next = new Set(picked);
    for (const i of visible) next[allVisiblePicked ? "delete" : "add"](rows[i].id);
    setPicked(next);
  }

  async function save() {
    const ok = await run(() => api(`/api/admin/categories/${categoryId}/pins`, { method: "PUT", body: { productIds: rows.filter((r) => r.pinned).map((r) => r.id) } }));
    if (ok) {
      setDirty(false);
      router.refresh();
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-white px-4 py-2.5 text-[13px]">
        <span className="font-semibold text-ink">진열상태</span>
        {SHOW_FILTERS.map(([v, label]) => (
          <label key={v} className="flex items-center gap-1 text-ink">
            <input type="radio" name="show" checked={show === v} onChange={() => setShow(v)} /> {label}
          </label>
        ))}
        <span className="text-[12px] text-sub">진열안함 = 판매안함 상품 (쇼핑몰 목록에 안 나옴) · {hiddenCount.toLocaleString()}개</span>
        <span className="ml-auto flex min-w-0 max-w-full items-center gap-1.5">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="상품명 또는 상품번호 검색"
            aria-label="상품명 검색"
            className="h-8 w-60 max-w-full rounded-md border border-line px-2.5 text-[13px] outline-none focus:border-ink"
          />
          {words.length > 0 && <span className="text-[12px] text-sub">{visible.length.toLocaleString()}개 찾음</span>}
        </span>
      </div>
      <p className="text-[13px] text-ink">
        전체 <b>{rows.length.toLocaleString()}개</b> · 진열 고정 {pinnedCount.toLocaleString()}개
      </p>
      {editable && rows.length > 0 && (
        // 도구 줄: 표 위에 두고 화면 위에 붙인다 (긴 목록에서도 바로 누를 수 있게). 좁은 화면에서는 버튼 줄만 옆으로 민다
        <div className="sticky top-[64px] z-10 min-w-0 space-y-2 rounded-xl border border-line bg-white/95 px-3 py-2.5 shadow-sm backdrop-blur sm:px-4 lg:top-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <label className="flex items-center gap-2 text-[13px] font-semibold text-ink">
              <PickAll checked={allVisiblePicked} some={somePicked} onChange={pickAllVisible} label="보이는 상품 모두 선택" />
              <span aria-live="polite" className="tabular-nums">
                {picked.size.toLocaleString()}개 선택
              </span>
            </label>
            {picked.size > 0 && (
              <button type="button" onClick={() => setPicked(new Set())} className="text-[12px] text-sub underline">
                선택 풀기
              </button>
            )}
            <span className="ml-auto flex items-center gap-2">
              {dirty && (
                <b role="status" className="text-[12px] text-[#b25e00]">
                  저장하지 않은 변경이 있습니다
                </b>
              )}
              <button type="button" disabled={busy || !dirty} onClick={save} className={`${adminBtn.brand} h-9 shrink-0`}>
                {busy ? "저장 중…" : "순서 저장"}
              </button>
            </span>
          </div>
          <div className="-mx-3 flex items-center gap-1.5 overflow-x-auto px-3 pb-0.5 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0 [&>*]:shrink-0">
            <button type="button" onClick={() => moveSel("top")} className={adminBtn.small}>
              맨 위로
            </button>
            <button type="button" onClick={() => moveSel("up")} className={adminBtn.small}>
              위로
            </button>
            <button type="button" onClick={() => moveSel("down")} className={adminBtn.small}>
              아래로
            </button>
            <button type="button" onClick={() => moveSel("bottom")} className={adminBtn.small}>
              맨 아래로
            </button>
            <span aria-hidden className="mx-0.5 h-5 w-px bg-line" />
            <form
              className="flex items-center gap-1.5 text-[12px] text-ink"
              onSubmit={(e) => {
                e.preventDefault();
                moveToTarget();
              }}
            >
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={rows.length}
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                aria-label="옮길 진열순위"
                className="h-8 w-16 rounded-md border border-line px-2 text-right text-[13px] outline-none focus:border-ink"
              />
              <button type="submit" className={adminBtn.small}>
                번으로 변경
              </button>
            </form>
            <span aria-hidden className="mx-0.5 h-5 w-px bg-line" />
            <button type="button" onClick={() => setPinned(picked, true)} className={adminBtn.small}>
              고정함
            </button>
            <button type="button" onClick={() => setPinned(picked, false)} className={adminBtn.small}>
              고정안함
            </button>
            <button
              type="button"
              disabled={busy || pinnedCount === 0}
              onClick={() => {
                setRows(rows.map((r) => ({ ...r, pinned: false })));
                setDirty(true);
              }}
              className={adminBtn.small}
            >
              고정 모두 풀기
            </button>
          </div>
        </div>
      )}
      <ErrorNote error={error} />
      <div className="overflow-x-auto rounded-xl border border-line bg-white">
        <table className="w-full min-w-[720px] text-[13px]">
          <thead className="border-b border-line bg-[#fafafa] text-left text-[12px] text-sub">
            <tr>
              {editable && (
                <>
                  <th className="w-10 px-3 py-3">
                    <span className="sr-only">순서 이동</span>
                  </th>
                  <th className="w-12 px-3 py-3 text-center font-semibold">
                    <PickAll checked={allVisiblePicked} some={somePicked} onChange={pickAllVisible} label="보이는 상품 모두 선택" title="모두 선택 (Shift 를 누른 채 체크하면 사이의 상품을 한꺼번에 고릅니다)" />
                  </th>
                </>
              )}
              <th className="w-14 px-3 py-3 text-center font-semibold">순번</th>
              <th className="w-[70px] px-3 py-3 font-semibold">이미지</th>
              <th className="px-3 py-3 font-semibold">상품명</th>
              <th className="w-28 px-3 py-3 text-right font-semibold">판매가</th>
              <th className="w-24 px-3 py-3 text-center font-semibold">진열 고정</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {visible.map((i) => {
              const r = rows[i];
              const on = picked.has(r.id);
              return (
                <tr
                  key={r.id}
                  onDragOver={(e) => dragId !== null && e.preventDefault()}
                  onDrop={() => drop(r.id)}
                  className={`${dragId === r.id ? "opacity-40" : ""} ${on ? "bg-brand-soft/50" : r.pinned ? "bg-[#faf8ff]" : ""}`}
                >
                  {editable && (
                    <>
                      <td
                        draggable
                        onDragStart={(e) => {
                          setDragId(r.id);
                          e.dataTransfer.effectAllowed = "move";
                        }}
                        onDragEnd={() => setDragId(null)}
                        title="끌어서 순서를 바꿉니다"
                        className="cursor-grab select-none px-3 py-2 text-center text-[15px] leading-none text-[#b5b5bd] active:cursor-grabbing"
                      >
                        ⠿
                      </td>
                      <td className="px-3 py-2 text-center">
                        <input type="checkbox" checked={on} onChange={() => {}} onClick={(e) => togglePick(i, e.shiftKey)} aria-label={`${r.name} 선택`} />
                      </td>
                    </>
                  )}
                  <td className="px-3 py-2 text-center text-sub">{i + 1}</td>
                  <td className="px-3 py-2">
                    <span className="block h-[50px] w-[50px] overflow-hidden rounded border border-line" style={{ background: r.tone }}>
                      {/* eslint-disable-next-line @next/next/no-img-element -- 관리자 미리보기 */}
                      {r.imageUrl && <img src={thumbSrc(r.imageUrl)} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />}
                    </span>
                  </td>
                  <td className="px-3 py-2">
                    <span className="font-semibold text-ink">{r.name}</span> <span className="text-[12px] text-sub">#{r.id}</span>
                    {r.status === "hidden" ? (
                      <span className="ml-1 text-[11px] text-[#d93036]">(판매안함)</span>
                    ) : (
                      r.soldOut && (
                        <span
                          className="ml-1.5 inline-block rounded border border-[#f3c4c6] bg-[#fff5f5] px-1.5 py-px text-[11px] font-semibold text-[#d93036]"
                          title="품절 상품은 진열 고정과 상관없이 쇼핑몰 목록 맨 뒤에 나옵니다 (품절끼리는 이 순서대로)"
                        >
                          품절 · 쇼핑몰에서 맨 뒤
                        </span>
                      )
                    )}
                  </td>
                  <td className="px-3 py-2 text-right text-ink">{won(r.salePrice ?? r.price)}</td>
                  <td className="px-3 py-2 text-center">
                    <input type="checkbox" checked={r.pinned} disabled={!editable} onChange={() => setPinned(new Set([r.id]), !r.pinned)} aria-label={`${r.name} 진열 고정`} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 ? (
          <p className="py-14 text-center text-[13px] text-sub">이 카테고리에 등록된 상품이 없습니다.</p>
        ) : (
          visible.length === 0 && (
            <p className="py-14 text-center text-[13px] text-sub">
              {words.length > 0 ? `'${query.trim()}' 에 맞는 상품이 없습니다.` : show === "hidden" ? "진열안함(판매안함) 상품이 없습니다." : "진열함 상품이 없습니다."}
            </p>
          )
        )}
      </div>
      {editable && rows.length > 0 && (
        // 목록 끝까지 내려와서도 바로 저장할 수 있게 하나 더 둔다
        <div className="flex flex-wrap items-center justify-end gap-2">
          {dirty && <b className="text-[12px] text-[#b25e00]">저장하지 않은 변경이 있습니다</b>}
          <button type="button" disabled={busy || !dirty} onClick={save} className={adminBtn.brand}>
            {busy ? "저장 중…" : "순서 저장"}
          </button>
        </div>
      )}
    </div>
  );
}

/** 모두 선택 칸. 일부만 골랐으면 '일부 선택(-)' 모양이 된다 (indeterminate 는 속성으로만 줄 수 있다) */
function PickAll({ checked, some, onChange, label, title }: { checked: boolean; some: boolean; onChange: () => void; label: string; title?: string }) {
  return (
    <input
      type="checkbox"
      ref={(el) => {
        if (el) el.indeterminate = some;
      }}
      checked={checked}
      onChange={onChange}
      aria-label={label}
      title={title}
    />
  );
}
