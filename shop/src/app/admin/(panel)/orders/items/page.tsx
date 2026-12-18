import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Suspense } from "react";
import { adminBtn, adminInput, ExchangeTag, fmtDate, OrderStatusBadge, PageHeader, Pagination, TableSkeleton } from "@/components/admin/ui";
import { ITEM_STATUSES } from "@/lib/db/schema";
import { won } from "@/lib/format";
import { thumbSrc } from "@/lib/image";
import { adminStatusLabel, PAYMENT_METHODS, paymentMethodLabel, type ItemStatus, type PaymentMethod } from "@/lib/shop-types";
import { requireAdmin } from "@/lib/server/admin/auth";
import { listOrderItems, ORDER_SEARCH_FIELDS, type AdminOrderItemRow } from "@/lib/server/admin/orders";
import { trackUrlFor } from "@/lib/server/settings";

export const metadata: Metadata = { title: "주문상품 목록" };

const PATH = "/admin/orders/items";

/** 주문을 상품 한 줄씩 펼쳐 보고 상품 상태·상품명으로 거른다 (주문 단위로 보는 '주문 상세목록'과 짝) */
export default function OrderItemsPage(props: PageProps<"/admin/orders/items">) {
  return (
    <>
      <PageHeader
        title="주문상품 목록"
        desc="주문을 상품 한 줄씩 펼친 목록입니다. 상품 상태나 상품명으로 걸러 어떤 상품이 얼마나 나갔는지, 아직 못 보낸 상품이 무엇인지 볼 수 있습니다. 상태 변경은 주문번호를 눌러 주문 상세에서 합니다."
        action={
          <Link href="/admin/orders/list" className={adminBtn.outline}>
            주문 단위로 보기
          </Link>
        }
      />
      <Suspense fallback={<TableSkeleton />}>
        <Body {...props} />
      </Suspense>
    </>
  );
}

const methodOf = (m: string) => paymentMethodLabel[m as PaymentMethod] ?? m;

function Tracking({ r }: { r: AdminOrderItemRow }) {
  if (!r.trackingNo) return <span className="text-sub">-</span>;
  const url = trackUrlFor(r.carrier, r.trackingNo);
  return (
    <span className="text-[12px] text-sub">
      {r.carrier}{" "}
      {url ? (
        <a href={url} target="_blank" rel="noreferrer" title="배송조회 (새 창)" className="font-mono text-brand underline underline-offset-2">
          {r.trackingNo}
        </a>
      ) : (
        <span className="font-mono text-ink">{r.trackingNo}</span>
      )}
      {r.shippedAt && <span className="block">{fmtDate(r.shippedAt)}</span>}
    </span>
  );
}

function Product({ r }: { r: AdminOrderItemRow }) {
  return (
    <span className="flex items-start gap-2">
      <span className="h-10 w-10 shrink-0 overflow-hidden rounded border border-line bg-[#f7f7f7]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {r.imageUrl && <img src={thumbSrc(r.imageUrl)} alt="" loading="lazy" className="h-full w-full object-cover" />}
      </span>
      <span className="min-w-0 [overflow-wrap:anywhere]">
        {r.productId ? (
          <Link href={`/admin/products/${r.productId}`} className="text-ink underline-offset-2 hover:underline">
            {r.productName}
          </Link>
        ) : (
          <span className="text-ink">{r.productName}</span>
        )}
        {(r.exchangeRole === "new" || r.exchangeRole === "old") && <ExchangeTag role={r.exchangeRole} />}
        <span className="block text-[12px] text-sub">
          {r.optionName}
          {r.code && <span> · {r.code}</span>}
        </span>
      </span>
    </span>
  );
}

