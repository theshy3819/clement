import type { Metadata } from "next";
import { Suspense } from "react";
import { adminBtn, adminInput, Card, PageHeader, TableSkeleton } from "@/components/admin/ui";
import { ITEM_STATUSES } from "@/lib/db/schema";
import { adminStatusLabel, PAYMENT_METHODS, paymentMethodLabel } from "@/lib/shop-types";
import { requireAdmin } from "@/lib/server/admin/auth";
import { EXPORT_MAX_ORDERS } from "@/lib/server/admin/order-files";
import { ORDER_SEARCH_FIELDS, ORDER_TABS } from "@/lib/server/admin/orders";

export const metadata: Metadata = { title: "주문내역 출력" };

/** 한국 시간 기준 YYYY-MM-DD */
const kstDay = (d: Date) => new Date(d.getTime() + 9 * 3600_000).toISOString().slice(0, 10);

/** 기간·주문 단계·상품 상태·결제수단을 골라 주문 내역을 파일로 받는다 */
export default function OrderPrintPage() {
  return (
    <>
      <PageHeader
        title="주문내역 출력"
        desc="조건을 골라 주문 내역을 엑셀에서 열 수 있는 CSV 파일로 받습니다. 상품 한 줄당 한 행이며, 개인정보가 담긴 파일이라 누가 언제 받았는지 기록됩니다."
      />
      <Suspense fallback={<TableSkeleton rows={4} />}>
        <Body />
      </Suspense>
    </>
  );
}

async function Body() {
  await requireAdmin("orders");
  const today = kstDay(new Date());
  const monthStart = `${today.slice(0, 8)}01`;
  const label = "mb-1.5 block text-[13px] font-semibold text-ink";
  return (
    <Card className="max-w-[720px]">
      {/* 파일을 내려받는 주소라 일반 form 으로 보낸다 (화면 이동 없음) */}
      <form action="/api/admin/orders/export" method="get" className="grid gap-4 md:grid-cols-2">
        <label>
          <span className={label}>주문일 시작</span>
          <input type="date" name="from" defaultValue={monthStart} max={today} required className={adminInput} />
        </label>
        <label>
          <span className={label}>주문일 끝</span>
          <input type="date" name="to" defaultValue={today} required className={adminInput} />
        </label>
        <label>
          <span className={label}>주문 단계</span>
          <select name="tab" defaultValue="all" className={adminInput}>
            {ORDER_TABS.map((t) => (
              <option key={t.key} value={t.key}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className={label}>상품 상태</span>
          <select name="item" defaultValue="" className={adminInput}>
            <option value="">전체</option>
            {ITEM_STATUSES.map((s) => (
              <option key={s} value={s}>
                {adminStatusLabel[s]}만
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className={label}>결제수단</span>
          <select name="method" defaultValue="" className={adminInput}>
            <option value="">전체</option>
            {PAYMENT_METHODS.map((m) => (
              <option key={m} value={m}>
                {paymentMethodLabel[m]}
              </option>
            ))}
          </select>
        </label>
        <div>
          <label htmlFor="print-q" className={label}>
            검색어 (선택)
          </label>
          <div className="flex gap-1.5">
            <select name="field" defaultValue="" aria-label="검색 대상" className={`${adminInput} w-auto max-w-[130px]`}>
              <option value="">전체</option>
              {ORDER_SEARCH_FIELDS.map((f) => (
                <option key={f.key} value={f.key}>
                  {f.label}
                </option>
              ))}
            </select>
            <input id="print-q" name="q" type="search" placeholder="주문번호, 이름, 휴대폰" className={`${adminInput} min-w-0 flex-1`} />
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 md:col-span-2">
          <p className="text-[12px] leading-5 text-sub">
            한 번에 {EXPORT_MAX_ORDERS.toLocaleString()}건까지 받을 수 있습니다. 더 많으면 기간을 나눠 받으세요.
            <br />
            &lsquo;택배사&rsquo;·&lsquo;송장번호&rsquo; 칸을 채워 [송장 일괄 등록]에 올리면 한꺼번에 출고할 수 있습니다.
          </p>
          <button className={adminBtn.primary}>엑셀(CSV) 내려받기</button>
        </div>
      </form>
    </Card>
  );
}
