"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { btn } from "@/components/shop/ui";
import { api, ApiError } from "@/lib/client/api";
import { thumbSrc } from "@/lib/image";
import { uploadImage } from "@/lib/client/upload";

export type ReviewableItem = {
  orderItemId: number;
  productId: number;
  productName: string;
  optionName: string;
  reviewId: number | null;
};

const MAX_PHOTOS = 5;

export const message = (e: unknown) => {
  if (e instanceof ApiError) {
    if (e.code === "VALIDATION_ERROR" && Array.isArray(e.details) && e.details[0]?.message) return String(e.details[0].message);
    return e.message;
  }
  return "잠시 후 다시 시도해 주세요.";
};

/** 회원 사진 업로드 (휴대폰 사진은 브라우저에서 줄여서 올린다) */
export const uploadPhoto = (file: File) => uploadImage(file, "/api/me/uploads");

function ReviewForm({ item, onDone }: { item: ReviewableItem; onDone: (pending: boolean) => void }) {
  const [rating, setRating] = useState(5);
  const [content, setContent] = useState("");
  const [images, setImages] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  async function addPhotos(files: FileList | null) {
    if (!files?.length) return;
    setError(null);
    setUploading(true);
    try {
      for (const f of [...files].slice(0, MAX_PHOTOS - images.length)) {
        const url = await uploadPhoto(f);
        setImages((prev) => [...prev, url]);
      }
    } catch (e) {
      setError(message(e));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const r = await api<{ id: number; pending: boolean }>("/api/reviews", { body: { orderItemId: item.orderItemId, rating, content, images } });
      onDone(r.pending);
    } catch (err) {
      setError(message(err));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-3 space-y-3 rounded-lg bg-[#f8f8fa] p-4">
      <fieldset>
        <legend className="mb-1 text-[13px] font-semibold text-ink">별점</legend>
        <div className="flex gap-1">
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => setRating(n)}
              aria-label={`${n}점`}
              aria-pressed={rating === n}
              className="p-0.5"
            >
              <svg viewBox="0 0 20 20" className={`h-7 w-7 ${n <= rating ? "fill-brand" : "fill-line"}`} aria-hidden>
                <path d="M10 1.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L10 14.9l-5.2 2.8 1-5.9L1.5 7.7l5.9-.8z" />
              </svg>
            </button>
          ))}
        </div>
      </fieldset>

      <label className="block">
        <span className="mb-1 block text-[13px] font-semibold text-ink">후기</span>
        <textarea
          value={content}
          onChange={(e) => setContent(e.target.value)}
          rows={4}
          maxLength={1000}
          required
          placeholder="상품의 크기, 색감, 써 본 느낌 등을 10자 이상 적어 주세요."
          className="w-full rounded-lg border border-line bg-white p-3 text-[16px] leading-6 text-ink outline-none placeholder:text-[#aaa] focus:border-brand lg:text-[14px]"
        />
        <span className="block text-right text-[12px] text-[#999]">{content.trim().length}/1000</span>
      </label>

      <div>
        <span className="mb-1 block text-[13px] font-semibold text-ink">
          사진 <span className="font-normal text-[#999]">({images.length}/{MAX_PHOTOS})</span>
        </span>
        <div className="flex flex-wrap gap-2">
          {images.map((src) => (
            <div key={src} className="relative h-20 w-20 overflow-hidden rounded-lg bg-white">
              {/* eslint-disable-next-line @next/next/no-img-element -- 업로드 미리보기 */}
              <img src={thumbSrc(src)} alt="" className="h-full w-full object-cover" />
              <button
                type="button"
                onClick={() => setImages((prev) => prev.filter((x) => x !== src))}
                aria-label="사진 빼기"
                className="absolute right-1 top-1 grid h-5 w-5 place-items-center rounded-full bg-black/60 text-[12px] leading-none text-white"
              >
                ×
              </button>
            </div>
          ))}
          {images.length < MAX_PHOTOS && (
            <label className="grid h-20 w-20 cursor-pointer place-items-center rounded-lg border border-dashed border-[#bbb] bg-white text-[12px] text-sub">
              {uploading ? "올리는 중…" : "+ 사진"}
              <input
                ref={fileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                multiple
                disabled={uploading}
                onChange={(e) => addPhotos(e.target.files)}
                className="sr-only"
              />
            </label>
          )}
        </div>
      </div>

      {error && (
        <p role="alert" className="text-[13px] text-[#e5484d]">
          {error}
        </p>
      )}
      <button type="submit" disabled={busy || uploading} className={`${btn.primary} h-11 w-full`}>
        {busy ? "등록 중…" : "후기 등록"}
      </button>
    </form>
  );
}

/** 배송 완료 주문의 상품별 리뷰 쓰기 */
export function ReviewWriter({ items }: { items: ReviewableItem[] }) {
  const router = useRouter();
  const [open, setOpen] = useState<number | null>(null);
  const [done, setDone] = useState<number[]>([]);
  const [pending, setPending] = useState<number[]>([]);
  if (!items.length) return null;

  return (
    <section className="mt-8 rounded-xl border border-line p-5">
      <h2 className="text-[16px] font-bold text-ink">상품 후기</h2>
      <p className="mt-1 text-[13px] text-sub">받아 보신 상품은 어떠셨나요? 사진과 함께 남겨 주시면 다른 분들께 큰 도움이 돼요.</p>
      <ul className="mt-3 divide-y divide-line">
        {items.map((it) => {
          const written = it.reviewId !== null || done.includes(it.orderItemId);
          return (
            <li key={it.orderItemId} className="py-3">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0 text-[14px]">
                  <p className="truncate text-ink">{it.productName}</p>
                  {it.optionName && it.optionName !== "기본" && <p className="text-[12px] text-sub">옵션 {it.optionName}</p>}
                </div>
                {written ? (
                  <span className="shrink-0 text-[13px] text-[#18794e]">{pending.includes(it.orderItemId) ? "작성 완료 · 승인 후 공개" : "작성 완료"}</span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setOpen(open === it.orderItemId ? null : it.orderItemId)}
                    className="h-9 shrink-0 rounded-lg border border-ink px-3 text-[13px] font-semibold text-ink"
                  >
                    {open === it.orderItemId ? "닫기" : "리뷰 쓰기"}
                  </button>
                )}
              </div>
              {open === it.orderItemId && !written && (
                <ReviewForm
                  item={it}
                  onDone={(isPending) => {
                    setDone((d) => [...d, it.orderItemId]);
                    if (isPending) setPending((p) => [...p, it.orderItemId]);
                    setOpen(null);
                    router.refresh();
                  }}
                />
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
