"use client";

// 쇼핑몰 설정의 상품 배지 목록 · 상품 종류 목록 (SettingsForm 의 badges · productKinds 구역).
// 값은 SettingsForm 이 들고 있고 여기서는 목록을 고치는 칸만 그린다. 저장할 때 서버가 다시 검사한다 (lib/server/settings.ts).
import type { ReactNode } from "react";
import { BADGE_ID, BADGE_TEXT_MAX, BADGES_MAX, defaultBadges, type BadgeDef } from "@/lib/badges";
import { SIZE_GUIDE_OPTIONS } from "@/lib/detail-templates";
import { DEFAULT_NOTICE_TEMPLATE, NOTICE_TEMPLATES, noticeTemplate } from "@/lib/product-notice";
import type { ProductKindSetting } from "@/lib/server/settings";
import { ColorField, Section } from "./settings-fields";
import { adminBtn, adminInput } from "./ui";

const KIND_ID = /^[a-z0-9_-]{1,30}$/;
const KINDS_MAX = 50;

const moved = <T,>(list: T[], i: number, by: -1 | 1): T[] => {
  const j = i + by;
  if (j < 0 || j >= list.length) return list;
  const next = [...list];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
};

/** 같은 id 가 두 번 나오는 줄 번호들 */
const duplicates = (ids: string[]) => new Set(ids.flatMap((id, i) => (id && ids.indexOf(id) !== i ? [i, ids.indexOf(id)] : [])));

const smallLabel = "mb-1 block text-[11px] font-semibold text-sub";
const problemText = "mt-1 text-[12px] text-[#d93036]";

function RowTools({ name, index, count, onMove, onRemove, canRemove = true }: { name: string; index: number; count: number; onMove: (by: -1 | 1) => void; onRemove: () => void; canRemove?: boolean }) {
  return (
    <span className="flex shrink-0 gap-1">
      <button type="button" disabled={index === 0} onClick={() => onMove(-1)} aria-label={`${name} 위로`} className={adminBtn.small}>
        ↑
      </button>
      <button type="button" disabled={index === count - 1} onClick={() => onMove(1)} aria-label={`${name} 아래로`} className={adminBtn.small}>
        ↓
      </button>
      <button type="button" disabled={!canRemove} onClick={onRemove} aria-label={`${name} 삭제`} className={`${adminBtn.small} text-[#d93036]`}>
        삭제
      </button>
    </span>
  );
}

/** 다음에 쓸 수 있는 id (BADGE1, BADGE2 … / kind1, kind2 …) */
function freeId(prefix: string, used: string[]) {
  for (let n = used.length + 1; ; n++) if (!used.includes(`${prefix}${n}`)) return `${prefix}${n}`;
}

/**
 * 상품 배지 목록. 배지마다 이름(관리자 화면) · 사진 위에 찍히는 글자 · 색을 정한다.
 * lockedIds: 이미 저장된 배지의 id. 상품에 붙어 있을 수 있어 id 는 바꾸지 못하게 한다 (새로 더한 줄만 고칠 수 있다).
 */
