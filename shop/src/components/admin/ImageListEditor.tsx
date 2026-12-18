"use client";

import { useRef, useState } from "react";
import { adminBtn } from "./ui";
import { LARGE_UPLOAD_MAX_BYTES, thumbSrc } from "@/lib/image";
import { uploadImage } from "@/lib/client/upload";

/** 세로로 이어 붙는 이미지 목록(상세페이지용): 올리기·순서 바꾸기·빼기 */
export function ImageListEditor({
  value,
  onChange,
  max = 20,
  emptyText = "아직 이미지가 없습니다.",
}: {
  value: string[];
  onChange: (next: string[]) => void;
  max?: number;
  emptyText?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const move = (i: number, d: -1 | 1) => {
    const next = [...value];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    onChange(next);
  };

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    setError(null);
    const added: string[] = [];
    try {
      for (const file of Array.from(files).slice(0, max - value.length)) {
        added.push(await uploadImage(file, "/api/admin/uploads"));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "이미지를 올리지 못했습니다.");
    } finally {
      // 실패하기 전까지 올린 것은 남긴다
      if (added.length) onChange([...value, ...added]);
      setBusy(false);
      if (ref.current) ref.current.value = "";
    }
  }

  return (
    <div className="space-y-2">
      {value.length === 0 ? (
        <p className="rounded-lg border border-dashed border-line px-4 py-5 text-center text-[12px] text-sub">{emptyText}</p>
      ) : (
        <ol className="space-y-1.5">
          {value.map((src, i) => (
            <li key={`${src}-${i}`} className="flex items-center gap-3 rounded-lg border border-line bg-white p-1.5">
              <span className="w-5 text-center text-[12px] text-sub">{i + 1}</span>
              {/* eslint-disable-next-line @next/next/no-img-element -- 관리자가 올린 이미지 미리보기 */}
              <img src={thumbSrc(src)} alt="" className="h-16 w-16 rounded-md border border-line bg-[#f4f4f5] object-cover object-top" />
              <a href={src} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate text-[12px] text-sub hover:text-ink">
                {src.split("/").pop()}
              </a>
              <div className="flex shrink-0 gap-1">
                <button type="button" className={adminBtn.small} disabled={i === 0} onClick={() => move(i, -1)} aria-label={`${i + 1}번 위로`}>
                  ↑
                </button>
                <button type="button" className={adminBtn.small} disabled={i === value.length - 1} onClick={() => move(i, 1)} aria-label={`${i + 1}번 아래로`}>
                  ↓
                </button>
                <button type="button" className={adminBtn.small} onClick={() => onChange(value.filter((_, j) => j !== i))}>
                  빼기
                </button>
              </div>
            </li>
          ))}
        </ol>
      )}
      {value.length < max && (
        <button type="button" className={adminBtn.outline} disabled={busy} onClick={() => ref.current?.click()}>
          {busy ? "올리는 중…" : "+ 이미지 추가"}
        </button>
      )}
      <input ref={ref} type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple hidden onChange={(e) => upload(e.target.files)} />
      <p className="text-[11px] text-sub">
        위에서 아래 순서로 이어 붙어 보입니다. JPG·PNG·WEBP·GIF (큰 사진은 자동으로 줄여서 올림, GIF 는 {LARGE_UPLOAD_MAX_BYTES / 1024 / 1024}MB 이하), 최대 {max}장. 가로 860px 이상 이미지를 권장합니다.
      </p>
      {error && <p className="text-[12px] text-[#d93036]">{error}</p>}
    </div>
  );
}
