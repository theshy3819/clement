"use client";

// 쇼핑몰 화면을 불러오다 실패했을 때 (서버·DB 일시 장애 등). 헤더·푸터는 그대로 두고 본문 자리에만 보인다.
import Link from "next/link";
import { useEffect } from "react";
import { Container, btn } from "@/components/shop/ui";

export default function ShopError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error("[shop]", error);
  }, [error]);

  return (
    <Container size="narrow">
      <div role="alert" className="py-16 text-center">
        <h1 className="text-[18px] font-bold text-ink">화면을 불러오지 못했어요</h1>
        <p className="mt-2 text-[14px] leading-6 text-sub">
          잠시 뒤 다시 시도해 주세요. 주문이나 결제 중이었다면 다시 누르기 전에 주문 내역을 먼저 확인해 주세요.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button type="button" onClick={() => retry()} className={`${btn.primary} h-11 text-[14px]`}>
            다시 불러오기
          </button>
          <Link href="/" className={`${btn.outline} h-11 text-[14px]`}>
            홈으로
          </Link>
        </div>
      </div>
    </Container>
  );
}
