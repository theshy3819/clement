"use client";

import { useId, useState } from "react";
import { api } from "@/lib/client/api";
import { ErrorNote, useAdminAction } from "./useAdminAction";

type Option = { value: string; label: string; hint?: string };

/**
 * 쇼핑몰 설정의 한 항목을 그 기능의 관리 화면에서 바로 고르는 선택 칸 (예: 팝업 관리의 팝업 모양).
 * 고르면 바로 저장한다 (그 구역만 PATCH). 항목이 하나뿐인 구역에만 쓴다: 구역 값을 { [field]: 값 } 으로 보낸다.
 * 설정은 대표 관리자만 바꿀 수 있어, canEdit 이 아니면 지금 값만 보여 준다.
 */
export function SettingChoice({
  section,
  field,
  value,
  options,
  label,
  desc,
  canEdit,
}: {
  section: string;
  field: string;
  value: string;
  options: Option[];
  label: string;
  desc?: string;
  canEdit: boolean;
}) {
  const name = useId();
  const { busy, error, run } = useAdminAction();
  const [picked, setPicked] = useState(value);
  const [saved, setSaved] = useState(false);

  async function choose(next: string) {
    if (next === picked || busy) return;
    const prev = picked;
    setPicked(next);
    setSaved(false);
    const ok = await run(() => api("/api/admin/settings", { method: "PATCH", body: { sections: { [section]: { [field]: next } } } }));
    if (ok) setSaved(true);
    else setPicked(prev);
  }

  return (
    <fieldset className="rounded-xl border border-line bg-white p-4 sm:p-5" disabled={busy}>
      <legend className="sr-only">{label}</legend>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="text-[14px] font-bold text-ink" aria-hidden>
          {label}
        </p>
        <p role="status" className="text-[12px] text-sub">
          {busy ? "저장 중…" : saved ? "저장했습니다. 쇼핑몰 화면에 바로 반영됩니다." : ""}
        </p>
      </div>
      {desc && <p className="mt-0.5 text-[12px] leading-5 text-sub">{desc}</p>}
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {options.map((o) => {
          const on = o.value === picked;
          return (
            <label
              key={o.value}
              className={`flex items-start gap-2.5 rounded-lg border px-3.5 py-3 text-[13px] ${on ? "border-ink bg-[#fafafa]" : "border-line"} ${canEdit ? "cursor-pointer hover:border-ink" : "opacity-70"}`}
            >
              <input type="radio" name={name} value={o.value} checked={on} disabled={!canEdit} onChange={() => choose(o.value)} className="mt-0.5" />
              <span>
                <span className="block font-semibold text-ink">{o.label}</span>
                {o.hint && <span className="mt-0.5 block text-[12px] leading-5 text-sub">{o.hint}</span>}
              </span>
            </label>
          );
        })}
      </div>
      {!canEdit && <p className="mt-2 text-[12px] text-sub">이 설정은 대표 관리자만 바꿀 수 있습니다.</p>}
      <div className="mt-2 empty:hidden">
        <ErrorNote error={error} />
      </div>
    </fieldset>
  );
}
