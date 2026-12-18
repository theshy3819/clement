import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { adminBtn, OrderStatusBadge, PageHeader, TableSkeleton } from "@/components/admin/ui";
import { won } from "@/lib/format";
import { requireAdmin } from "@/lib/server/admin/auth";
import { salesDay, type DayOrderRow } from "@/lib/server/admin/stats";
import { paymentMethodLabel, type OrderStatus, type PaymentMethod } from "@/lib/shop-types";

export const metadata: Metadata = { title: "일일 매출" };

export default function StatsDayPage(props: PageProps<"/admin/stats/day">) {
  return (
    <>
      <PageHeader
        title="일일 매출"
        desc="그날 들어온 주문을 매출현황과 같은 계산으로 한 줄씩 보여 줍니다. 취소·입금대기 주문은 흐리게 표시하고 합계에서 뺍니다."
        action={
          <Link href="/admin/stats" className={adminBtn.outline}>
            매출현황으로
          </Link>
        }
      />
      <Suspense fallback={<TableSkeleton />}>
        <Body {...props} />
      </Suspense>
    </>
  );
}

const CLS: Record<DayOrderRow["cls"], { label: string; tone: string }> = {
  ok: { label: "결제완료", tone: "text-[#18794e]" },
  wait: { label: "입금대기", tone: "text-[#b25e00]" },
  refund: { label: "결제 후 취소", tone: "text-[#d93036]" },
  drop: { label: "미결제 취소", tone: "text-sub" },
};

