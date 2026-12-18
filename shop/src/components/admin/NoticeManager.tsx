"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { api } from "@/lib/client/api";
import { IMAGE_LINE, RichText } from "@/components/content/RichText";
import { uploadImage } from "@/lib/client/upload";
import { Field, toKstLocal } from "./ContentFields";
import { adminBtn, adminInput } from "./ui";
import { ErrorNote, useAdminAction } from "./useAdminAction";

export type NoticeRow = { id: number; title: string; content: string; pinned: boolean; active: boolean; createdAt: string };
type Form = Pick<NoticeRow, "title" | "content" | "pinned" | "active">;

/** 목록 요약: 사진 줄은 주소 대신 [사진] 으로 */
const summary = (content: string) =>
  content
    .split("\n")
    .map((l) => (IMAGE_LINE.test(l.trim()) ? "[사진]" : l))
    .join("\n");

const EMPTY: Form = { title: "", content: "", pinned: false, active: true };

export function NoticeManager({ rows }: { rows: NoticeRow[] }) {
  const [editing, setEditing] = useState<{ id: number | null; form: Form } | null>(null);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] text-sub">
          전체 <b className="text-ink">{rows.length}</b>건 · 숨김 {rows.filter((r) => !r.active).length}건
        </p>
        <button type="button" className={adminBtn.primary} onClick={() => setEditing({ id: null, form: EMPTY })}>
          + 공지 쓰기
        </button>
      </div>
      {editing && <NoticeForm key={editing.id ?? "new"} id={editing.id} initial={editing.form} onDone={() => setEditing(null)} />}
      <ul className="space-y-2">
        {rows.map((r) => (
          <NoticeItem key={r.id} row={r} onEdit={() => setEditing({ id: r.id, form: { title: r.title, content: r.content, pinned: r.pinned, active: r.active } })} />
        ))}
      </ul>
      {rows.length === 0 && <p className="rounded-xl border border-line bg-white py-10 text-center text-[13px] text-sub">등록된 공지가 없습니다.</p>}
    </div>
  );
}

function NoticeItem({ row, onEdit }: { row: NoticeRow; onEdit: () => void }) {
  const { busy, error, run } = useAdminAction();
  const endpoint = `/api/admin/notices/${row.id}`;
  const patch = (body: Partial<Form>) => run(() => api(endpoint, { method: "PATCH", body }));
  return (
    <li className={`flex flex-wrap items-center gap-4 rounded-xl border border-line bg-white p-4 ${row.active ? "" : "opacity-60"}`}>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-1.5 text-[12px] text-sub">
          {row.pinned && <span className="rounded bg-brand/10 px-1.5 py-0.5 font-semibold text-brand">상단 고정</span>}
          {!row.active && <span className="rounded bg-[#f2f2f2] px-1.5 py-0.5 font-semibold">숨김</span>}
          <span>{toKstLocal(row.createdAt).replace("T", " ")}</span>
        </p>
        <p className="mt-1 text-[14px] font-semibold text-ink">{row.title}</p>
        <p className="mt-0.5 line-clamp-2 whitespace-pre-line text-[13px] text-sub">{summary(row.content)}</p>
        <ErrorNote error={error} />
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {row.active && (
          <Link href={`/notice/${row.id}`} target="_blank" className={adminBtn.small}>
            보기 ↗
          </Link>
        )}
        <button type="button" className={adminBtn.small} disabled={busy} onClick={() => patch({ pinned: !row.pinned })}>
          {row.pinned ? "고정 풀기" : "상단 고정"}
        </button>
        <button type="button" className={adminBtn.small} disabled={busy} onClick={() => patch({ active: !row.active })}>
          {row.active ? "숨기기" : "보이기"}
        </button>
        <button type="button" className={adminBtn.small} disabled={busy} onClick={onEdit}>
          수정
        </button>
        <button
          type="button"
          className={adminBtn.small}
          disabled={busy}
          onClick={() => confirm("이 공지를 지울까요? 되돌릴 수 없습니다.") && run(() => api(endpoint, { method: "DELETE" }))}
        >
          삭제
        </button>
      </div>
    </li>
  );
}

