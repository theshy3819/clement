"use client";

import { useState } from "react";
import { api } from "@/lib/client/api";
import { Field, ImageField, liveState, PeriodFields, periodText, RowActions, toKstLocal } from "./ContentFields";
import { adminBtn, adminInput } from "./ui";
import { ErrorNote, useAdminAction } from "./useAdminAction";
import { thumbSrc } from "@/lib/image";

export type PopupRow = {
  id: number;
  title: string;
  content: string;
  imageUrl: string | null;
  href: string | null;
  sortOrder: number;
  active: boolean;
  startsAt: string | null;
  endsAt: string | null;
};

const empty = { title: "", content: "", imageUrl: null as string | null, href: "", sortOrder: 0, active: true, startsAt: "", endsAt: "" };
type Form = typeof empty;

export function PopupManager({ rows, now }: { rows: PopupRow[]; now: number }) {
  const [editing, setEditing] = useState<{ id: number | null; form: Form } | null>(null);
  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <button type="button" className={adminBtn.primary} onClick={() => setEditing({ id: null, form: empty })}>
          + 팝업 추가
        </button>
      </div>
      {editing && <PopupForm key={editing.id ?? "new"} id={editing.id} initial={editing.form} onDone={() => setEditing(null)} />}
      <ul className="space-y-2">
        {rows.map((r) => (
          <PopupItem
            key={r.id}
            row={r}
            now={now}
            onEdit={() => setEditing({ id: r.id, form: { ...r, href: r.href ?? "", startsAt: toKstLocal(r.startsAt), endsAt: toKstLocal(r.endsAt) } })}
          />
        ))}
      </ul>
      {rows.length === 0 && <p className="rounded-xl border border-line bg-white py-10 text-center text-[13px] text-sub">등록된 팝업이 없습니다.</p>}
    </div>
  );
}

function PopupItem({ row, now, onEdit }: { row: PopupRow; now: number; onEdit: () => void }) {
  const { busy, error, run } = useAdminAction();
  const state = liveState(row.active, row.startsAt, row.endsAt, now);
  return (
    <li className="flex flex-wrap items-center gap-4 rounded-xl border border-line bg-white p-3">
      {row.imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- 미리보기
        <img src={thumbSrc(row.imageUrl)} alt="" className="h-16 w-16 shrink-0 rounded-lg object-cover" />
      ) : (
        <span className="grid h-16 w-16 shrink-0 place-items-center rounded-lg bg-[#f4f4f6] text-[11px] text-sub">글</span>
      )}
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 text-[14px] font-semibold text-ink">
          <span className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${state.cls}`}>{state.label}</span>
          <span className="truncate">{row.title}</span>
        </p>
        <p className="mt-0.5 truncate text-[12px] text-sub">
          {row.href || "이동 없음"} · {periodText(row.startsAt, row.endsAt)}
        </p>
        <ErrorNote error={error} />
      </div>
      <RowActions endpoint={`/api/admin/popups/${row.id}`} active={row.active} sortOrder={row.sortOrder} onEdit={onEdit} run={run} busy={busy} label="팝업" />
    </li>
  );
}

function PopupForm({ id, initial, onDone }: { id: number | null; initial: Form; onDone: () => void }) {
  const { busy, error, run } = useAdminAction();
  const [f, setF] = useState<Form>(initial);
  const set = (patch: Partial<Form>) => setF((cur) => ({ ...cur, ...patch }));
  return (
    <form
      className="space-y-3 rounded-xl border border-ink bg-white p-5"
      onSubmit={async (e) => {
        e.preventDefault();
        const ok = await run(() => (id ? api(`/api/admin/popups/${id}`, { method: "PUT", body: f }) : api("/api/admin/popups", { body: f })));
        if (ok) onDone();
      }}
    >
      <div className="flex items-center justify-between">
        <h2 className="text-[15px] font-bold text-ink">팝업 {id ? "수정" : "추가"}</h2>
        <button type="button" className={adminBtn.small} onClick={onDone}>
          닫기
        </button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="제목">
          <input className={adminInput} required maxLength={60} value={f.title} onChange={(e) => set({ title: e.target.value })} />
        </Field>
        <Field label="누르면 갈 주소 (선택)" hint="/category/sale 처럼 사이트 안 주소, 또는 https:// 주소">
          <input className={adminInput} maxLength={300} value={f.href} onChange={(e) => set({ href: e.target.value })} />
        </Field>
      </div>
      <Field label="내용" hint="이미지만 써도 됩니다. 줄바꿈 그대로 보입니다.">
        <textarea className={`${adminInput} h-auto py-2 leading-6`} rows={4} maxLength={1000} value={f.content} onChange={(e) => set({ content: e.target.value })} />
      </Field>
      <ImageField value={f.imageUrl} onChange={(imageUrl) => set({ imageUrl })} hint="세로 사진도 됩니다. 팝업 폭(최대 400px)에 맞춰 보입니다." />
      <div className="flex flex-wrap items-end gap-4">
        <Field label="순서" hint="작을수록 위 (최대 3개까지 겹쳐 뜸)">
          <input className={`${adminInput} max-w-[80px]`} inputMode="numeric" value={f.sortOrder} onChange={(e) => set({ sortOrder: Number(e.target.value.replace(/\D/g, "") || 0) })} />
        </Field>
        <label className="flex h-10 items-center gap-1.5 text-[13px] text-ink">
          <input type="checkbox" checked={f.active} onChange={(e) => set({ active: e.target.checked })} /> 보이기
        </label>
      </div>
      <PeriodFields startsAt={f.startsAt} endsAt={f.endsAt} onChange={(v) => set(v)} />
      <ErrorNote error={error} />
      <button className={adminBtn.brand} disabled={busy}>
        {busy ? "저장 중…" : "저장"}
      </button>
    </form>
  );
}
