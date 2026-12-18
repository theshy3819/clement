"use client";

import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/client/api";
import { FAQ_CATEGORIES } from "@/lib/faq";
import { Field } from "./ContentFields";
import { adminBtn, adminInput } from "./ui";
import { ErrorNote, useAdminAction } from "./useAdminAction";

export type FaqRow = { id: number; category: string; question: string; answer: string; featured: boolean; sortOrder: number; active: boolean };
type Form = Omit<FaqRow, "id">;

const EMPTY: Form = { category: FAQ_CATEGORIES[0], question: "", answer: "", featured: false, sortOrder: 0, active: true };
/** 메인 화면 FAQ 구역에 보이는 개수 */
const HOME_FAQ_MAX = 8;

/** FAQ 관리: 분류별 질문·답변. 위 분류 칩으로 한 분류만 볼 수 있다 */
export function FaqManager({ rows, editable }: { rows: FaqRow[]; editable: boolean }) {
  const [editing, setEditing] = useState<{ id: number | null; form: Form } | null>(null);
  const [filter, setFilter] = useState("");
  // 목록에 없는 분류(예전 분류)로 저장된 글도 숨기지 않는다
  const extra = [...new Set(rows.map((r) => r.category))].filter((c) => !(FAQ_CATEGORIES as readonly string[]).includes(c));
  const categories = [...FAQ_CATEGORIES, ...extra];
  const shown = categories.filter((c) => !filter || c === filter);
  const featured = rows.filter((r) => r.featured && r.active).length;
  const isNew = (c: string): c is (typeof FAQ_CATEGORIES)[number] => (FAQ_CATEGORIES as readonly string[]).includes(c);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] text-sub">
          전체 <b className="text-ink">{rows.length}</b>건 · 숨김 {rows.filter((r) => !r.active).length}건 · 메인 노출 {featured}건
          {featured > HOME_FAQ_MAX && <span className="ml-1 text-[#b25e00]">(메인에는 순서가 앞선 {HOME_FAQ_MAX}건만 보입니다)</span>}
        </p>
        <div className="flex gap-2">
          <Link href="/faq" target="_blank" className={adminBtn.outline}>
            쇼핑몰에서 보기 ↗
          </Link>
          {editable && (
            <button type="button" className={adminBtn.primary} onClick={() => setEditing({ id: null, form: { ...EMPTY, category: isNew(filter) ? filter : EMPTY.category } })}>
              + FAQ 추가
            </button>
          )}
        </div>
      </div>
      <div role="group" aria-label="분류로 보기" className="flex flex-wrap gap-1.5">
        {["", ...categories].map((c) => (
          <button
            key={c || "all"}
            type="button"
            aria-pressed={filter === c}
            onClick={() => setFilter(c)}
            className={`h-8 rounded-full border px-3 text-[12px] font-semibold ${filter === c ? "border-ink bg-ink text-white" : "border-line bg-white text-sub hover:border-ink"}`}
          >
            {c || "전체"} {(c ? rows.filter((r) => r.category === c) : rows).length}
          </button>
        ))}
      </div>
      {editing && <FaqForm key={editing.id ?? "new"} id={editing.id} initial={editing.form} onDone={() => setEditing(null)} />}
      {shown.map((cat) => {
        const list = rows.filter((r) => r.category === cat);
        if (!list.length) return null;
        return (
          <section key={cat} className="space-y-2">
            <h2 className="text-[14px] font-bold text-ink">
              {cat} <span className="font-normal text-sub">{list.length}</span>
            </h2>
            <ul className="space-y-2">
              {list.map((r) => (
                <FaqItem
                  key={r.id}
                  row={r}
                  editable={editable}
                  onEdit={() => setEditing({ id: r.id, form: { category: r.category, question: r.question, answer: r.answer, featured: r.featured, sortOrder: r.sortOrder, active: r.active } })}
                />
              ))}
            </ul>
          </section>
        );
      })}
      {rows.length === 0 ? (
        <p className="rounded-xl border border-line bg-white py-10 text-center text-[13px] text-sub">등록된 FAQ 가 없습니다.</p>
      ) : (
        filter && !rows.some((r) => r.category === filter) && <p className="rounded-xl border border-line bg-white py-10 text-center text-[13px] text-sub">이 분류에 등록된 FAQ 가 없습니다.</p>
      )}
    </div>
  );
}

