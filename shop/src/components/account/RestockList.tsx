"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ApiError, api } from "@/lib/client/api";
import { thumbSrc } from "@/lib/image";

export type RestockItem = {
  id: number;
  productId: number;
  productName: string;
  optionName: string;
  imageUrl: string | null;
  contact: string;
  /** 신청한 날 (화면에 찍을 글자) */
  date: string;
  /** 상품이 내려가 더는 알릴 수 없는 신청 */
  gone: boolean;
};

/** 마이페이지 > 재입고 알림: 대기 중인 신청 목록과 취소 */
export function RestockList({ items }: { items: RestockItem[] }) {
  const router = useRouter();
  const [removed, setRemoved] = useState<number[]>([]);
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const shown = items.filter((i) => !removed.includes(i.id));

  async function cancel(id: number) {
    setError(null);
    setBusy(id);
    try {
      await api("/api/restock", { method: "DELETE", body: { id } });
      setRemoved((r) => [...r, id]);
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "잠시 후 다시 시도해 주세요.");
    } finally {
      setBusy(null);
    }
  }

  if (!shown.length) return <p className="border-y border-line py-16 text-center text-[14px] text-sub">신청한 재입고 알림이 없어요.</p>;

  return (
    <>
      {error && (
        <p role="alert" className="mb-3 text-[13px] text-[#e5484d]">
          {error}
        </p>
      )}
      <ul className="divide-y divide-line border-y border-line">
        {shown.map((i) => (
          <li key={i.id} className="flex items-center gap-3 py-4">
            <Link href={`/product/${i.productId}`} className="flex min-w-0 flex-1 items-center gap-3">
              {i.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- 업로드 때 미리 만든 작은 크기
                <img src={thumbSrc(i.imageUrl)} alt="" loading="lazy" className="h-16 w-16 shrink-0 rounded-lg border border-line object-cover" />
              ) : (
                <span className="h-16 w-16 shrink-0 rounded-lg border border-line bg-[#f4f4f5]" />
              )}
              <span className="min-w-0">
                <span className="block truncate text-[14px] font-semibold text-ink">{i.productName}</span>
                {i.optionName && <span className="block truncate text-[13px] text-sub">{i.optionName}</span>}
                <span className="mt-0.5 block truncate text-[12px] text-sub">{i.gone ? "판매가 끝난 상품입니다" : `${i.date} 신청 · ${i.contact}`}</span>
              </span>
            </Link>
            <button
              type="button"
              onClick={() => cancel(i.id)}
              disabled={busy !== null}
              aria-label={`${i.productName}${i.optionName ? ` ${i.optionName}` : ""} 알림 취소`}
              className="h-9 shrink-0 rounded-lg border border-line px-3 text-[13px] font-semibold text-ink hover:border-ink disabled:text-[#bbb]"
            >
              {busy === i.id ? "취소 중…" : "취소"}
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
