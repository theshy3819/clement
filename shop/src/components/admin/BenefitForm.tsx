"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { api } from "@/lib/client/api";
import { won } from "@/lib/format";
import type { BenefitDraft } from "@/lib/benefit-draft";
import { fromKstInput } from "@/lib/kst-input";
import { benefitCalc } from "@/lib/price-rules";
import { ProductPicker } from "./ProductPicker";
import { adminBtn, adminInput } from "./ui";
import { ErrorNote, useAdminAction } from "./useAdminAction";

const scopeText = { all: "전체 상품", items: "특정 상품", exclude: "제외 상품 (전체에서 빼기)", category: "상품 분류" } as const;

/** 고객 혜택 만들기·고치기 */
export function BenefitForm({ initial, categories }: { initial: BenefitDraft; categories: { id: string; label: string }[] }) {
  const router = useRouter();
  const { busy, error, run } = useAdminAction();
  const nameLabelId = useId();
  const [f, setF] = useState(initial);
  const set = <K extends keyof BenefitDraft>(k: K, v: BenefitDraft[K]) => setF((p) => ({ ...p, [k]: v }));
  const calc = (base: number) => benefitCalc(base, { type: f.type, value: f.value || 0, unit: f.unit, rounding: f.rounding });

  async function save() {
    if (f.scope === "all" && !window.confirm("쇼핑몰 전체 상품을 할인합니다. 저장할까요?")) return;
    if (f.scope === "exclude" && !window.confirm(`고른 ${f.products.length}개를 뺀 전체 상품을 할인합니다. 저장할까요?`)) return;
    const start = fromKstInput(f.startsAt);
    // 종료는 그 분의 59초까지
    const end = f.endsAt ? new Date(new Date(fromKstInput(f.endsAt)!).getTime() + 59_000).toISOString() : null;
    const body = { name: f.name, active: f.active, startsAt: start, endsAt: end, type: f.type, value: f.value, unit: f.unit, rounding: f.rounding, scope: f.scope, categoryIds: f.categoryIds, productIds: f.products.map((p) => p.id) };
    const ok = await run(() => (f.id ? api(`/api/admin/benefits/${f.id}`, { method: "PUT", body }) : api("/api/admin/benefits", { body })));
    if (ok) router.push("/admin/benefits");
  }

  const row = "grid gap-2 border-b border-line py-3.5 last:border-0 md:grid-cols-[140px_1fr]";
  const label = "pt-2 text-[13px] font-semibold text-ink";
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-line bg-white px-5 py-1">
        <div className={row}>
          <p className={label}>진행</p>
          <div className="flex gap-5 pt-2 text-[13px]">
            <label className="flex items-center gap-1.5">
              <input type="radio" checked={f.active} onChange={() => set("active", true)} /> 진행함
            </label>
            <label className="flex items-center gap-1.5">
              <input type="radio" checked={!f.active} onChange={() => set("active", false)} /> 진행안함
            </label>
          </div>
        </div>
        <div className={row}>
          <p id={nameLabelId} className={label}>
            혜택명
          </p>
          <input aria-labelledby={nameLabelId} value={f.name} maxLength={100} onChange={(e) => set("name", e.target.value)} placeholder="관리용 이름 (고객에게는 보이지 않습니다)" className={adminInput} />
        </div>
        <div className={row}>
          <p className={label}>기간</p>
          <div className="flex flex-wrap items-center gap-2 text-[13px]">
            <input type="datetime-local" value={f.startsAt} onChange={(e) => set("startsAt", e.target.value)} aria-label="시작" className={`${adminInput} w-56`} />~
            <input type="datetime-local" value={f.endsAt} onChange={(e) => set("endsAt", e.target.value)} aria-label="종료" className={`${adminInput} w-56`} />
            <span className="text-sub">한국 시간. 종료는 그 분 59초까지. 종료를 비우면 끝나는 날 없이 계속됩니다.</span>
          </div>
        </div>
        <div className={row}>
          <p className={label}>할인</p>
          <div className="flex flex-wrap items-center gap-2 text-[13px]">
            <span className="text-sub">정가에서</span>
            <input inputMode="numeric" value={f.value || ""} onChange={(e) => set("value", Number(e.target.value.replace(/\D/g, "")) || 0)} aria-label="할인 값" className={`${adminInput} w-28`} />
            <select value={f.type} onChange={(e) => set("type", e.target.value as BenefitDraft["type"])} aria-label="할인 방식" className={`${adminInput} w-20`}>
              <option value="percent">%</option>
              <option value="amount">원</option>
            </select>
            <span className="text-sub">할인,</span>
            <select value={f.unit} onChange={(e) => set("unit", Number(e.target.value))} aria-label="단위" className={`${adminInput} w-28`}>
              {[1, 10, 100, 1000].map((u) => (
                <option key={u} value={u}>
                  {u.toLocaleString()}원 단위
                </option>
              ))}
            </select>
            <select value={f.rounding} onChange={(e) => set("rounding", e.target.value as BenefitDraft["rounding"])} aria-label="처리" className={`${adminInput} w-24`}>
              <option value="round">반올림</option>
              <option value="floor">내림</option>
              <option value="ceil">올림</option>
            </select>
            <span className="w-full text-sub">예) 440,000원 → {won(calc(440_000))}. 상품에 더 싼 자체 할인이 있으면 그 값을 씁니다. 혜택끼리 겹치면 가장 싼 값 하나만.</span>
          </div>
        </div>
        <div className={row}>
          <p className={label}>상품 범위</p>
          <div className="space-y-3">
            <div className="flex flex-wrap gap-4 pt-2 text-[13px]">
              {(Object.keys(scopeText) as BenefitDraft["scope"][]).map((s) => (
                <label key={s} className="flex items-center gap-1.5">
                  <input type="radio" checked={f.scope === s} onChange={() => set("scope", s)} /> {scopeText[s]}
                </label>
              ))}
            </div>
            {(f.scope === "items" || f.scope === "exclude") && (
              <ProductPicker
                value={f.products}
                onChange={(v) => set("products", v)}
                categories={categories}
                note={f.scope === "items" ? (p) => `${won(p.price)} → ${won(calc(p.price))}` : undefined}
              />
            )}
            {f.scope === "category" && (
              <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                {categories.map((c) => (
                  <label key={c.id} className="flex items-center gap-1.5 text-[13px]">
                    <input
                      type="checkbox"
                      checked={f.categoryIds.includes(c.id)}
                      onChange={(e) => set("categoryIds", e.target.checked ? [...f.categoryIds, c.id] : f.categoryIds.filter((x) => x !== c.id))}
                    />
                    {c.label}
                  </label>
                ))}
                <p className="col-span-full text-[12px] text-sub">고른 분류와 그 하위 분류에 (기본·추가 분류로) 들어 있는 상품. 나중에 넣은 상품도 바로 포함됩니다.</p>
              </div>
            )}
            {f.scope === "all" && <p className="text-[13px] text-sub">쇼핑몰의 모든 상품에 적용됩니다.</p>}
          </div>
        </div>
      </section>
      <div className="flex items-center justify-end gap-2">
        <div className="mr-auto">
          <ErrorNote error={error} />
        </div>
        <button type="button" onClick={() => router.push("/admin/benefits")} className={adminBtn.outline}>
          취소
        </button>
        <button type="button" disabled={busy} onClick={save} className={adminBtn.primary}>
          {busy ? "저장 중…" : "저장"}
        </button>
      </div>
    </div>
  );
}
