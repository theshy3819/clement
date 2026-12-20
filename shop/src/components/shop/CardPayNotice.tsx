"use client";

// [재결제] 주문 상세의 '카드 결제하기' 안내 (비회원 주문조회·마이페이지·주문 완료 화면 공용)
// - 버튼은 결제창을 바로 열지 않고 결제 화면(/order/pay/주문번호?retry=1)으로 보낸다.
//   그 화면이 소유자 확인 → 결제 여부 조회 → 품절 재확인을 거친 뒤에 결제창을 연다.
// - 결제창을 연 적이 있는 주문은 이 화면을 열 때 서버에 결제됐는지 한 번 묻는다.
//   결제창을 닫아 버린 뒤 결제된 주문이 자동 확인 주기를 기다리지 않고 바로 반영된다.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/client/api";
import { cardPayHref } from "@/lib/shop-types";
import { btn } from "./ui";

type Result = "paid" | "short" | "review" | "closed" | null;

const resultText: Record<Exclude<Result, null>, string> = {
  paid: "결제가 완료되었습니다.",
  short: "결제는 확인됐지만 그 사이 품절된 상품이 있습니다. 결제는 취소(환불)해 드리며 고객센터에서 연락드리겠습니다.",
  review: "결제는 확인됐지만 결제 내용을 한 번 더 확인하고 있습니다. 다시 결제하지 마시고 잠시 기다려 주세요.",
  closed: "취소된 주문입니다.",
};

export function CardPayNotice({ orderNo, check }: { orderNo: string; check: boolean }) {
  const router = useRouter();
  const [result, setResult] = useState<Result>(null);

  useEffect(() => {
    if (!check) return;
    let alive = true;
    api<{ state: string }>(`/api/orders/${encodeURIComponent(orderNo)}/pay`, { body: { action: "confirm" } })
      .then(({ state }) => {
        if (!alive || (state !== "paid" && state !== "short" && state !== "review" && state !== "closed")) return;
        setResult(state);
        router.refresh();
      })
      // 확인하지 못했으면 그대로 둔다. 버튼을 눌러도 결제 화면이 결제창을 열기 전에 다시 묻는다
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [check, orderNo, router]);

  if (result) {
    return (
      <p role="status" className={`rounded-xl px-5 py-4 text-[14px] font-semibold leading-6 ${result === "paid" ? "bg-brand-soft text-brand" : "bg-[#fff0f0] text-[#d93036]"}`}>
        {resultText[result]}
      </p>
    );
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-brand/30 bg-brand-soft px-5 py-4">
      <p className="text-[14px] font-semibold text-brand">아직 카드 결제가 끝나지 않았습니다.</p>
      <Link href={cardPayHref(orderNo)} prefetch={false} className={`${btn.brand} h-11 w-full text-[14px] sm:w-auto`}>
        카드 결제하기
      </Link>
    </div>
  );
}