export function BadgeListSection({
  value,
  onChange,
  lockedIds,
  brand,
  notice,
}: {
  value: BadgeDef[];
  onChange: (next: BadgeDef[]) => void;
  lockedIds: string[];
  /** 테마의 대표 색 (처음 색 · 새 배지의 글자색) */
  brand: string;
  notice?: ReactNode;
}) {
  const set = (i: number, part: Partial<BadgeDef>) => onChange(value.map((b, j) => (j === i ? { ...b, ...part } : b)));
  const dup = duplicates(value.map((b) => b.id));
  const full = value.length >= BADGES_MAX;
  return (
    <Section
      title="상품 배지"
      desc="상품 사진 왼쪽 위에 붙는 배지입니다. 여기서 만든 배지를 상품 수정 화면에서 붙이고, 목록 필터·메인 진열·분류 자동 규칙에서도 고를 수 있습니다. 배지를 지우면 그 배지를 붙인 상품에서 더는 보이지 않습니다."
      notice={notice}
    >
      <div className="md:col-span-2">
        <p className="mb-2 text-[12px] font-semibold text-sub">미리 보기</p>
        <div className="flex min-h-[40px] flex-wrap items-center gap-1 rounded-lg bg-[#e5e5e5] p-3">
          {value.length === 0 && <span className="text-[12px] text-sub">배지가 없습니다.</span>}
          {value.map((b, i) => (
            <span key={i} style={{ background: b.bg, color: b.fg }} className="px-1.5 py-1 text-[10px] leading-none font-bold tracking-[0.06em] uppercase">
              {b.text || "글자"}
            </span>
          ))}
        </div>
      </div>
      <ul className="divide-y divide-line rounded-lg border border-line md:col-span-2">
        {value.map((b, i) => {
          const locked = lockedIds.includes(b.id);
          const name = b.label || b.id || `${i + 1}번째 배지`;
          const badId = !BADGE_ID.test(b.id);
          return (
            <li key={i} className="space-y-2 px-4 py-3">
              <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
                <label className="w-[110px]">
                  <span className={smallLabel}>id</span>
                  <input
                    value={b.id}
                    readOnly={locked}
                    onChange={(e) => set(i, { id: e.target.value.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 20) })}
                    aria-invalid={badId || dup.has(i)}
                    title={locked ? "상품에 붙어 있을 수 있어 저장한 배지의 id 는 바꿀 수 없습니다" : "영문·숫자·-·_ 20자까지"}
                    spellCheck={false}
                    autoCapitalize="off"
                    className={`${adminInput} font-mono ${locked ? "bg-[#fafafa] text-sub" : ""}`}
                  />
                </label>
                <label className="min-w-[120px] flex-1">
                  <span className={smallLabel}>이름 (관리자 화면)</span>
                  <input value={b.label} onChange={(e) => set(i, { label: e.target.value })} maxLength={BADGE_TEXT_MAX} required className={adminInput} />
                </label>
                <label className="min-w-[120px] flex-1">
                  <span className={smallLabel}>사진 위에 찍히는 글자</span>
                  <input value={b.text} onChange={(e) => set(i, { text: e.target.value })} maxLength={BADGE_TEXT_MAX} required className={adminInput} />
                </label>
                <RowTools name={name} index={i} count={value.length} onMove={(by) => onChange(moved(value, i, by))} onRemove={() => onChange(value.filter((_, j) => j !== i))} />
              </div>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                <ColorField label={`${name} 배경색`} text="배경" value={b.bg} onChange={(v) => set(i, { bg: v })} />
                <ColorField label={`${name} 글자색`} text="글자" value={b.fg} onChange={(v) => set(i, { fg: v })} />
              </div>
              {badId && <p className={problemText}>id 는 영문·숫자·-·_ 로 20자까지 입력하세요.</p>}
              {!badId && dup.has(i) && <p className={problemText}>같은 id 의 배지가 있습니다.</p>}
            </li>
          );
        })}
        {value.length === 0 && <li className="px-4 py-6 text-center text-[13px] text-sub">배지를 쓰지 않습니다. 아래에서 추가할 수 있습니다.</li>}
      </ul>
      <div className="flex flex-wrap items-center gap-2 md:col-span-2">
        <button
          type="button"
          disabled={full}
          onClick={() => onChange([...value, { id: freeId("BADGE", value.map((b) => b.id)), label: "새 배지", text: "NEW", bg: "#ffffff", fg: brand }])}
          className={adminBtn.outline}
        >
          + 배지 추가
        </button>
        <button type="button" onClick={() => onChange(defaultBadges(brand))} className={adminBtn.small}>
          처음 목록으로
        </button>
        <span className="text-[12px] text-sub">
          {value.length} / {BADGES_MAX}개
        </span>
      </div>
    </Section>
  );
}

/**
 * 상품 종류 목록. 종류마다 상품정보제공고시 틀과 (필요하면) 사이즈 안내 틀을 연결한다.
 * 종류가 하나뿐이면 상품 폼·목록 필터에 종류를 고르는 칸이 나오지 않는다.
 */