function NoticeForm({ id, initial, onDone }: { id: number | null; initial: Form; onDone: () => void }) {
  const { busy, error, run } = useAdminAction();
  const [f, setF] = useState(initial);
  const [preview, setPreview] = useState(false);
  const set = (patch: Partial<Form>) => setF((cur) => ({ ...cur, ...patch }));
  const area = useRef<HTMLTextAreaElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  /** 고른 사진을 올리고, 커서가 있던 자리에 사진 줄을 넣는다 */
  async function addImages(files: File[]) {
    if (!files.length) return;
    const at = area.current?.selectionStart ?? null;
    setUploading(true);
    setUploadError(null);
    try {
      const lines: string[] = [];
      for (const one of files) lines.push(`![사진](${await uploadImage(one, "/api/admin/uploads")})`);
      setF((cur) => {
        const pos = at === null ? cur.content.length : Math.min(at, cur.content.length);
        const before = cur.content.slice(0, pos);
        const after = cur.content.slice(pos);
        const head = before && !before.endsWith("\n") ? `${before}\n` : before;
        const tail = after && !after.startsWith("\n") ? `\n${after}` : after;
        return { ...cur, content: `${head}${lines.join("\n")}\n${tail.replace(/^\n/, "")}` };
      });
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "사진을 올리지 못했습니다.");
    } finally {
      setUploading(false);
      if (file.current) file.current.value = "";
    }
  }

  return (
    <form
      className="space-y-3 rounded-xl border border-ink bg-white p-5"
      onSubmit={async (e) => {
        e.preventDefault();
        const ok = await run(() => (id ? api(`/api/admin/notices/${id}`, { method: "PUT", body: f }) : api("/api/admin/notices", { body: f })));
        if (ok) onDone();
      }}
    >
      <div className="flex items-center justify-between">
        <h2 className="text-[15px] font-bold text-ink">공지 {id ? "수정" : "쓰기"}</h2>
        <button type="button" className={adminBtn.small} onClick={onDone}>
          닫기
        </button>
      </div>
      <Field label="제목">
        <input className={adminInput} required minLength={2} maxLength={120} value={f.title} onChange={(e) => set({ title: e.target.value })} />
      </Field>
      <Field label="내용" hint="# 큰 제목 · ## 소제목 · - 목록 · 빈 줄로 문단을 나눕니다. 사진은 아래 '사진 넣기'로 올리면 커서 자리에 ![사진](…) 줄이 들어가고, 그 줄을 옮기거나 지워 위치를 바꿀 수 있습니다.">
        {preview ? (
          <div className="min-h-[240px] rounded-lg border border-line bg-[#fafafa] p-4">
            <RichText text={f.content} links />
          </div>
        ) : (
          <textarea
            ref={area}
            className={`${adminInput} h-auto py-2 leading-6`}
            rows={12}
            required
            minLength={2}
            maxLength={20000}
            value={f.content}
            onChange={(e) => set({ content: e.target.value })}
          />
        )}
      </Field>
      <details className="rounded-lg bg-[#f8f8fa] px-3.5 py-2.5 text-[12px] leading-5 text-sub">
        <summary className="cursor-pointer font-semibold text-ink">링크 넣는 법</summary>
        <ul className="mt-1.5 space-y-0.5">
          <li>
            주소만 적으면 그대로 링크가 됩니다: <code className="break-all text-ink">https://example.com/event</code>
          </li>
          <li>
            글자에 링크 걸기: <code className="break-all text-ink">[이벤트 상품 보러 가기](/category/sale)</code> · <code className="break-all text-ink">[채팅 상담](https://example.com/chat)</code>
          </li>
          <li>주소는 https:// 로 시작하거나, 이 쇼핑몰 안 주소(/ 로 시작)만 링크가 됩니다. 미리보기에서 확인해 보세요.</li>
        </ul>
      </details>
      <div className="flex flex-wrap items-center gap-4">
        <label className="flex h-10 items-center gap-1.5 text-[13px] text-ink">
          <input type="checkbox" checked={f.pinned} onChange={(e) => set({ pinned: e.target.checked })} /> 상단 고정
        </label>
        <label className="flex h-10 items-center gap-1.5 text-[13px] text-ink">
          <input type="checkbox" checked={f.active} onChange={(e) => set({ active: e.target.checked })} /> 보이기
        </label>
        <button type="button" className={adminBtn.small} disabled={uploading || preview} onClick={() => file.current?.click()}>
          {uploading ? "사진 올리는 중…" : "사진 넣기"}
        </button>
        <input
          ref={file}
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp,image/gif"
          className="hidden"
          onChange={(e) => addImages([...(e.target.files ?? [])])}
        />
        <button type="button" className={adminBtn.small} onClick={() => setPreview((v) => !v)}>
          {preview ? "계속 쓰기" : "미리보기"}
        </button>
      </div>
      {uploadError && <p className="text-[12px] text-[#d93036]">{uploadError}</p>}
      <ErrorNote error={error} />
      <button className={adminBtn.brand} disabled={busy}>
        {busy ? "저장 중…" : "저장"}
      </button>
    </form>
  );
}
