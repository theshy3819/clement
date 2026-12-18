"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { btn } from "@/components/shop/ui";
import { api } from "@/lib/client/api";
import { message, uploadPhoto } from "./ReviewWriter";
import { thumbSrc } from "@/lib/image";

const MAX_PHOTOS = 5;
const field = "w-full rounded-lg border border-line bg-white px-3 text-[16px] text-ink outline-none focus:border-brand lg:text-[14px]";

/** 1:1 문의 쓰기 (문의 종류·주문번호·제목·내용·사진) */
export function InquiryWriter({ types, orders }: { types: readonly string[]; orders: { orderNo: string; label: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [type, setType] = useState(types[0]);
  const [orderNo, setOrderNo] = useState("");
  const [title, setTitle] = useState("");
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
      await api("/api/me/inquiries", { body: { type, orderNo, title, content, images } });
      setOpen(false);
      setTitle("");
      setContent("");
      setImages([]);
      setOrderNo("");
      router.refresh();
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className={`${btn.primary} h-11 w-full`}>
        1:1 문의하기
      </button>
    );

  return (
    <form onSubmit={submit} className="space-y-3 rounded-xl bg-[#f8f8fa] p-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1 block text-[13px] font-semibold text-ink">문의 종류</span>
          <select value={type} onChange={(e) => setType(e.target.value)} className={`${field} h-11`}>
            {types.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-[13px] font-semibold text-ink">
            관련 주문 <span className="font-normal text-[#999]">(선택)</span>
          </span>
          <select value={orderNo} onChange={(e) => setOrderNo(e.target.value)} className={`${field} h-11`}>
            <option value="">선택 안 함</option>
            {orders.map((o) => (
              <option key={o.orderNo} value={o.orderNo}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="block">
        <span className="mb-1 block text-[13px] font-semibold text-ink">제목</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} required className={`${field} h-11`} />
      </label>
      <label className="block">
        <span className="mb-1 block text-[13px] font-semibold text-ink">내용</span>
        <textarea value={content} onChange={(e) => setContent(e.target.value)} rows={6} maxLength={3000} required className={`${field} py-3 leading-6`} />
        <span className="block text-right text-[12px] text-[#999]">{content.trim().length}/3000</span>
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
              <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple disabled={uploading} onChange={(e) => addPhotos(e.target.files)} className="sr-only" />
            </label>
          )}
        </div>
      </div>
      {error && (
        <p role="alert" className="text-[13px] text-[#e5484d]">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <button type="button" onClick={() => setOpen(false)} className={`${btn.outline} h-11 flex-1`}>
          취소
        </button>
        <button type="submit" disabled={busy || uploading} className={`${btn.primary} h-11 flex-[2]`}>
          {busy ? "등록 중…" : "문의 등록"}
        </button>
      </div>
    </form>
  );
}
