import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import ExchangeForm from "@/components/admin/ExchangeForm";
import { TableSkeleton } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/server/admin/auth";
import { exchangeCategories, getExchangeContext } from "@/lib/server/admin/exchange";

export const metadata: Metadata = { title: "교환 처리" };

/**
 * 교환 처리 창. 주문 상세의 [교환] 버튼이 연다 (넓은 화면은 새 창, 휴대폰은 같은 창): /admin/exchange/<주문번호>?items=1,2
 * 관리자 메뉴 없이 창 전체를 쓴다 (admin/(panel) 밖). 주문 메뉴의 '관리' 권한이 있어야 한다.
 */
export default function ExchangePage(props: PageProps<"/admin/exchange/[orderNo]">) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-[1200px] p-6">
          <TableSkeleton rows={8} />
        </div>
      }
    >
      <Body {...props} />
    </Suspense>
  );
}

async function Body({ params, searchParams }: PageProps<"/admin/exchange/[orderNo]">) {
  await requireAdmin("orders", "write");
  const [{ orderNo }, sp] = await Promise.all([params, searchParams]);
  const [ctx, categories] = await Promise.all([getExchangeContext(orderNo), exchangeCategories()]);
  if (!ctx) notFound();
  const raw = typeof sp.items === "string" ? sp.items : "";
  const preset = raw
    .split(",")
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0);
  return <ExchangeForm ctx={ctx} categories={categories} preset={preset} />;
}
