"use client";

import { useRef, useState } from "react";
import { thumbSrc } from "@/lib/image";
import { uploadImage } from "@/lib/client/upload";
import { ThumbImage } from "@/components/product/ThumbImage";

export const THUMB_SLIDES_MAX = 5;

/**
 * 전환 썸네일 (상품 등록·수정): 사진 2~5장을 올리면 목록 카드와 상세 대표 칸에서 2초마다 차례로 바뀐다.
 * 움짤(GIF) 대신 쓰는 가벼운 방법이라 정지 사진(JPG·PNG·WEBP)만 받는다. 저장 검사는 lib/server/admin/validation.ts
 */
export function ThumbSlidesEditor({ value, onChange }: { value: string[]; onChange: (next: string[]) => void }) {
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
    let next = value;
    try {
      for (const file of Array.from(files).slice(0, THUMB_SLIDES_MAX - value.length)) {
        const url = await uploadImage(file, "/api/admin/uploads");
        next = [...next, url];
        onChange(next);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "이미지를 올리지 못했습니다.");
    } finally {
      setBusy(false);
      if (ref.current) ref.current.value = "";
    }
  }

  return (
    <div>
      <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
        {value.map((src, i) => (
          <div key={src} className="group relative aspect-square overflow-hidden rounded-lg border border-line bg-[#f4f4f5]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={thumbSrc(src)} alt="" className="h-full w-full object-cover" />
            <span className="absolute top-1.5 left-1.5 rounded bg-ink px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-white">{i + 1}</span>
            <div className="absolute inset-x-0 bottom-0 flex justify-between gap-1 bg-black/55 p-1 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
              <span className="flex gap-1">
                {i > 0 && (
                  <button type="button" aria-label={`${i + 1}번째 사진을 앞으로`} onClick={() => move(i, -1)} className="px-1 text-[11px] text-white">
                    ◀
                  </button>
                )}
                {i < value.length - 1 && (
                  <button type="button" aria-label={`${i + 1}번째 사진을 뒤로`} onClick={() => move(i, 1)} className="px-1 text-[11px] text-white">
                    ▶
                  </button>
                )}
              </span>
              <button type="button" onClick={() => onChange(value.filter((x) => x !== src))} className="px-1.5 text-[11px] text-white">
                삭제
              </button>
            </div>
          </div>
        ))}
        {value.length < THUMB_SLIDES_MAX && (
          <button
            type="button"
            disabled={busy}
            onClick={() => ref.current?.click()}
            className="grid aspect-square place-items-center rounded-lg border border-dashed border-[#ccc] text-[13px] text-sub hover:border-ink hover:text-ink"
          >
            {busy ? "올리는 중…" : value.length === 0 ? "+ 썸네일 사진 추가" : "+ 사진 추가"}
          </button>
        )}
        {value.length >= 2 && (
          <div className="relative aspect-square overflow-hidden rounded-lg border-2 border-ink bg-white">
            <ThumbImage key={value.join("|")} url={value[0]} slides={value} alt="전환 썸네일 미리보기" sizes="200px" className="h-full w-full object-cover" />
            <span className="absolute top-1.5 left-1.5 rounded bg-white/90 px-1.5 py-0.5 text-[10px] font-bold text-ink">미리보기</span>
          </div>
        )}
      </div>
      <input ref={ref} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => upload(e.target.files)} />
      <p className={`mt-2 text-[12px] ${value.length === 1 ? "text-sale" : "text-sub"}`}>
        {value.length === 0
          ? "비어 있음 — 아래 '이미지'의 대표 이미지가 썸네일로 나옵니다."
          : value.length === 1
            ? "1장만으로는 바뀌지 않습니다. 1장 더 올리거나, 쓰지 않으려면 빼 주세요."
            : `${value.length}장이 2초마다 차례로 바뀝니다 (오른쪽 미리보기). 순서는 사진에 마우스를 올려 ◀ ▶ 로 바꿉니다.`}
      </p>
      {error && <p className="mt-2 text-[12px] text-sale">{error}</p>}
    </div>
  );
}
