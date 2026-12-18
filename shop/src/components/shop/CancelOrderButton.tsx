"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, ApiError, notifyCartChanged } from "@/lib/client/api";
import { btn } from "./ui";

/**
 * 결제(입금) 전 주문 취소: 주문을 취소하고 상품을 장바구니로 되돌린 뒤 장바구니로 간다.
 * 한 번 누르면 그 자리에서 다시 묻고, 한 번 더 눌러야 취소된다 (브라우저 확인창을 쓰지 않는다)
 */
export function CancelOrderButton({ orderNo }: { orderNo: string }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const keepRef = useRef<HTMLButtonElement>(null);
  const openRef = useRef<HTMLButtonElement>(null);
  const wasAsking = useRef(false);

  // 물어볼 때는 '그대로 두기'로, 닫으면 처음 버튼으로 포커스를 옮긴다 (키보드·화면 읽기 프로그램)
  useEffect(() => {
    if (asking) keepRef.current?.focus();
    else if (wasAsking.current) openRef.current?.focus();
    wasAsking.current = asking;
  }, [asking]);

  async function cancel() {
    setBusy(true);
    setMessage(null);
    try {
      await api(`/api/orders/${encodeURIComponent(orderNo)}/pay`, { body: { action: "cancel" } });
      notifyCartChanged();
      router.replace("/cart");
    } catch (e) {
      setMessage(e instanceof ApiError ? e.message : "주문을 취소하지 못했습니다.");
      setBusy(false);
      setAsking(false);
    }
  }

  return (
    <div>
      {asking ? (
        <div
          role="group"
          aria-label="주문 취소 확인"
          className="rounded-lg border border-line p-4"
          onKeyDown={(e) => {
            if (e.key === "Escape" && !busy) setAsking(false);
          }}
        >
          <p className="text-[14px] font-semibold text-ink">주문을 취소할까요?</p>
          <p className="mt-1 text-[13px] text-sub">담았던 상품은 장바구니로 돌아갑니다.</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button ref={keepRef} type="button" disabled={busy} onClick={() => setAsking(false)} className={`${btn.outline} h-11 w-full text-[14px]`}>
              그대로 두기
            </button>
            <button type="button" disabled={busy} onClick={cancel} className={`${btn.primary} h-11 w-full text-[14px]`}>
              {busy ? "취소하는 중…" : "주문 취소"}
            </button>
          </div>
        </div>
      ) : (
        <button
          ref={openRef}
          type="button"
          onClick={() => {
            setMessage(null);
            setAsking(true);
          }}
          className={`${btn.outline} w-full`}
        >
          주문 취소하고 장바구니로
        </button>
      )}
      {message && (
        <p role="alert" className="mt-2 text-[13px] text-[#d93036]">
          {message}
        </p>
      )}
    </div>
  );
}