export function ProductKindsSection({
  value,
  onChange,
  lockedIds,
  notice,
}: {
  value: ProductKindSetting[];
  onChange: (next: ProductKindSetting[]) => void;
  lockedIds: string[];
  notice?: ReactNode;
}) {
  const set = (i: number, part: Partial<ProductKindSetting>) => onChange(value.map((k, j) => (j === i ? { ...k, ...part } : k)));
  const dup = duplicates(value.map((k) => k.id));
  return (
    <Section
      title="상품 종류"
      desc="파는 상품의 종류입니다. 종류마다 법으로 표시해야 하는 상품정보제공고시 항목이 달라, 종류에 맞는 고시 틀을 골라 둡니다. 한 가지만 판다면 하나만 두세요 (상품 등록 화면에 종류를 고르는 칸이 나오지 않습니다)."
      notice={notice}
    >
      <ul className="divide-y divide-line rounded-lg border border-line md:col-span-2">
        {value.map((k, i) => {
          const locked = lockedIds.includes(k.id);
          const name = k.label || k.id || `${i + 1}번째 종류`;
          const badId = !KIND_ID.test(k.id);
          const template = noticeTemplate(k.notice);
          return (
            <li key={i} className="space-y-2 px-4 py-3">
              <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
                <label className="w-[120px]">
                  <span className={smallLabel}>id</span>
                  <input
                    value={k.id}
                    readOnly={locked}
                    onChange={(e) => set(i, { id: e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 30) })}
                    aria-invalid={badId || dup.has(i)}
                    title={locked ? "상품에 저장돼 있을 수 있어 저장한 종류의 id 는 바꿀 수 없습니다" : "영문 소문자·숫자·-·_ 30자까지"}
                    spellCheck={false}
                    autoCapitalize="off"
                    className={`${adminInput} font-mono ${locked ? "bg-[#fafafa] text-sub" : ""}`}
                  />
                </label>
                <label className="min-w-[120px] flex-1">
                  <span className={smallLabel}>이름</span>
                  <input value={k.label} onChange={(e) => set(i, { label: e.target.value })} maxLength={30} required className={adminInput} />
                </label>
                <label className="min-w-[150px] flex-1">
                  <span className={smallLabel}>상품정보제공고시 틀</span>
                  <select value={template.id} onChange={(e) => set(i, { notice: e.target.value })} className={adminInput}>
                    {NOTICE_TEMPLATES.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="min-w-[150px] flex-1">
                  <span className={smallLabel}>사이즈 안내 틀</span>
                  <select value={k.sizeGuide ?? ""} onChange={(e) => set(i, { sizeGuide: e.target.value })} className={adminInput}>
                    <option value="">없음</option>
                    {SIZE_GUIDE_OPTIONS.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>
                <RowTools name={name} index={i} count={value.length} canRemove={value.length > 1} onMove={(by) => onChange(moved(value, i, by))} onRemove={() => onChange(value.filter((_, j) => j !== i))} />
              </div>
              <p className="text-[12px] leading-5 text-sub">고시 항목: {template.fields.map(([, label]) => label).join(" · ")}</p>
              {badId && <p className={problemText}>id 는 영문 소문자·숫자·-·_ 로 30자까지 입력하세요.</p>}
              {!badId && dup.has(i) && <p className={problemText}>같은 id 의 종류가 있습니다.</p>}
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap items-center gap-2 md:col-span-2">
        <button
          type="button"
          disabled={value.length >= KINDS_MAX}
          onClick={() => onChange([...value, { id: freeId("kind", value.map((k) => k.id)), label: "새 종류", notice: DEFAULT_NOTICE_TEMPLATE, sizeGuide: "" }])}
          className={adminBtn.outline}
        >
          + 종류 추가
        </button>
        <span className="text-[12px] text-sub">종류를 지워도 그 종류로 등록한 상품은 그대로 팔리며, 고시 항목만 &lsquo;기타 재화&rsquo; 틀로 보입니다.</span>
      </div>
      <p className="text-[12px] leading-5 text-sub md:col-span-2">
        고시 틀은 자주 쓰는 품목의 항목을 묶어 둔 것입니다. 파는 품목에 맞는 항목인지는 공정거래위원회 「상품정보제공 고시」로 확인해 주세요. 사이즈 안내 틀을 연결한 종류의 상품은 상세페이지 빌더에서 그 실측 표를 바로 넣을 수 있습니다.
      </p>
    </Section>
  );
}
