import Link from "next/link";
import { minusWon, won } from "@/lib/format";
import { itemStatusLabel, paymentMethodLabel, statusLabelFor, type BankTransfer, type OrderDetail } from "@/lib/shop-types";
import { CancelOrderButton } from "./CancelOrderButton";
import { CardPayNotice } from "./CardPayNotice";
import { ClaimSection } from "./ClaimForm";
import { CopyButton } from "./CopyButton";
import { OptionChangeButton } from "./OptionChangeButton";
import { SummaryRows } from "./ui";

const dt = (s: string | null) =>
  s ? new Date(s).toLocaleString("ko-KR", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Seoul" }) : "-";

/**
 * 주문 상세 (비회원 주문조회·마이페이지·주문 완료 화면 공용).
 * 결제된 주문의 취소·반품·교환은 맨 아래 신청 영역(ClaimSection)에서 신청하고 관리자가 처리한다.
 * 신청을 받지 않는 쇼핑몰이거나 신청할 상품이 없으면 고객센터 안내만 보인다.
 * canCancel: 결제(입금) 전 주문에 '주문 취소하고 장바구니로' 버튼을 보인다 (주문한 본인의 브라우저에서만 된다)
 */
export function OrderDetailView({ order, canCancel = false }: { order: OrderDetail; canCancel?: boolean }) {
  const closed = order.status === "cancelled" || order.status === "expired";
  const split = order.shipments.length > 1 || order.partialShipped;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#f8f8fa] px-5 py-4">
        <div className="min-w-0">
          <p className="text-[12px] text-sub">주문번호</p>
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-mono text-[15px] font-bold tracking-wide text-ink">{order.orderNo}</p>
            <CopyButton value={order.orderNo} label="주문번호" />
          </div>
        </div>
        <span className={`rounded-full px-3 py-1 text-[12px] font-bold ${closed ? "bg-[#eee] text-sub" : "bg-brand-soft text-brand"}`}>
          {statusLabelFor(order.status, order.paymentMethod)}
        </span>
      </div>

      {order.bankTransfer && <BankTransferBox info={order.bankTransfer} total={order.bankTransfer.amount} />}
      {/* [재결제] 미결제 카드 주문에만 '카드 결제하기' 버튼 (조건: shop-types 의 canPayByCard) */}
      {order.payable && <CardPayNotice orderNo={order.orderNo} check={order.payStarted} />}
      {canCancel && (order.bankTransfer || order.payable) && <CancelOrderButton orderNo={order.orderNo} />}
      {/* 쇼핑몰이 보낸 추가 결제 요청 (교환 차액·교환 배송비 등). 버튼은 추가 결제 화면으로 보낸다 */}
      {order.extraPayment && (
        <section className="rounded-xl border-2 border-brand/30 bg-brand-soft px-5 py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-[15px] font-bold text-ink">
              추가 결제 요청 <span className="text-brand">{won(order.extraPayment.amount)}</span>
            </h2>
            <Link href={order.extraPayment.href} prefetch={false} className="inline-flex h-11 w-full items-center justify-center rounded-lg bg-brand px-5 text-[14px] font-bold text-on-brand hover:bg-brand-hover sm:w-auto">
              추가 결제하기
            </Link>
          </div>
          {order.extraPayment.message && <p className="mt-2 whitespace-pre-line break-words text-[13px] leading-6 text-ink">{order.extraPayment.message}</p>}
        </section>
      )}

      <section>
        <h2 className="mb-3 text-[15px] font-bold text-ink">주문 상품</h2>
        <ul className="divide-y divide-line border-y border-line">
          {order.items.map((i) => {
            const off = i.status === "cancelled" || i.status === "returned" || i.status === "soldout";
            return (
              <li key={i.id} className="flex justify-between gap-3 py-3 text-[13px]">
                <div className="min-w-0">
                  <Link href={`/product/${i.productId}`} className={`break-words font-semibold ${off ? "text-sub line-through" : "text-ink"}`}>
                    {i.productName}
                  </Link>
                  <p className="break-words text-sub">
                    {i.optionName && `${i.optionName} · `}
                    {i.quantity}개 · {won(i.unitPrice)}
                  </p>
                  {i.status !== order.status && (
                    <p className={`mt-0.5 text-[12px] font-semibold ${off ? "text-[#d93036]" : "text-brand"}`}>{itemStatusLabel[i.status]}</p>
                  )}
                  {order.customerOptionChange && i.optionChangeable && <OptionChangeButton orderNo={order.orderNo} itemId={i.id} />}
                </div>
                <p className={`shrink-0 font-bold ${off ? "text-sub line-through" : "text-ink"}`}>{won(i.lineTotal)}</p>
              </li>
            );
          })}
        </ul>
      </section>

      {(order.shipments.length > 0 || order.partialShipped) && (
        <section>
          <h2 className="mb-3 text-[15px] font-bold text-ink">배송 조회</h2>
          {/* 상품이 따로 나간 주문은 운송장마다 (어느 상품이 들었는지 함께) 보여 준다 */}
          <ul className="space-y-2">
            {order.shipments.map((sh, n) => (
              <li key={`${sh.carrier}|${sh.trackingNo}`} className="rounded-xl border border-line px-4 py-3 text-[13px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="min-w-0 font-semibold text-ink">
                    {order.shipments.length > 1 && <span className="mr-1.5 text-sub">송장 {n + 1}</span>}
                    {sh.carrier} <span className="font-mono">{sh.trackingNo}</span>
                    {sh.delivered && <span className="ml-1.5 text-[12px] font-semibold text-sub">배송 완료</span>}
                  </p>
                  {sh.trackUrl ? (
                    <a
                      href={sh.trackUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-8 shrink-0 items-center rounded-md border border-line px-2.5 text-[12px] font-semibold text-brand hover:border-brand"
                    >
                      배송조회<span className="sr-only"> (새 창)</span>
                    </a>
                  ) : (
                    <CopyButton value={sh.trackingNo} label="운송장번호" />
                  )}
                </div>
                {split && sh.items.length > 0 && <p className="mt-1 break-words text-sub">{sh.items.join(", ")}</p>}
                {sh.shippedAt && <p className="mt-0.5 text-[12px] text-sub">출고 {dt(sh.shippedAt)}</p>}
              </li>
            ))}
            {order.partialShipped && (
              <li className="rounded-xl bg-[#f8f8fa] px-4 py-3 text-[13px] leading-5 text-sub">남은 상품은 준비 중입니다. 출고되면 운송장번호를 알려 드립니다.</li>
            )}
          </ul>
        </section>
      )}

      <section>
        <h2 className="mb-3 text-[15px] font-bold text-ink">배송지</h2>
        <dl className="space-y-1.5 text-[13px]">
          {(
            [
              ["받는 분", `${order.recipient.name} · ${order.recipient.phone.replace(/^(\d{3})(\d{3,4})(\d{4})$/, "$1-$2-$3")}`],
              ["주소", `(${order.recipient.zipcode}) ${order.recipient.address1} ${order.recipient.address2}`],
              ["메모", order.recipient.memo || "-"],
              ...(order.customsCode ? ([["통관부호", order.customsCode]] as [string, string][]) : []),
              ["주문일시", dt(order.createdAt)],
              ["결제수단", paymentMethodLabel[order.paymentMethod] ?? order.paymentMethod],
              [order.paymentMethod === "bank" ? "입금확인" : "결제일시", dt(order.paidAt)],
            ] as [string, string][]
          ).map(([k, v]) => (
            <div key={k} className="flex gap-4">
              <dt className="w-16 shrink-0 text-sub">{k}</dt>
              <dd className="min-w-0 break-words text-ink">{v}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="rounded-xl border border-line p-5">
        <SummaryRows
          subtotal={order.subtotal + order.gradeDiscount}
          gradeDiscount={order.gradeDiscount}
          shippingFee={order.shippingFee}
          discount={order.couponDiscount + order.pointsUsed}
          couponDiscount={order.couponDiscount}
          pointsUsed={order.pointsUsed}
          total={order.total}
          totalLabel={order.paidAt ? "결제 금액" : "결제 예정 금액"}
        />
        {order.exchange && <ExchangeRows order={order} exchange={order.exchange} />}
        {(order.cancelPrice > 0 || order.refundPrice > 0) && (
          <dl className="mt-3 space-y-1.5 border-t border-line pt-3 text-[14px]">
            {order.cancelPrice > 0 && (
              <div className="flex justify-between text-sub">
                <dt>취소된 상품</dt>
                <dd>{won(order.cancelPrice)}</dd>
              </div>
            )}
            {order.refundPrice > 0 && (
              <div className="flex justify-between text-[#d93036]">
                <dt>환불</dt>
                <dd>{minusWon(order.refundPrice)}</dd>
              </div>
            )}
          </dl>
        )}
      </section>

      {/* 결제한 주문: 취소·반품·교환 신청과 그 내역. 결제 전 주문은 위의 '주문 취소' 버튼으로 바로 취소한다 */}
      {order.paidAt || (!closed && order.status !== "pending_payment") ? <ClaimSection key={order.orderNo} orderNo={order.orderNo} fallback={<HelpNotice closed={closed} />} /> : <HelpNotice closed={closed} />}
    </div>
  );
}

/** 고객센터 안내 (신청을 받지 않는 쇼핑몰, 신청할 상품이 없는 주문, 결제 전 주문) */
function HelpNotice({ closed }: { closed: boolean }) {
  return (
    <p className="rounded-xl bg-[#f8f8fa] px-5 py-4 text-[13px] leading-6 text-sub">
      {closed ? "취소된 주문입니다. 궁금한 점은 고객센터로 문의해 주세요." : "결제 후 주문 취소·교환·반품은 고객센터로 문의해 주세요. 확인 후 처리해 드립니다."}
    </p>
  );
}

/**
 * 교환 금액 (표시만). 상품금액·결제 금액은 주문 당시 그대로 두고, 교환으로 바뀐 금액을 따로 보여 준다.
 * 더 받을 돈·돌려줄 돈은 미수금 기준 — 관리자가 받은 금액·환불액을 입력하면 0 이 되어 사라진다.
 */
function ExchangeRows({ order, exchange }: { order: OrderDetail; exchange: { itemDiff: number; fee: number } }) {
  const unpaid = order.status === "pending_payment";
  const due = order.misu;
  return (
    <dl className="mt-3 space-y-1.5 border-t border-line pt-3 text-[14px]">
      <div className="flex justify-between text-sub">
        <dt>교환 상품 차액</dt>
        <dd>
          {exchange.itemDiff > 0 ? "+" : exchange.itemDiff < 0 ? "-" : ""}
          {won(Math.abs(exchange.itemDiff))}
        </dd>
      </div>
      {exchange.fee > 0 && (
        <div className="flex justify-between text-sub">
          <dt>교환 배송비</dt>
          <dd>+{won(exchange.fee)}</dd>
        </div>
      )}
      {due > 0 && (
        <div className="flex justify-between font-bold text-ink">
          <dt>{unpaid ? "입금할 금액" : "추가 결제할 금액"}</dt>
          <dd className="text-brand">{won(due)}</dd>
        </div>
      )}
      {due < 0 && (
        <div className="flex justify-between font-bold text-ink">
          <dt>돌려받을 금액</dt>
          <dd>{won(-due)}</dd>
        </div>
      )}
      {due !== 0 && !unpaid && !(due > 0 && order.extraPayment) && <p className="pt-1 text-[12px] text-sub">추가 결제·환불 방법은 고객센터에서 안내해 드립니다.</p>}
    </dl>
  );
}

/** 무통장입금 안내 (입금 대기 중). total = 입금할 금액 (미수금) */
export function BankTransferBox({ info, total }: { info: BankTransfer; total: number }) {
  return (
    <section className="rounded-xl border-2 border-brand/30 bg-brand-soft px-5 py-4">
      <h2 className="text-[15px] font-bold text-ink">입금 안내</h2>
      <dl className="mt-3 space-y-1.5 text-[13px]">
        <div className="flex gap-4">
          <dt className="w-16 shrink-0 pt-1 text-sub">입금 계좌</dt>
          <dd className="flex min-w-0 flex-wrap items-center gap-2 font-semibold text-ink">
            <span className="min-w-0 select-all break-all tracking-wide">{info.account}</span>
            <CopyButton value={info.account} label="입금 계좌" />
          </dd>
        </div>
        {[
          ["입금 금액", won(total)],
          ["입금자명", info.depositorName],
          ["입금 기한", dt(info.dueAt)],
        ].map(([k, v]) => (
          <div key={k} className="flex gap-4">
            <dt className="w-16 shrink-0 text-sub">{k}</dt>
            <dd className="min-w-0 break-words font-semibold text-ink">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-[12px] leading-5 text-sub">
        입금자명과 금액이 같아야 빨리 확인됩니다. <b className="text-ink">입금 기한까지 입금이 없으면 주문은 자동 취소됩니다.</b>
      </p>
    </section>
  );
}
