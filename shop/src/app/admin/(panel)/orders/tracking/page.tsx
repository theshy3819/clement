import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { TrackingImport } from "@/components/admin/TrackingImport";
import { Card, PageHeader, TableSkeleton } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/server/admin/auth";

export const metadata: Metadata = { title: "송장 일괄 등록" };

export default function TrackingPage() {
  return (
    <>
      <Link href="/admin/orders" className="mb-4 inline-block text-[13px] text-sub hover:text-ink">
        ← 주문 목록
      </Link>
      <PageHeader title="송장 일괄 등록" desc="여러 주문의 송장번호를 파일 하나로 입력하고 한 번에 출고 처리합니다." />
      <Suspense fallback={<TableSkeleton rows={4} />}>
        <Body />
      </Suspense>
    </>
  );
}

async function Body() {
  await requireAdmin("orders", "write");
  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
      <TrackingImport />
      <Card title="사용 방법">
        <ol className="list-decimal space-y-2 pl-4 text-[13px] leading-6 text-ink">
          <li>
            <Link href="/admin/orders/ready" className="font-semibold text-brand hover:underline">
              배송 준비중
            </Link>{" "}
            목록에서 <b>엑셀 내려받기</b>를 누릅니다.
          </li>
          <li>
            파일의 <b>택배사</b>, <b>송장번호</b> 칸을 채웁니다. 상품이 여러 줄인 주문은 한 줄만 채워도 주문 전체가 그 송장으로 나갑니다.
          </li>
          <li>
            상품이 따로 나가면 줄마다 다른 송장번호를 넣으세요. 이때 <b>주문상품번호</b> 칸은 지우지 마세요. 상품 하나만 먼저 보낼 때는 배송 준비중 화면에서 그 상품을 체크해 출고하는 편이 쉽습니다.
          </li>
          <li>
            엑셀에서 <b>CSV UTF-8</b> 또는 <b>CSV(쉼표로 분리)</b> 형식으로 저장해 올립니다.
          </li>
          <li>입금·준비 상태 주문만 출고(배송중) 처리되고, 송장이 빈 줄은 건너뜁니다. 이미 나간 상품 줄은 그대로 두어도 다시 출고되지 않습니다.</li>
        </ol>
        <p className="mt-4 rounded-lg bg-[#f8f8fa] px-3 py-2 text-[12px] leading-5 text-sub">
          택배사는 CJ대한통운·한진택배·롯데택배·우체국택배·로젠택배·경동택배 이름 그대로, 또는 &apos;CJ&apos;, &apos;한진&apos; 처럼 줄여 써도 됩니다. 머리줄 없이 [주문번호, 택배사, 송장번호] 세 칸만 있는 파일도 읽습니다.
        </p>
      </Card>
    </div>
  );
}
