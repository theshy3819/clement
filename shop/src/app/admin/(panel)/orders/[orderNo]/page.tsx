import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import CancelWithdrawButton from "@/components/admin/CancelWithdrawButton";
import { AddressForm, MemoBox, OrderItemsPanel, PayIssueButtons, ReceiptForm, RefundDoneButton } from "@/components/admin/OrderActions";
import { PaymentRequestPanel } from "@/components/admin/PaymentRequestPanel";
import { RefundPanel } from "@/components/admin/RefundPanel";
import { Card, fmtDate, fmtPhone, OrderStatusBadge, TableSkeleton } from "@/components/admin/ui";
import { minusWon, won } from "@/lib/format";
import { can } from "@/lib/admin-permissions";
import { pointRateText } from "@/lib/grade-calc";
import { adminStatusLabel, paymentMethodLabel, type PaymentMethod } from "@/lib/shop-types";
import { requireAdmin } from "@/lib/server/admin/auth";
import { getAdminOrder } from "@/lib/server/admin/orders";
import { openClaimsOfOrder } from "@/lib/server/claims";
import { claimAdminStatusLabel, claimTypeLabel } from "@/lib/claims";
import { isPaidOrder, listPaymentRequests } from "@/lib/server/payment-requests";
import { listOrderPayments } from "@/lib/server/payments/service";
import { CARRIERS, getSettings } from "@/lib/server/settings";
import { shipmentsOf } from "@/lib/server/shipments";
import type { OrderExchangeRecord } from "@/lib/server/admin/exchange";

export const metadata: Metadata = { title: "주문 상세" };

/** 결제 기록의 상태 (결제사 값 그대로 저장한다) */
const PAYMENT_STATUS_LABEL: Record<string, string> = { READY: "결제 대기", IN_PROGRESS: "결제 중", WAITING_FOR_DEPOSIT: "입금 대기", DONE: "결제 완료", PARTIAL_CANCELED: "부분 환불", CANCELED: "전액 환불", ABORTED: "결제 실패", EXPIRED: "기한 만료" };

export default function AdminOrderPage(props: PageProps<"/admin/orders/[orderNo]">) {
  return (
    <>
      <Link href="/admin/orders" className="mb-4 inline-block text-[13px] text-sub hover:text-ink">
        ← 주문 목록
      </Link>
      <Suspense fallback={<TableSkeleton rows={6} />}>
        <OrderDetail {...props} />
      </Suspense>
    </>
  );
}

const actionLabel: Record<string, string> = {
  "order.items": "상품 상태 변경",
  "order.receipt": "결제상세 저장",
  "order.memo": "상점메모 수정",
  "order.address": "주문자·배송지 수정",
  "order.refund_done": "환불 완료 표시",
  "order.pay_issue": "결제 확인 필요 정리",
  "order.cancel_withdraw": "취소 철회",
  "order.option_change": "옵션 변경",
  "order.exchange": "교환 접수",
  "order.exchange.stock_override": "재고 부족 확인 후 교환 접수",
  "order.payment_request": "추가 결제 요청 보냄",
  "order.payment_request_cancel": "추가 결제 요청 취소",
};
const actorLabel: Record<string, string> = { customer: "고객", system: "자동" };

