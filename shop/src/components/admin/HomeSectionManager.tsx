"use client";

import { useEffect, useState, type FormEvent } from "react";
import { api } from "@/lib/client/api";
import { imageVariant } from "@/lib/image";
import { ImageField } from "./ContentFields";
import { ProductPicker, type PickedProduct } from "./ProductPicker";
import { adminBtn, adminInput } from "./ui";
import { ErrorNote, useAdminAction } from "./useAdminAction";

export type HomeSection = {
  id: number;
  title: string;
  subtitle: string;
  source: "badge" | "category" | "sale" | "best";
  sourceValue: string;
  layout: "slider" | "grid";
  maxItems: number;
  visible: boolean;
  /** 진열 위 띠 배너 사진 (PC 1920×400) */
  bannerImageUrl: string | null;
  /** 띠 배너 모바일용 사진 (720×280) */
  bannerMobileImageUrl: string | null;
  /** 직접 고른 상품 (순서대로) */
  picks: PickedProduct[];
};

type Draft = Omit<HomeSection, "id">;
type CategoryOption = { id: string; label: string };

const BLANK: Draft = { title: "", subtitle: "", source: "badge", sourceValue: "", layout: "slider", maxItems: 12, visible: true, bannerImageUrl: null, bannerMobileImageUrl: null, picks: [] };
const sourceLabel = { badge: "상품유형", category: "분류", sale: "할인 상품", best: "판매 순위" } as const;
const MAX_PICKS = 30;
const FORM_ID = "home-section-form";

/** 저장된 진열 → 편집 값. 띠 배너 사진 두 칸도 담아야 '저장하지 않은 변경' 판정이 맞는다 */
const toDraft = (s: HomeSection): Draft => ({
  title: s.title,
  subtitle: s.subtitle,
  source: s.source,
  sourceValue: s.sourceValue,
  layout: s.layout,
  maxItems: s.maxItems,
  visible: s.visible,
  bannerImageUrl: s.bannerImageUrl,
  bannerMobileImageUrl: s.bannerMobileImageUrl,
  picks: s.picks,
});

/** 편집 값끼리 비교할 글자 (상품은 번호와 순서만 본다) */
const fingerprint = (d: Draft) => JSON.stringify({ ...d, title: d.title.trim(), subtitle: d.subtitle.trim(), picks: d.picks.map((p) => p.id) });

/**
 * 메인 진열 관리. 위쪽 탭에서 진열을 고르면 아래에 그 진열의 편집 칸이 열려 있다 (첫 진열이 열린 채 시작).
 * 저장하지 않고 다른 탭으로 가거나 화면을 떠나려 하면 먼저 묻는다.
 */