function FaqItem({ row, editable, onEdit }: { row: FaqRow; editable: boolean; onEdit: () => void }) {
  const { busy, error, run } = useAdminAction();
  const endpoint = `/api/admin/faqs/${row.id}`;
  return (
    <li className={`flex flex-wrap items-center gap-4 rounded-xl border border-line bg-white p-4 ${row.active ? "" : "opacity-60"}`}>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-1.5 text-[12px] text-sub">
          {row.featured && <span className="rounded bg-brand/10 px-1.5 py-0.5 font-semibold text-brand">메인 노출</span>}
          {!row.active && <span className="rounded bg-[#f2f2f2] px-1.5 py-0.5 font-semibold">숨김</span>}
          <span>순서 {row.sortOrder}</span>
        </p>
        <p className="mt-1 break-words text-[14px] font-semibold text-ink">Q. {row.question}</p>
        <p className="mt-0.5 line-clamp-2 whitespace-pre-line break-words text-[13px] text-sub">{row.answer}</p>
        <ErrorNote error={error} />
      </div>
      {editable && (
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" className={adminBtn.small} disabled={busy} onClick={() => run(() => api(endpoint, { method: "PATCH", body: { active: !row.active } }))}>
            {row.active ? "숨기기" : "보이기"}
          </button>
          <button type="button" className={adminBtn.small} disabled={busy} onClick={onEdit}>
            수정
          </button>
          <button type="button" className={adminBtn.small} disabled={busy} onClick={() => confirm("이 FAQ 를 지울까요? 되돌릴 수 없습니다.") && run(() => api(endpoint, { method: "DELETE" }))}>
            삭제
          </button>
        </div>
      )}
    </li>
  );
}

function FaqForm({ id, initial, onDone }: { id: number | null; initial: Form; onDone: () => void }) {
  const { busy, error, run } = useAdminAction();
  const [f, setF] = useState(initial);
  const set = (patch: Partial<Form>) => setF((cur) => ({ ...cur, ...patch }));
  // 예전 분류로 저장된 글을 고칠 때 그 분류도 고를 수 있게 둔다
  const options = (FAQ_CATEGORIES as readonly string[]).includes(initial.category) ? FAQ_CATEGORIES : [...FAQ_CATEGORIES, initial.category];
  return (
    <form
      className="space-y-3 rounded-xl border border-ink bg-white p-5"
      onSubmit={async (e) => {
        e.preventDefault();
        const ok = await run(() => (id ? api(`/api/admin/faqs/${id}`, { method: "PUT", body: f }) : api("/api/admin/faqs", { body: f })));
        if (ok) onDone();
      }}
    >
      <div className="flex items-center justify-between">
        <h2 className="text-[15px] font-bold text-ink">FAQ {id ? "수정" : "추가"}</h2>
        <button type="button" className={adminBtn.small} onClick={onDone}>
          닫기
        </button>
      </div>
      <div className="grid gap-3 md:grid-cols-[1fr_140px]">
        <Field label="분류">
          <select className={adminInput} value={f.category} onChange={(e) => set({ category: e.target.value })}>
            {options.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </Field>
        <Field label="순서" hint="작은 수가 먼저">
          <input className={adminInput} inputMode="numeric" value={f.sortOrder} onChange={(e) => set({ sortOrder: Math.min(9999, Number(e.target.value.replace(/\D/g, "")) || 0) })} />
        </Field>
      </div>
      <Field label="질문">
        <input className={adminInput} required minLength={2} maxLength={200} value={f.question} onChange={(e) => set({ question: e.target.value })} />
      </Field>
      <Field label="답변">
        <textarea className={`${adminInput} h-auto py-2 leading-6`} rows={6} required minLength={2} maxLength={5000} value={f.answer} onChange={(e) => set({ answer: e.target.value })} />
      </Field>
      <div className="flex flex-wrap items-center gap-x-5">
        <label className="flex h-10 items-center gap-1.5 text-[13px] text-ink">
          <input type="checkbox" checked={f.active} onChange={(e) => set({ active: e.target.checked })} /> 보이기
        </label>
        <label className="flex h-10 items-center gap-1.5 text-[13px] text-ink">
          <input type="checkbox" checked={f.featured} onChange={(e) => set({ featured: e.target.checked })} /> 메인 화면에도 보이기
        </label>
      </div>
      <ErrorNote error={error} />
      <button className={adminBtn.brand} disabled={busy}>
        {busy ? "저장 중…" : "저장"}
      </button>
    </form>
  );
}