const n = (v: number) => v.toLocaleString("ko-KR");
const Zero = () => <span className="text-[#bbb]">0</span>;
const time = (d: Date) => d.toLocaleTimeString("ko-KR", { timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit", hour12: false });

async function Body({ searchParams }: PageProps<"/admin/stats/day">) {
  await requireAdmin("stats");
  const sp = await searchParams;
  const raw = Array.isArray(sp.date) ? sp.date[0] : sp.date;
  const { date, prevDate, nextDate, rows, cell } = await salesDay(raw);
  const weekday = ["일", "월", "화", "수", "목", "금", "토"][new Date(`${date}T00:00:00Z`).getUTCDay()];
  const th = "px-3 py-2.5 font-semibold whitespace-nowrap";
  const td = "px-3 py-2 whitespace-nowrap";
  /** 결제완료 주문에서 빠진 금액 (부분취소 + 미수금·추가 환불) / 취소 주문은 주문금액 전부 */
  const cutOf = (r: DayOrderRow) => (r.cls === "ok" ? r.ordered - r.net : r.cls === "wait" ? 0 : r.ordered);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Link href={`/admin/stats/day?date=${prevDate}`} className={adminBtn.small}>
          ← 전날
        </Link>
        <b className="px-1 text-[15px] text-ink">
          {date} ({weekday})
        </b>
        {nextDate && (
          <Link href={`/admin/stats/day?date=${nextDate}`} className={adminBtn.small}>
            다음 날 →
          </Link>
        )}
        <Link href={`/admin/orders/list?from=${date}&to=${date}`} className={`${adminBtn.small} ml-auto`}>
          주문 상세목록에서 보기
        </Link>
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 rounded-[10px] bg-[#f2f2f4] px-4 py-2.5 text-[13px] text-ink">
        <span>
          순매출 <b className="tabular-nums">{won(cell.net)}</b>
        </span>
        <span>
          결제 <b className="tabular-nums">{n(cell.cnt)}건</b>
        </span>
        <span>
          입금대기 <b className="tabular-nums">{n(cell.waitCnt)}건</b> ({won(cell.waitAmt)})
        </span>
        <span>
          결제 후 취소 <b className="tabular-nums">{n(cell.refundCnt)}건</b> ({won(cell.refundAmt)})
        </span>
        <span>
          미결제 취소 <b className="tabular-nums">{n(cell.dropCnt)}건</b>
        </span>
      </div>

      <section className="rounded-xl border border-line bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] text-[13px]">
            <thead className="border-b border-line bg-[#fafafa] text-right text-[12px] text-sub">
              <tr>
                <th className={`${th} text-left`}>주문번호</th>
                <th className={`${th} text-left`}>시각</th>
                <th className={`${th} text-left`}>주문자</th>
                <th className={`${th} text-left`}>구분</th>
                <th className={`${th} text-left`}>결제수단</th>
                <th className={th}>주문금액</th>
                <th className={th}>쿠폰할인</th>
                <th className={th}>취소·차감</th>
                <th className={th}>적립금 결제</th>
                <th className={`${th} text-ink`}>순매출</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line text-right tabular-nums text-ink">
              {rows.map((r) => {
                const off = r.cls !== "ok";
                const cut = cutOf(r);
                return (
                  <tr key={r.orderNo} className="hover:bg-[#fafafa]" title={off ? `${CLS[r.cls].label} - 합계 제외` : undefined}>
                    <td className={`${td} text-left`}>
                      <Link href={`/admin/orders/${r.orderNo}`} className="font-mono text-[12px] text-brand hover:underline">
                        {r.orderNo}
                      </Link>
                    </td>
                    <td className={`${td} text-left text-sub`}>{time(r.createdAt)}</td>
                    <td className={`${td} text-left`}>
                      {r.ordererName}
                      {r.customerId == null && <span className="ml-1 text-[12px] text-sub">(비회원)</span>}
                    </td>
                    <td className={`${td} text-left`}>
                      <span className={`mr-1.5 text-[12px] font-bold ${CLS[r.cls].tone}`}>{CLS[r.cls].label}</span>
                      <OrderStatusBadge status={r.status as OrderStatus} />
                    </td>
                    <td className={`${td} text-left`}>{paymentMethodLabel[r.paymentMethod as PaymentMethod] ?? r.paymentMethod}</td>
                    <td className={`${td} ${off ? "text-[#aaa]" : ""}`}>{n(r.gross)}</td>
                    <td className={`${td} ${off ? "text-[#aaa]" : ""}`}>{r.coupon ? `−${n(r.coupon)}` : <Zero />}</td>
                    <td className={td}>{cut ? <span className="text-[#d93036]">−{n(cut)}</span> : <Zero />}</td>
                    <td className={`${td} ${off ? "text-[#aaa]" : ""}`}>{r.points ? n(r.points) : <Zero />}</td>
                    <td className={`${td} font-semibold`}>{r.net ? n(r.net) : <Zero />}</td>
                  </tr>
                );
              })}
            </tbody>
            {rows.length > 0 && (
              <tfoot className="border-t-2 border-line bg-[#fafafa] text-right font-bold tabular-nums text-ink">
                <tr>
                  <td className={`${td} text-left`} colSpan={5}>
                    합계 (결제완료 {n(cell.cnt)}건)
                  </td>
                  <td className={td}>{n(cell.gross)}</td>
                  <td className={td}>{cell.coupon ? `−${n(cell.coupon)}` : 0}</td>
                  <td className={td}>{cell.partCancel + cell.short ? `−${n(cell.partCancel + cell.short)}` : 0}</td>
                  <td className={td}>{n(cell.points)}</td>
                  <td className={td}>{n(cell.net)}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
        {rows.length === 0 && <p className="py-12 text-center text-[13px] text-sub">이 날 들어온 주문이 없습니다.</p>}
        <p className="border-t border-line px-5 py-3 text-[12px] leading-[1.7] text-sub">
          · 순매출 = 주문금액(상품 + 배송비) − 쿠폰할인 − 취소·차감. 합계는 결제완료 주문만 더합니다.
          <br />· 결제완료 주문의 <b>취소·차감</b>은 부분취소(취소·반품·품절 상품)와 미수금·추가 환불입니다. 취소된 주문은 주문금액 전부가 빠집니다.
        </p>
      </section>
    </div>
  );
}