export function HomeSectionManager({ sections, categories, badges }: { sections: HomeSection[]; categories: CategoryOption[]; /** 쇼핑몰 설정의 배지 목록 */ badges: { id: string; label: string }[] }) {
  // 새 진열의 처음 값: 상품유형 기준이면 첫 배지 (배지가 없는 상점은 판매 순위)
  const EMPTY: Draft = badges.length ? { ...BLANK, sourceValue: badges[0].id } : { ...BLANK, source: "best" };
  const { busy, error, run } = useAdminAction();
  const [editing, setEditing] = useState<number | "new" | null>(sections[0]?.id ?? null);
  const [draft, setDraft] = useState<Draft>(sections[0] ? toDraft(sections[0]) : EMPTY);
  const current = typeof editing === "number" ? sections.find((s) => s.id === editing) : undefined;
  // 고르던 진열이 목록에서 사라졌으면(다른 관리자가 지움) 아무것도 고르지 않은 것으로 본다
  const active: number | "new" | null = editing === "new" ? "new" : current ? current.id : null;
  const dirty = active === "new" ? fingerprint(draft) !== fingerprint(EMPTY) : !!current && fingerprint(draft) !== fingerprint(toDraft(current));

  // 저장하지 않은 변경이 있으면 창을 닫거나 새로 고칠 때 브라우저가 한 번 묻는다
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const auto = (s: Draft) =>
    s.source === "sale"
      ? "할인 상품 전체"
      : s.source === "best"
        ? "최근 7일 판매 순위"
        : s.source === "badge"
          ? `상품유형 ${badges.find((b) => b.id === s.sourceValue)?.label ?? s.sourceValue}`
          : `분류 ${categories.find((c) => c.id === s.sourceValue)?.label ?? s.sourceValue}`;
  const describe = (s: HomeSection) => (s.picks.length ? `직접 고른 상품 ${s.picks.length}개 (없으면 ${auto(s)})` : auto(s));

  function open(s: HomeSection | null) {
    if ((s ? s.id : "new") === active) return;
    if (dirty && !window.confirm("저장하지 않은 변경이 있습니다. 버리고 다른 진열로 갈까요?")) return;
    setEditing(s ? s.id : "new");
    setDraft(s ? toDraft(s) : EMPTY);
  }

  // 메인에 보이는 진열 중 맨 위 하나는 순위 진열로 그려져 띠 배너가 붙지 않는다
  const rankId = sections.find((s) => s.visible)?.id;

  async function save(ev: FormEvent) {
    ev.preventDefault();
    const { picks, ...rest } = draft;
    const body = { ...rest, productIds: picks.map((p) => p.id) };
    const ok = await run(() =>
      active === "new" ? api("/api/admin/home-sections", { body }) : api(`/api/admin/home-sections/${active}`, { method: "PUT", body }),
    );
    // 새 진열은 목록 끝에 탭으로 생긴다. 고치던 진열은 편집 칸을 그대로 열어 둔다
    if (ok && active === "new") {
      setEditing(null);
      setDraft(EMPTY);
    }
  }

  const setSource = (source: Draft["source"]) =>
    setDraft({ ...draft, source, sourceValue: source === "badge" ? (badges[0]?.id ?? "") : source === "category" ? (categories[0]?.id ?? "") : "" });
  const sourceHelp = { sale: "할인가가 있는 상품을 할인율 높은 순으로 보여줍니다.", best: "최근 7일 동안 많이 팔린 순서 (같으면 누적 판매순). 결제 후 취소·반품되지 않은 주문만 셉니다." } as const;

  const form = (
    <form id={FORM_ID} onSubmit={save} className="space-y-3 rounded-xl border border-line bg-white p-4 sm:p-5">
      <div className="grid gap-2 md:grid-cols-2">
        <input required maxLength={60} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="제목 (예: 이번 주 인기 상품)" aria-label="제목" className={adminInput} />
        <input maxLength={120} value={draft.subtitle} onChange={(e) => setDraft({ ...draft, subtitle: e.target.value })} placeholder="설명 (선택)" aria-label="설명" className={adminInput} />
      </div>
      <div className="grid gap-2 md:grid-cols-[140px_1fr_140px_120px]">
        <select value={draft.source} onChange={(e) => setSource(e.target.value as Draft["source"])} aria-label="진열 기준" className={adminInput}>
          {Object.entries(sourceLabel).map(([v, l]) => (
            <option key={v} value={v} disabled={v === "badge" && badges.length === 0}>
              {l}
            </option>
          ))}
        </select>
        {draft.source === "sale" || draft.source === "best" ? (
          <p className="flex items-center text-[13px] text-sub">{sourceHelp[draft.source]}</p>
        ) : (
          <select value={draft.sourceValue} onChange={(e) => setDraft({ ...draft, sourceValue: e.target.value })} aria-label="진열 대상" className={adminInput}>
            {draft.source === "badge"
              ? [
                  // 설정에서 지운 배지를 가리키는 진열이면 그 값도 보여 준다 (말없이 다른 배지로 바뀌지 않게)
                  ...(draft.sourceValue && !badges.some((b) => b.id === draft.sourceValue) ? [{ id: draft.sourceValue, label: `${draft.sourceValue} (지운 배지)` }] : []),
                  ...badges,
                ].map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.label}
                  </option>
                ))
              : categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
          </select>
        )}
        <select value={draft.layout} onChange={(e) => setDraft({ ...draft, layout: e.target.value as Draft["layout"] })} aria-label="모양" className={adminInput}>
          <option value="slider">가로 슬라이드</option>
          <option value="grid">바둑판</option>
        </select>
        <label className="flex items-center gap-1.5 text-[13px] text-ink">
          최대
          <input type="number" min={1} max={40} value={draft.maxItems} onChange={(e) => setDraft({ ...draft, maxItems: Number(e.target.value) })} className={`${adminInput} max-w-[64px]`} />개
        </label>
      </div>
      <div className="space-y-2">
        <p className="text-[13px] font-semibold text-ink">
          직접 고르기 <span className="font-normal text-sub">— 고른 상품이 있으면 그 순서대로 보이고(판매안함 상품은 빠짐), 없으면 위 기준으로 자동으로 채웁니다.</span>
        </p>
        <ProductPicker value={draft.picks} onChange={(picks) => setDraft({ ...draft, picks })} categories={categories} max={MAX_PICKS} ordered />
      </div>
      <div className="space-y-2">
        <p className="text-[13px] font-semibold text-ink">
          띠 배너 사진{" "}
          <span className="font-normal text-sub">
            — 메인에서 이 진열 바로 위에 화면 가득 놓이는 가로 배너입니다. 사진을 올리면 글자로 된 기본 띠 대신 사진만 보이고(제목·설명을 겹쳐 쓰지 않으니 글자는 사진에 넣어 주세요), 누르면 이 진열의 전체보기로 갑니다.
          </span>
        </p>
        {active === rankId && <p className="text-[12px] text-[#b25e00]">보이는 진열 중 맨 위 하나는 순위 진열로 나와서 띠 배너가 붙지 않습니다. 순서를 두 번째 아래로 내리면 배너가 보입니다.</p>}
        <div className="grid gap-3 md:grid-cols-2">
          <ImageField label="PC 사진 (1920×400)" value={draft.bannerImageUrl} onChange={(bannerImageUrl) => setDraft((d) => ({ ...d, bannerImageUrl }))} hint="없으면 PC 에서도 모바일 사진을 씁니다." />
          <ImageField
            label="모바일 사진 (720×280)"
            value={draft.bannerMobileImageUrl}
            onChange={(bannerMobileImageUrl) => setDraft((d) => ({ ...d, bannerMobileImageUrl }))}
            hint="없으면 PC 사진의 가운데를 잘라 보여줍니다."
          />
        </div>
        {(draft.bannerImageUrl || draft.bannerMobileImageUrl) && (
          <div className="grid items-start gap-3 md:grid-cols-[1fr_260px]">
            {(["pc", "mobile"] as const).map((kind) => {
              const own = kind === "pc" ? draft.bannerImageUrl : draft.bannerMobileImageUrl;
              const src = own ?? draft.bannerImageUrl ?? draft.bannerMobileImageUrl;
              return (
                <figure key={kind}>
                  <div className={`overflow-hidden rounded-md border border-line bg-white ${kind === "pc" ? "aspect-[1920/400]" : "aspect-[720/280]"}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- 미리보기 */}
                    <img src={imageVariant(src!, 800)} alt="" className="h-full w-full object-cover" />
                  </div>
                  <figcaption className="mt-1 text-[11px] text-sub">
                    {kind === "pc" ? "PC 모양(1920×400)" : "모바일 모양(720×280)"} 미리보기{own ? "" : kind === "pc" ? " — 모바일 사진을 잘라서 씀" : " — PC 사진을 잘라서 씀"}
                  </figcaption>
                </figure>
              );
            })}
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex items-center gap-1.5 text-[13px] text-ink">
          <input type="checkbox" checked={draft.visible} onChange={(e) => setDraft({ ...draft, visible: e.target.checked })} /> 메인에 보이기
        </label>
        <button disabled={busy} className={adminBtn.primary}>
          {busy ? "저장 중…" : active === "new" ? "추가" : "저장"}
        </button>
      </div>
    </form>
  );

  const idx = current ? sections.findIndex((s) => s.id === current.id) : -1;
  const move = (dir: "up" | "down") => current && run(() => api(`/api/admin/home-sections/${current.id}`, { method: "PATCH", body: { move: dir } }));
  const tab = (on: boolean) =>
    `inline-flex min-w-[104px] max-w-[200px] flex-col items-center rounded-lg border px-3.5 py-2 text-[13px] font-bold leading-tight transition-colors ${on ? "border-brand bg-brand text-on-brand" : "border-line bg-white text-ink hover:border-ink"}`;
  const small = (on: boolean) => `mt-0.5 text-[11px] font-normal ${on ? "text-white/80" : "text-sub"}`;

  return (
    <div className="space-y-4">
      {/* 길게 내려가도 저장 버튼이 따라온다. 좁은 화면은 관리자 머리줄(64px) 아래에 붙는다 */}
      <div className="sticky top-[64px] z-10 flex flex-wrap items-center justify-end gap-2 rounded-xl border border-line bg-white/95 px-4 py-2.5 shadow-sm backdrop-blur lg:top-2">
        <p role="status" className="mr-auto text-[13px] font-bold text-[#b25e00]">
          {dirty ? "저장하지 않은 변경이 있습니다" : ""}
        </p>
        <a href="/" target="_blank" rel="noopener noreferrer" className={adminBtn.outline}>
          메인 화면 보기 ↗
        </a>
        <button form={FORM_ID} disabled={busy || active === null} className={adminBtn.brand}>
          {busy ? "저장 중…" : active === "new" ? "추가" : "저장"}
        </button>
      </div>

      <div role="group" aria-label="메인 진열 (메인에 보이는 순서)" className="flex flex-wrap gap-2">
        {sections.map((s, i) => (
          <button key={s.id} type="button" onClick={() => open(s)} aria-pressed={active === s.id} className={tab(active === s.id)}>
            <span className={`max-w-full truncate ${s.visible ? "" : "line-through opacity-60"}`}>
              {i + 1}. {s.title}
            </span>
            <small className={small(active === s.id)}>
              {s.picks.length ? `직접 ${s.picks.length}개` : "자동"}
              {(s.bannerImageUrl || s.bannerMobileImageUrl) && " · 배너 사진"}
              {!s.visible && " · 숨김"}
            </small>
          </button>
        ))}
        <button type="button" onClick={() => open(null)} aria-pressed={active === "new"} className={tab(active === "new")}>
          + 진열 추가
          <small className={small(active === "new")}>새 진열</small>
        </button>
      </div>

      {current && (
        <div className="flex flex-wrap items-center gap-2 text-[13px] text-sub">
          <span className="min-w-0">
            메인 {idx + 1}번째 · {describe(current)} · {current.layout === "grid" ? "바둑판" : "가로 슬라이드"} · 최대 {current.maxItems}개
          </span>
          <span className="ml-auto flex gap-1">
            <button type="button" disabled={busy || idx === 0} onClick={() => move("up")} className={adminBtn.small}>
              ← 앞으로
            </button>
            <button type="button" disabled={busy || idx === sections.length - 1} onClick={() => move("down")} className={adminBtn.small}>
              뒤로 →
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                if (!window.confirm(`'${current.title}' 진열을 지울까요?`)) return;
                if (await run(() => api(`/api/admin/home-sections/${current.id}`, { method: "DELETE" }))) {
                  setEditing(null);
                  setDraft(EMPTY);
                }
              }}
              className={`${adminBtn.small} text-[#d93036]`}
            >
              진열 삭제
            </button>
          </span>
        </div>
      )}
      <ErrorNote error={error} />
      {active !== null ? (
        form
      ) : (
        <p className="rounded-xl border border-line bg-white px-4 py-10 text-center text-[13px] text-sub">
          {sections.length ? "위에서 진열을 고르세요." : "메인 진열이 없습니다. [+ 진열 추가]로 만들면 메인 화면에 상품 묶음이 보입니다."}
        </p>
      )}
    </div>
  );
}