async function OrderDetail({ params }: PageProps<"/admin/orders/[orderNo]">) {
  const admin = await requireAdmin("orders");
  const [order, settings] = await Promise.all([getAdminOrder((await params).orderNo), getSettings()]);
  if (!order) notFound();
  const canWrite = can(admin, "orders", "write");
  const a = order.amounts;
  const account = ((order.bankAccount ?? {}) as { account?: string }).account;
  // 운송장별 출고 묶음. 상품이 따로 나간 주문은 여러 개 (부분 출고)
  const { shipments, partial } = shipmentsOf(order, order.items);
  const split = shipments.length > 1 || partial;
  const carriers = CARRIERS.map((c) => c.name);
  // 결제사로 받은 결제 (환불을 결제사에 요청하는 결제). 직접 받은 결제의 환불액은 아래 결제상세 칸에서 적는다
  const pgPayments = (await listOrderPayments(order.id)).filter((p) => !p.manual);
  // 결제사로 받지 않고 직접 받은 금액 (무통장 입금·관리자가 적은 받은 금액). 카드와 섞인 주문(추가 결제 등)은 이 금액만큼만 환불액을 손으로 적는다
  const directReceived = Math.max(0, order.receiptPrice - pgPayments.filter((p) => p.applied).reduce((s, p) => s + p.amount, 0));
  // 추가 결제 요청: 결제를 마친 주문에 미수금이 있을 때 보낼 수 있다. 보낸 내역이 있으면 계속 보여 준다
  const paymentRequests = await listPaymentRequests(order.id);
  const canRequestPayment = isPaidOrder(order) && a.misu > 0 && !order.refundNeeded && !order.payIssue;
  // 고객이 낸 취소·반품·교환 신청 중 아직 끝나지 않은 것. 신청이 있어도 여기서 상품 상태를 바꿀 수 있다
  const openClaims = await openClaimsOfOrder(order.id);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="font-mono text-[20px] font-bold tracking-tight text-ink sm:text-[22px]">{order.orderNo}</h1>
        <OrderStatusBadge status={order.status} />
        <span className="text-[13px] text-sub">{paymentMethodLabel[order.paymentMethod as PaymentMethod] ?? order.paymentMethod}</span>
        {partial && <span className="rounded-full bg-[#e9f8ef] px-2.5 py-0.5 text-[12px] font-bold text-[#18794e]">부분 출고</span>}
        <span className="text-[13px] text-sub">주문 {fmtDate(order.createdAt)}</span>
        {order.status === "cancelled" && order.cancelledAt && <span className="text-[13px] text-sub">취소 {fmtDate(order.cancelledAt)}</span>}
        {order.status === "cancelled" && canWrite && <CancelWithdrawButton orderNo={order.orderNo} />}
      </div>

      {openClaims.length > 0 && (
        <div className="rounded-xl border border-[#f1dfb5] bg-[#fff9e9] px-5 py-3 text-[13px] leading-6 text-[#8a5a00]">
          <p className="font-semibold">고객이 낸 신청이 있습니다</p>
          <ul className="mt-0.5">
            {openClaims.map((c) => (
              <li key={c.id}>
                <Link href={`/admin/claims?id=${c.id}`} className="font-semibold underline underline-offset-2">
                  {claimTypeLabel[c.type]} 신청 #{c.id}
                </Link>{" "}
                · {claimAdminStatusLabel[c.status]} · {fmtDate(c.createdAt)}
              </li>
            ))}
          </ul>
        </div>
      )}

      {order.refundNeeded && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[#f3c4c6] bg-[#fff8f8] px-5 py-3 text-[13px] text-[#d93036]">
          <span className="min-w-0 flex-1">
            ⚠ 카드 결제는 승인됐지만 재고가 없어 입금 처리하지 못했습니다.{" "}
            {pgPayments.length > 0 ? "결제상세의 ‘환불’로 결제를 취소한 뒤" : "PG(카드사)에서 결제를 취소한 뒤"} &lsquo;환불 완료 표시&rsquo;를 누르면 주문도 함께 취소됩니다. 재고가 다시
            들어와 그대로 보내려면 입금전 목록에서 &lsquo;입금&rsquo; 처리하세요.
          </span>
          {canWrite && <RefundDoneButton orderNo={order.orderNo} />}
        </div>
      )}

      {order.payIssue && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[#f3c4c6] bg-[#fff8f8] px-5 py-3 text-[13px] text-[#d93036]">
          <span className="min-w-0 flex-1">
            ⚠ 결제 확인 필요: {order.payIssue}. 자동 입금·자동 취소를 멈췄습니다. PG 관리자에서 이 주문번호의 실제 승인 금액과 건수를 확인한 뒤 정리하세요.
          </span>
          {canWrite && <PayIssueButtons orderNo={order.orderNo} pending={order.status === "pending_payment"} />}
        </div>
      )}

      <div className="grid gap-5 2xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0 space-y-5">
          <Card title="주문 상품">
            <OrderItemsPanel
              orderNo={order.orderNo}
              orderStatus={order.status}
              canWrite={canWrite}
              carriers={carriers}
              defaultCarrier={settings.shipping.defaultCarrier}
              orderTracked={!!order.carrier && !!order.trackingNo}
              items={order.items.map((i) => ({ ...i, stock: i.stock ?? null, available: Number(i.available ?? 0) }))}
            />
          </Card>

          {order.exchanges.length > 0 && (
            <Card title={`교환 내역 (${order.exchanges.length})`}>
              <ExchangeList rows={order.exchanges} />
            </Card>
          )}

          <Card title="금액">
            <dl className="grid gap-x-8 gap-y-1.5 text-[13px] md:grid-cols-2">
              <Row k="주문 당시 결제금액" v={won(order.total)} />
              <Row k="정상 상품" v={won(a.itemsPrice)} />
              {/* 등급 할인은 상품 단가에 이미 들어 있다 (정상 상품 금액 = 할인 뒤). 주문 당시 합계만 따로 보여 준다 */}
              {order.gradeDiscount > 0 && <Row k="등급 할인 (단가에 반영)" v={minusWon(order.gradeDiscount)} />}
              {order.pointRateBp > 0 && <Row k="구매 적립률" v={`${pointRateText(order.pointRateBp)} (배송완료 때 적립)`} />}
              <Row k="배송비" v={`${won(a.shippingNow)}${a.shippingProductExtra ? ` (상품 개별 배송비 ${won(a.shippingProductExtra)})` : ""}${order.remoteFee ? ` (도서산간 ${won(order.remoteFee)})` : ""}`} />
              {a.extraFee > 0 && <Row k="교환 배송비" v={won(a.extraFee)} />}
              <Row k="쿠폰 할인" v={minusWon(a.couponNow)} />
              <Row k="적립금 사용" v={`${minusWon(order.pointsUsed)}${a.pointsReturned ? ` (반환 ${won(a.pointsReturned)})` : ""}`} />
              <Row k="취소 상품" v={won(a.cancelPrice)} />
              <Row k="받은 금액" v={won(order.receiptPrice)} />
              <Row k="환불액" v={won(order.refundPrice)} />
            </dl>
            <p className="mt-3 flex justify-between border-t border-line pt-3 text-[15px] font-bold">
              <span className="text-ink">미수금</span>
              <span className={a.misu > 0 ? "text-[#b25e00]" : a.misu < 0 ? "text-[#d93036]" : "text-ink"}>
                {won(a.misu)}
                {a.misu < 0 && <span className="ml-1 text-[12px] font-normal">(돌려줄 금액)</span>}
              </span>
            </p>
          </Card>

          <Card title="주문자 · 배송지">
            <AddressForm
              orderNo={order.orderNo}
              canWrite={canWrite}
              initial={{
                ordererName: order.ordererName,
                ordererPhone: fmtPhone(order.ordererPhone),
                ordererEmail: order.ordererEmail ?? "",
                recipientName: order.recipientName,
                recipientPhone: fmtPhone(order.recipientPhone),
                zipcode: order.zipcode,
                address1: order.address1,
                address2: order.address2,
                deliveryMemo: order.deliveryMemo,
                customsCode: order.customsCode,
              }}
            />
          </Card>

          <Card title="상태 이력">
            <ol className="space-y-2.5 text-[12px]">
              {order.history.map((h, i) => (
                <li key={i} className="flex justify-between gap-2">
                  <span className="text-ink">
                    {h.from && h.from !== h.to ? `${adminStatusLabel[h.from]} → ` : ""}
                    <b>{adminStatusLabel[h.to]}</b>
                    <span className="text-sub"> · {h.actor === "admin" ? (h.adminName ?? "관리자") : actorLabel[h.actor]}</span>
                    {h.note && <span className="block text-sub">{h.note}</span>}
                  </span>
                  <span className="shrink-0 text-sub">{fmtDate(h.createdAt)}</span>
                </li>
              ))}
            </ol>
            {order.logs.length > 0 && (
              <ul className="mt-4 space-y-2 border-t border-line pt-4 text-[12px]">
                {order.logs.map((l, i) => (
                  <li key={i} className="flex justify-between gap-2">
                    <span className="text-ink">
                      {actionLabel[l.action] ?? l.action} <span className="text-sub">· {l.adminName ?? "삭제된 계정"}</span>
                    </span>
                    <span className="shrink-0 text-sub">{fmtDate(l.createdAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-5">
          <Card title="결제상세">
            <dl className="mb-4 space-y-1.5 border-b border-line pb-4 text-[13px]">
              <Row k="결제수단" v={paymentMethodLabel[order.paymentMethod as PaymentMethod] ?? order.paymentMethod} />
              {order.paymentMethod === "bank" && <Row k="입금 계좌" v={account || "-"} />}
              {order.status === "pending_payment" && <Row k={order.paymentMethod === "bank" ? "입금기한" : "결제 기한"} v={fmtDate(order.expiresAt)} />}
              {order.payments.map((p) => (
                <Row key={p.id} k={p.provider === "mock" ? "데모 결제" : "결제 기록"} v={`${won(p.amount)} · ${PAYMENT_STATUS_LABEL[p.status] ?? p.status} · ${fmtDate(p.approvedAt)}`} />
              ))}
              {shipments.map((sh, n) => (
                <div key={`${sh.carrier}|${sh.trackingNo}`} className="flex gap-4">
                  <dt className="w-[88px] shrink-0 text-sub">{shipments.length > 1 ? `${n + 1}차 출고` : split ? "출고" : "배송조회"}</dt>
                  <dd className="min-w-0 [overflow-wrap:anywhere]">
                    {sh.trackUrl ? (
                      <a href={sh.trackUrl} target="_blank" rel="noreferrer" title="배송조회 (새 창)" className="text-brand underline">
                        {sh.carrier} {sh.trackingNo}
                      </a>
                    ) : (
                      <span className="text-ink">
                        {sh.carrier} {sh.trackingNo}
                      </span>
                    )}
                    {split && (
                      <span className="block text-[12px] text-sub">
                        {fmtDate(sh.shippedAt)} · {sh.delivered ? "배송완료" : "배송중"}
                        {sh.items.length > 0 && ` · ${sh.items.join(", ")}`}
                      </span>
                    )}
                  </dd>
                </div>
              ))}
              {partial && <Row k="남은 상품" v="아직 출고 전입니다. 주문 상품에서 골라 [배송]을 누르거나 배송 준비중 화면에서 출고하세요." />}
            </dl>
            <RefundPanel orderNo={order.orderNo} payments={pgPayments} canRefund={canWrite && admin.role === "owner"} />
            <ReceiptForm
              orderNo={order.orderNo}
              canWrite={canWrite}
              canRefund={admin.role === "owner" && (pgPayments.length === 0 || directReceived > 0)}
              refundLockNote={pgPayments.length > 0 && directReceived === 0 ? "위 환불 내역에서 처리" : undefined}
              split={split}
              misu={a.misu}
              bank={order.paymentMethod === "bank"}
              carriers={carriers}
              defaultCarrier={settings.shipping.defaultCarrier}
              initial={{
                depositorName: order.depositorName ?? "",
                receiptPrice: order.receiptPrice,
                paidAt: order.paidAt?.toISOString() ?? null,
                refundPrice: order.refundPrice,
                carrier: order.carrier ?? "",
                trackingNo: order.trackingNo ?? "",
                shippedAt: order.shippedAt?.toISOString() ?? null,
              }}
            />
            {pgPayments.length > 0 && directReceived > 0 && (
              <p className="mt-2 text-[12px] leading-5 text-sub">
                이 주문은 결제사 결제와 직접 받은 금액({won(directReceived)})이 섞여 있습니다. 결제사로 받은 결제는 위 &lsquo;환불&rsquo;에서 취소하고, 직접 받은 금액을 돌려준 경우에만 환불액 칸에 그만큼 더해 적으세요.
              </p>
            )}
          </Card>
          {(canRequestPayment || paymentRequests.length > 0) && (
            <Card title="추가 결제 요청">
              <PaymentRequestPanel orderNo={order.orderNo} canWrite={canWrite} misu={a.misu} canRequest={canRequestPayment} hasEmail={!!order.ordererEmail && !order.ordererEmail.endsWith("@invalid")} requests={paymentRequests} />
            </Card>
          )}
          <Card title="상점메모">
            <MemoBox orderNo={order.orderNo} memo={order.adminMemo} canWrite={canWrite} />
          </Card>
        </div>
      </div>
    </div>
  );
}

const Row = ({ k, v }: { k: string; v: string }) => (
  <div className="flex gap-4">
    <dt className="w-[88px] shrink-0 text-sub">{k}</dt>
    <dd className="min-w-0 break-words text-ink">{v}</dd>
  </div>
);

const modeLabel: Record<string, string> = { same: "동일상품", other: "다른 상품", mixed: "동일+다른 상품" };

const ExchangeLine = ({ l }: { l: { productName: string; optionName: string; quantity: number; unitPrice: number; carrier?: string | null; trackingNo?: string | null } }) => (
  <li className="[overflow-wrap:anywhere]">
    <span className="font-semibold">{l.productName}</span>
    {l.optionName && l.optionName !== "기본" && <span className="text-sub"> [{l.optionName}]</span>}
    <span className="block text-[12px] text-sub">
      {l.quantity}개 × {won(l.unitPrice)}
      {l.trackingNo && (
        <>
          {" "}
          · 나갔던 운송장 {l.carrier} <span className="font-mono">{l.trackingNo}</span>
        </>
      )}
    </span>
  </li>
);

/** 교환 내역: 접수마다 한 덩어리 (교환 전 → 교환 상품, 금액, 차액, 메모). 좁은 화면에서도 가로로 넘치지 않는다 */
function ExchangeList({ rows }: { rows: OrderExchangeRecord[] }) {
  return (
    <ul className="divide-y divide-line text-[13px] text-ink">
      {rows.map((e) => (
        <li key={e.id} className="space-y-3 py-4 first:pt-0 last:pb-0">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <p className="text-sub">
              {fmtDate(e.createdAt)} · {e.adminName ?? "삭제된 계정"} · {modeLabel[e.mode] ?? e.mode}
              {e.restock && " · 재고 복원"}
            </p>
            <p className="font-bold">
              {e.diff > 0 ? (
                <span className="text-[#b25e00]">추가 결제 {won(e.diff)}</span>
              ) : e.diff < 0 ? (
                <span className="text-[#d93036]">환불 {won(-e.diff)}</span>
              ) : (
                <span>차액 없음</span>
              )}
            </p>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <div>
              <p className="mb-1 text-[12px] font-semibold text-sub">교환 전 상품</p>
              <ul className="space-y-1.5">
                {e.olds.map((l) => (
                  <ExchangeLine key={l.id} l={l} />
                ))}
              </ul>
            </div>
            <div>
              <p className="mb-1 text-[12px] font-semibold text-sub">교환 상품</p>
              <ul className="space-y-1.5">
                {e.news.map((l) => (
                  <ExchangeLine key={l.id} l={l} />
                ))}
              </ul>
            </div>
          </div>
          <p className="text-[12px] text-sub">
            교환 전 {won(e.beforeAmount)} → 교환 상품 {won(e.afterAmount)}
            {e.discountMoved > 0 && ` · 할인 이전 ${minusWon(e.discountMoved)}`}
            {e.discountLost > 0 && ` · 옮기지 못한 할인 ${won(e.discountLost)}`}
            {e.fee > 0 && ` · 교환 배송비 ${won(e.fee)}`}
          </p>
          {e.memo && <p className="whitespace-pre-wrap rounded-lg bg-[#f8f8fa] px-3 py-2 text-[12px] [overflow-wrap:anywhere]">{e.memo}</p>}
        </li>
      ))}
    </ul>
  );
}
