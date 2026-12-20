"use client";

// 주문 화면을 불러오다 실패했을 때 (DB 연결 끊김 등). 목록·상세·출력 화면이 같이 쓴다.
import Link from "next/link";
import { useEffect } from "react";
import { adminBtn } from "@/components/admin/ui";

export default function OrdersError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error("[admin/orders]", error);
  }, [error]);
  const digest = error instanceof Error ? (error as Error & { digest?: string }).digest : undefined;

  return (
    <div role="alert" className="rounded-xl border border-[#f3c4c6] bg-[#fff8f8] px-5 py-8 text-center">
      <h2 className="text-[16px] font-bold text-ink">주문 정보를 불러오지 못했습니다</h2>
      <p className="mt-1.5 text-[13px] leading-6 text-sub">
        잠시 뒤 다시 시도해 주세요. 방금 누른 처리가 있었다면 다시 불러온 뒤 주문 상태를 먼저 확인하세요.
        {digest && <span className="mt-1 block font-mono text-[12px]">오류 번호 {digest}</span>}
      </p>
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        <button type="button" onClick={() => retry()} className={adminBtn.primary}>
          다시 불러오기
        </button>
        <Link href="/admin/orders" className={adminBtn.outline}>
          전체 주문 조회
        </Link>
      </div>
    </div>
  );
}
