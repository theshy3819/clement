"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, ApiError } from "@/lib/client/api";

/** 상품 상세의 보관함(찜) 버튼. 회원만 담을 수 있어, 로그인하지 않았으면 로그인 화면으로 보낸다 */
export function WishButton({ productId }: { productId: string | number }) {
  const router = useRouter();
  const [wished, setWished] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    api<{ wished: boolean }>(`/api/wishlist?productId=${productId}`)
      .then((r) => alive && setWished(r.wished))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [productId]);

  async function toggle() {
    setBusy(true);
    try {
      const r = await api<{ wished: boolean }>("/api/wishlist", { body: { productId: Number(productId) } });
      setWished(r.wished);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) router.push(`/login?next=${encodeURIComponent(`/product/${productId}`)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      onClick={toggle}
      disabled={busy}
      aria-pressed={wished}
      aria-label={wished ? "보관함에서 빼기" : "보관함에 담기"}
      title={wished ? "보관함에서 빼기" : "보관함에 담기"}
      className={`grid h-10 w-10 shrink-0 place-items-center rounded-full border transition-colors ${wished ? "border-brand text-brand" : "border-line text-sub hover:border-ink hover:text-ink"}`}
    >
      <svg width="20" height="20" viewBox="0 0 24 24" fill={wished ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden>
        <path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 8.8 6c1.3 0 2.5.6 3.2 1.6C12.7 6.6 13.9 6 15.2 6a4.3 4.3 0 0 1 4.3 4.3c0 5.6-7.5 10.2-7.5 10.2Z" />
      </svg>
    </button>
  );
}