async function Body({ searchParams }: PageProps<"/admin/orders/items">) {
  await requireAdmin("orders");
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const f = { q: one(sp.q).trim(), field: one(sp.field), product: one(sp.product).trim(), item: one(sp.item), method: one(sp.method), from: one(sp.from), to: one(sp.to) };
  const page = Math.max(1, Number(one(sp.page)) || 1);
  const list = await listOrderItems({ q: f.q, field: f.field, product: f.product, itemStatus: f.item, method: f.method, from: f.from, to: f.to, page });
  const query = (extra: Record<string, string> = {}) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...f, ...extra })) if (v) u.set(k, v);
    return u.toString();
  };
  const filtered = Object.values(f).some(Boolean);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Form action={PATH} className="flex flex-1 flex-wrap items-center gap-1.5">
          <select name="field" defaultValue={f.field} aria-label="검색 대상" className={`${adminInput} w-auto max-w-[150px]`}>
            <option value="">전체에서 검색</option>
            {ORDER_SEARCH_FIELDS.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
          <input name="q" type="search" defaultValue={f.q} aria-label="주문 검색어" placeholder="주문번호, 이름, 입금자, 휴대폰, 송장번호, 상품명" className={`${adminInput} min-w-[160px] flex-1 sm:max-w-[260px]`} />
          <input name="product" type="search" defaultValue={f.product} aria-label="상품 검색어" placeholder="상품명·옵션·상품코드" className={`${adminInput} min-w-[140px] flex-1 sm:max-w-[200px]`} />
          <select name="item" defaultValue={list.itemStatus} aria-label="상품 상태" className={`${adminInput} w-auto max-w-[140px]`}>
            <option value="">상품 상태 전체</option>
            {ITEM_STATUSES.map((s) => (
              <option key={s} value={s}>
                {adminStatusLabel[s]}
              </option>
            ))}
          </select>
          <select name="method" defaultValue={f.method} aria-label="결제수단" className={`${adminInput} w-auto max-w-[150px]`}>
            <option value="">결제수단 전체</option>
            {PAYMENT_METHODS.map((m) => (
              <option key={m} value={m}>
                {paymentMethodLabel[m]}
              </option>
            ))}
          </select>
          <span className="flex items-center gap-1.5">
            <input type="date" name="from" defaultValue={f.from} aria-label="주문일 시작" className={`${adminInput} w-[136px]`} />
            <span className="text-sub">~</span>
            <input type="date" name="to" defaultValue={f.to} aria-label="주문일 끝" className={`${adminInput} w-[136px]`} />
          </span>
          <button className={adminBtn.primary}>검색</button>
          {filtered && (
            <Link href={PATH} className={adminBtn.outline}>
              조건 지우기
            </Link>
          )}
        </Form>
        {/* 지금 조건 그대로 내려받는다 (개인정보 포함 파일: 다운로드 기록이 남는다). 상품명 검색은 파일에는 적용되지 않는다 */}
        <a href={`/api/admin/orders/export?${query({ product: "" })}`} title={f.product ? "상품명 검색은 파일에 적용되지 않습니다" : undefined} className={adminBtn.outline}>
          엑셀 내려받기
        </a>
      </div>

      {/* 좁은 화면: 카드 */}
      <ul className="space-y-2.5 lg:hidden">
        {list.rows.map((r) => (
          <li key={r.id} className="rounded-xl border border-line bg-white p-3.5 text-[13px]">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <Link href={`/admin/orders/${r.orderNo}`} className="font-mono text-[14px] font-semibold text-ink underline-offset-2 hover:underline">
                {r.orderNo}
              </Link>
              <OrderStatusBadge status={r.status as ItemStatus} />
            </div>
            <p className="mt-0.5 text-[12px] text-sub">
              {fmtDate(r.createdAt)} · {r.ordererName}
              {r.recipientName !== r.ordererName && ` / ${r.recipientName}`} · {methodOf(r.paymentMethod)}
            </p>
            <div className="mt-2.5">
              <Product r={r} />
            </div>
            <p className="mt-2 text-ink">
              {won(r.unitPrice)} × {r.quantity}개 = <b>{won(r.lineTotal)}</b>
            </p>
            {r.trackingNo && (
              <p className="mt-1">
                <Tracking r={r} />
              </p>
            )}
          </li>
        ))}
        {list.rows.length === 0 && <li className="rounded-xl border border-line bg-white py-12 text-center text-[13px] text-sub">조건에 맞는 주문 상품이 없습니다.</li>}
      </ul>

      {/* 넓은 화면: 표 */}
      <div className="hidden overflow-x-auto rounded-xl border border-line bg-white lg:block">
        <table className="w-full min-w-[1000px] text-[13px]">
          <thead className="border-b border-line bg-[#fafafa] text-left text-[12px] text-sub">
            <tr>
              <th className="px-4 py-3 font-semibold">주문번호 · 주문일</th>
              <th className="px-4 py-3 font-semibold">주문자 / 받는 분</th>
              <th className="px-4 py-3 font-semibold">상품</th>
              <th className="px-4 py-3 text-right font-semibold">판매가</th>
              <th className="px-4 py-3 text-right font-semibold">수량</th>
              <th className="px-4 py-3 text-right font-semibold">상품금액</th>
              <th className="px-4 py-3 font-semibold">상품 상태</th>
              <th className="px-4 py-3 font-semibold">결제수단</th>
              <th className="px-4 py-3 font-semibold">운송장</th>
            </tr>
          </thead>
          <tbody>
            {list.rows.map((r) => (
              <tr key={r.id} className="border-b border-line align-top last:border-0 hover:bg-[#fafafa]">
                <td className="px-4 py-3 whitespace-nowrap">
                  <Link href={`/admin/orders/${r.orderNo}`} className="font-mono font-semibold text-ink underline-offset-2 hover:underline">
                    {r.orderNo}
                  </Link>
                  <div className="text-[12px] text-sub">{fmtDate(r.createdAt)}</div>
                </td>
                <td className="px-4 py-3">
                  {r.ordererName}
                  {r.recipientName !== r.ordererName && <span className="text-sub"> / {r.recipientName}</span>}
                </td>
                <td className="max-w-[320px] px-4 py-3">
                  <Product r={r} />
                </td>
                <td className="px-4 py-3 text-right tabular-nums whitespace-nowrap">{won(r.unitPrice)}</td>
                <td className="px-4 py-3 text-right tabular-nums">{r.quantity}</td>
                <td className="px-4 py-3 text-right tabular-nums whitespace-nowrap">{won(r.lineTotal)}</td>
                <td className="px-4 py-3">
                  <OrderStatusBadge status={r.status as ItemStatus} />
                </td>
                <td className="px-4 py-3 whitespace-nowrap text-sub">{methodOf(r.paymentMethod)}</td>
                <td className="px-4 py-3">
                  <Tracking r={r} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {list.rows.length === 0 && <p className="py-12 text-center text-[13px] text-sub">조건에 맞는 주문 상품이 없습니다.</p>}
      </div>

      <p className="text-[12px] text-sub">
        총 {list.total.toLocaleString()}줄 · 수량 {list.sums.qty.toLocaleString()}개 · 상품금액 {won(list.sums.amount)}
      </p>
      <Pagination page={list.page} pages={list.pages} href={(p) => `${PATH}?${query({ page: String(p) })}`} />
    </div>
  );
}
