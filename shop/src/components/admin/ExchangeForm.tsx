"use client";

// 교환 처리 창. 서버: lib/server/admin/exchange.ts, 계산: lib/exchange-calc.ts (서버와 같은 함수)
// - 주문 상품: 체크 + 교환수량 → [동일상품으로 교환] / [다른 상품 선택]
// - 교환 상품: [옵션변경](교환 품목 선택 창) · [삭제] · [다른 상품 선택](주문 상품 선택 창)
// - 교환 배송비·재고 복원·메모 → 결제 예정 차액이 입력할 때마다 다시 계산된다
// - [교환접수] → 확인 창(교환 내용과 결제 예정 차액: 추가 결제 / 환불)에서 한 번 더 확인하고 접수한다.
//   금액은 서버가 다시 계산한다 (여기 금액은 미리보기). 같은 창에서 두 번 눌러도 접수 키가 같아 한 번만 접수된다
// - 재고가 모자라면 서버가 접수를 막고(409 STOCK_SHORT) 어느 상품이 몇 개 남았는지 알려 준다.
//   그 안내가 뜬 뒤에만 '재고 부족이어도 접수'를 체크해 다시 접수할 수 있다 (작업 기록에 남는다)
// - 넓은 화면은 표, 좁은 화면(휴대폰)은 상품마다 한 덩어리로 보여 준다 (가로 스크롤 없이)
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, ApiError } from "@/lib/client/api";
import { diffLabel, discountShare, exchangeQuote, NORMAL_STATUSES, sameProductUnitPrice, visibleOrderItems, type Quote } from "@/lib/exchange-calc";
import { minusWon, won } from "@/lib/format";
import { thumbSrc } from "@/lib/image";
import { paymentMethodLabel, type ItemStatus, type PaymentMethod } from "@/lib/shop-types";
import type { ExchangeContext, ExchangeProduct, ExchangeResult, ExchangeShortage, ExchangeVariant } from "@/lib/server/admin/exchange";
import Modal from "./Modal";
import { adminBtn, adminInput, fmtDate, OrderStatusBadge } from "./ui";

type Item = ExchangeContext["items"][number];

/** 교환 상품 한 줄 (화면 상태) */
type NewLine = {
  key: string;
  /** 동일상품이면 원래 주문상품 id */
  fromItemId: number | null;
  productId: number;
  variantId: number;
  productName: string;
  optionName: string;
  image: string | null;
  kind: "option" | "supply";
  base: number;
  surcharge: number;
  unitPrice: number;
  quantity: number;
  /** 지금 판매가 (참고, 동일상품에서 주문 당시와 다를 때 보여 줌) */
  sellingNow: number | null;
  /** 고를 때 본 가용재고 (재고를 따지지 않는 옵션·처음 담은 동일상품은 null). 수량보다 적으면 '재고 부족'으로 알린다 */
  available: number | null;
};

let seq = 0;
const newKey = () => `n${++seq}`;

const optLabel = (name: string) => (name && name !== "기본" ? name : "");
const isShort = (l: NewLine) => l.available != null && l.available < l.quantity;
/** 서버가 알려 준 재고 부족 목록 (409 STOCK_SHORT 의 details) */
const shortagesOf = (details: unknown): ExchangeShortage[] => {
  const list = (details as { shortages?: unknown } | null)?.shortages;
  return Array.isArray(list) ? (list as ExchangeShortage[]).filter((x) => x && typeof x.productName === "string" && Number.isFinite(x.requested) && Number.isFinite(x.available)) : [];
};
const lineName = (l: { productName: string; optionName: string; quantity: number }) => `${l.productName}${optLabel(l.optionName) ? ` [${l.optionName}]` : ""} ${l.quantity}개`;

const Thumb = ({ src }: { src: string | null }) => (
  <span className="h-12 w-12 shrink-0 overflow-hidden rounded border border-line bg-[#f7f7f7]">
    {/* eslint-disable-next-line @next/next/no-img-element */}
    {src && <img src={thumbSrc(src)} alt="" loading="lazy" className="h-full w-full object-cover" />}
  </span>
);

const Tag = ({ children, tone = "gray" }: { children: ReactNode; tone?: "gray" | "brand" | "red" | "purple" }) => {
  const c = {
    gray: "bg-[#f4f4f5] text-sub",
    brand: "bg-brand-soft text-brand",
    red: "bg-[#fff0f0] text-[#d93036]",
    purple: "bg-[#f3eefe] text-[#6b3fc4]",
  }[tone];
  return <span className={`inline-flex h-5 items-center whitespace-nowrap rounded px-1.5 text-[11px] font-semibold ${c}`}>{children}</span>;
};

const th = "whitespace-nowrap px-2.5 py-2 text-left text-[12px] font-semibold text-sub";
const td = "px-2.5 py-2.5 align-middle text-[13px] text-ink";
const num = "px-2.5 py-2.5 text-right align-middle text-[13px] whitespace-nowrap text-ink";
/** 작은 버튼 (손가락으로 누르기 좋은 높이) */
const tapBtn =
  "inline-flex h-9 items-center justify-center whitespace-nowrap rounded-md border border-line bg-white px-3 text-[12px] font-semibold text-ink transition-colors hover:border-ink disabled:cursor-not-allowed disabled:text-[#c8c8c8] disabled:hover:border-line";
const diffTone = (diff: number) => (diff > 0 ? "text-[#b25e00]" : diff < 0 ? "text-[#d93036]" : "text-ink");

export default function ExchangeForm({ ctx, categories, preset }: { ctx: ExchangeContext; categories: { id: string; name: string }[]; preset: number[] }) {
  const router = useRouter();
  const items = ctx.items;
  const [checked, setChecked] = useState<Set<number>>(() => new Set(preset.filter((id) => items.find((i) => i.id === id)?.exchangeable)));
  const [exQty, setExQty] = useState<Record<number, number>>(() => Object.fromEntries(items.map((i) => [i.id, i.quantity])));
  const [lines, setLines] = useState<NewLine[]>([]);
  const [lineChecked, setLineChecked] = useState<Set<string>>(new Set());
  const [fee, setFee] = useState("0");
  const [restock, setRestock] = useState(true);
  const [memo, setMemo] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [optionFor, setOptionFor] = useState<string | null>(null);
  const [picker, setPicker] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [done, setDone] = useState<ExchangeResult | null>(null);
  /** 서버가 재고 부족으로 접수를 막았을 때의 부족 목록 (없으면 null) */
  const [shortage, setShortage] = useState<ExchangeShortage[] | null>(null);
  const [allowShortage, setAllowShortage] = useState(false);
  const closedOff = !!ctx.blocked;

  const itemById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const olds = items.filter((i) => checked.has(i.id)).map((i) => ({ itemId: i.id, qty: exQty[i.id] ?? i.quantity }));
  const feeNum = Math.max(0, Number(fee.replace(/\D/g, "")) || 0);

  const quote: Quote | null = useMemo(() => {
    if (!olds.length || !lines.length) return null;
    try {
      return exchangeQuote({
        items: items.map((i) => ({ id: i.id, productId: i.productId, unitPrice: i.unitPrice, quantity: i.quantity, status: i.status, exchangeRole: i.exchangeRole, gradeDiscount: i.gradeDiscount, shippingType: i.shippingType, shippingExtra: i.shippingExtra })),
        order: ctx.calc.order,
        policy: ctx.calc.policy,
        pointsReturnedRaw: ctx.calc.pointsReturnedRaw,
        olds,
        news: lines.map((l) => ({ unitPrice: l.unitPrice, quantity: l.quantity })),
        fee: feeNum,
        discounts: ctx.calc.discounts,
      });
    } catch {
      return null;
    }
    // olds 는 checked·exQty 에서 만든다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checked, exQty, lines, feeNum, items, ctx.calc]);

  const beforeAmount = olds.reduce((s, o) => s + (itemById.get(o.itemId)?.unitPrice ?? 0) * o.qty, 0);
  const afterAmount = lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0);
  /** 재고 복원 대상이 있는지: 이미 출고되어 창고재고에서 빠진 교환 전 상품 */
  const restockable = olds.some((o) => itemById.get(o.itemId)?.stockUsed);

  /** 상품별 할인 (상품 쿠폰 몫): 그 상품의 정상 수량 중 이 줄 수량 비율 */
  const productQty = (productId: number) =>
    items.filter((i) => i.productId === productId && i.exchangeRole !== "old" && (NORMAL_STATUSES as string[]).includes(i.status)).reduce((s, i) => s + i.quantity, 0);
  const lineDiscount = (i: Item, qty: number) => discountShare(ctx.calc.discounts[i.productId] ?? 0, productQty(i.productId), qty);

  function toggleItem(id: number, on: boolean) {
    setError(null);
    setChecked((s) => {
      const n = new Set(s);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });
    // 체크를 풀면 그 상품에서 나온 동일상품 줄도 뺀다
    if (!on) setLines((ls) => ls.filter((l) => l.fromItemId !== id));
  }

  function changeExQty(id: number, raw: string) {
    const it = itemById.get(id)!;
    const q = Math.min(it.quantity, Math.max(1, Number(raw.replace(/\D/g, "")) || 1));
    setExQty((m) => ({ ...m, [id]: q }));
    setChecked((s) => new Set(s).add(id));
    // 동일상품 줄 수량도 같이 맞춘다
    setLines((ls) => ls.map((l) => (l.fromItemId === id ? { ...l, quantity: q } : l)));
  }

  function addSameProduct() {
    const chosen = items.filter((i) => checked.has(i.id));
    if (!chosen.length) return setError("교환할 주문 상품을 먼저 체크하세요.");
    const have = new Set(lines.map((l) => l.fromItemId));
    const add = chosen
      .filter((i) => !have.has(i.id))
      .map<NewLine>((i) => ({
        key: newKey(),
        fromItemId: i.id,
        productId: i.productId,
        variantId: i.variantId,
        productName: i.productName,
        optionName: i.optionName,
        image: i.image,
        kind: i.kind,
        base: i.base,
        surcharge: i.surcharge,
        unitPrice: i.unitPrice,
        quantity: exQty[i.id] ?? i.quantity,
        sellingNow: i.sellingNow,
        available: null,
      }));
    if (!add.length) return setError("체크한 상품은 이미 동일상품으로 담겨 있습니다. 교환 상품의 [옵션변경]으로 옵션을 고르세요.");
    setError(null);
    setLines((ls) => [...ls, ...add]);
  }

  function openPicker() {
    if (!checked.size) return setError("교환할 주문 상품을 먼저 체크하세요.");
    setError(null);
    setPicker(true);
  }

  function removeLines(keys: Set<string>) {
    if (!keys.size) return setError("삭제할 교환 상품을 체크하세요.");
    setError(null);
    setLines((ls) => ls.filter((l) => !keys.has(l.key)));
    setLineChecked(new Set());
  }

  /** 옵션변경: 동일상품은 주문 당시 판매가 기준, 다른 상품은 지금 판매가 기준 */
  function applyOption(key: string, product: ExchangeProduct, v: ExchangeVariant) {
    const available = v.trackStock ? v.available : null;
    setLines((ls) =>
      ls.map((l) => {
        if (l.key !== key) return l;
        const from = l.fromItemId != null ? itemById.get(l.fromItemId) : undefined;
        if (from) {
          const u = sameProductUnitPrice({ oldUnit: from.unitPrice, oldBase: from.base, sameVariant: v.id === from.variantId, kind: from.kind, listPrice: product.price, newDelta: v.priceDelta });
          return { ...l, variantId: v.id, optionName: v.optionName, base: u.base, surcharge: u.surcharge, unitPrice: u.unitPrice, sellingNow: product.selling + v.surcharge, available };
        }
        return { ...l, variantId: v.id, optionName: v.optionName, base: product.selling, surcharge: v.surcharge, unitPrice: product.selling + v.surcharge, sellingNow: null, available };
      }),
    );
    setOptionFor(null);
  }

  function addPicked(picked: NewLine[]) {
    setLines((ls) => [...ls, ...picked]);
    setPicker(false);
  }

  const orderUrl = `/admin/orders/${encodeURIComponent(ctx.order.orderNo)}`;

  /** 창 닫기: 새 창으로 열었으면 창을 닫고, 같은 창(휴대폰)이면 주문 상세로 돌아간다 */
  function close(refresh = false) {
    if (window.opener) {
      if (refresh) {
        try {
          window.opener.location.reload();
        } catch {
          /* 다른 창이면 무시 */
        }
      }
      window.close();
      return;
    }
    router.push(orderUrl);
    if (refresh) router.refresh();
  }

  /** [교환접수] → 확인 창 */
  function review() {
    setError(null);
    if (!olds.length) return setError("교환할 주문 상품을 체크하세요.");
    if (!lines.length) return setError("교환 상품을 추가하세요. ([동일상품으로 교환] 또는 [다른 상품 선택])");
    if (!quote) return setError("교환수량을 확인하세요.");
    // 확인 창을 다시 열면 재고는 서버에 다시 묻는다 (그 사이 상품·수량을 바꿨을 수 있다)
    setShortage(null);
    setAllowShortage(false);
    setConfirming(true);
  }

  async function submit() {
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      const r = await api<ExchangeResult>(`/api/admin/orders/${encodeURIComponent(ctx.order.orderNo)}/exchange`, {
        method: "POST",
        body: {
          requestKey: ctx.requestKey,
          olds,
          news: lines.map((l) => ({ fromItemId: l.fromItemId, productId: l.productId, variantId: l.variantId, quantity: l.quantity })),
          fee: feeNum,
          restock,
          // 서버가 부족하다고 알려 준 뒤 체크했을 때만 보낸다
          allowShortage: shortage != null && allowShortage,
          memo,
        },
      });
      setConfirming(false);
      setDone(r);
    } catch (e) {
      if (e instanceof ApiError && e.code === "STOCK_SHORT") {
        // 부족 목록은 아래 상자에 보여 준다. 다시 막혔으면(그 사이 재고가 또 바뀜) 체크를 풀어 새 수량을 확인하게 한다
        setShortage(shortagesOf(e.details));
        setAllowShortage(false);
        if (!shortagesOf(e.details).length) setError(e.message);
        return;
      }
      setError(e instanceof ApiError ? e.message : "교환접수하지 못했습니다. 잠시 뒤 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  }

  const o = ctx.order;
  const allExchangeable = items.filter((i) => i.exchangeable);
  // 표에는 지금 주문에 남은 상품만 (교환 전 줄·'교환' 상태 줄은 뺀다). 금액 계산은 모든 줄로 한다
  const rows = visibleOrderItems(items).filter((i) => i.status !== "exchanged");
  const shortLines = lines.filter(isShort);

  const lineQtyInput = (l: NewLine) => (
    <input
      aria-label={`${l.productName} 수량`}
      inputMode="numeric"
      value={String(l.quantity)}
      onChange={(e) => {
        const q = Math.min(1000, Math.max(1, Number(e.target.value.replace(/\D/g, "")) || 1));
        setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, quantity: q } : x)));
      }}
      className={`${adminInput} h-9 w-16 text-center md:h-8`}
    />
  );
  const exQtyInput = (i: Item) => (
    <input
      aria-label={`${i.productName} 교환수량`}
      inputMode="numeric"
      value={String(exQty[i.id] ?? i.quantity)}
      onChange={(e) => changeExQty(i.id, e.target.value)}
      className={`${adminInput} h-9 w-16 text-center md:h-8`}
    />
  );

  return (
    <div className="pb-36 md:pb-28">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-4 md:px-5">
          <h1 className="text-[20px] font-bold tracking-tight text-ink">교환 처리</h1>
          <span className="text-[12px] text-sub">금액은 접수할 때 서버가 다시 계산합니다. 카드 부분취소·환불·추가 결제 요청은 자동으로 하지 않습니다.</span>
        </div>
      </header>

      <div className="mx-auto max-w-[1200px] space-y-4 px-3 py-4 md:space-y-5 md:px-5 md:py-5">
        {ctx.blocked && (
          <p role="alert" className="rounded-lg bg-[#fff0f0] px-4 py-3 text-[13px] text-[#d93036]">
            {ctx.blocked}
          </p>
        )}

        {/* 상단 정보 */}
        <section className="rounded-xl border border-line bg-white">
          <dl className="grid gap-x-8 gap-y-2 p-4 text-[13px] sm:grid-cols-2 md:p-5 lg:grid-cols-4">
            <Info k="주문번호" v={<span className="font-mono font-bold">{o.orderNo}</span>} />
            <Info k="주문일시" v={fmtDate(o.createdAt)} />
            <Info k="주문자" v={o.ordererName} />
            <Info k="주문상태" v={<OrderStatusBadge status={o.status} />} />
            <Info k="결제수단" v={paymentMethodLabel[o.paymentMethod as PaymentMethod] ?? o.paymentMethod} />
            <Info k="결제금액" v={won(o.total)} />
            <Info k="받은 금액" v={won(o.receiptPrice)} />
            <Info k="미수금" v={<span className={o.misu > 0 ? "font-bold text-[#b25e00]" : o.misu < 0 ? "font-bold text-[#d93036]" : ""}>{won(o.misu)}</span>} />
          </dl>
        </section>

        {/* 주문 상품 */}
        <section className="rounded-xl border border-line bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3 md:px-5">
            <h2 className="text-[14px] font-bold text-ink">
              1. 교환할 주문 상품 <span className="font-normal text-sub">({checked.size}개 선택)</span>
            </h2>
            <div className="flex gap-2">
              <button type="button" className={tapBtn} onClick={addSameProduct} disabled={closedOff}>
                동일상품으로 교환
              </button>
              <button type="button" className={tapBtn} onClick={openPicker} disabled={closedOff}>
                다른 상품 선택
              </button>
            </div>
          </div>

          {/* 좁은 화면: 상품마다 한 덩어리 */}
          <ul className="divide-y divide-line md:hidden">
            {rows.map((i) => {
              const on = checked.has(i.id);
              return (
                <li key={i.id} className={`flex gap-3 px-4 py-3 ${!i.exchangeable ? "bg-[#fafafa] text-[#aaa]" : on ? "bg-brand-soft/40" : ""}`}>
                  <input
                    type="checkbox"
                    className="mt-3.5 h-5 w-5 shrink-0"
                    aria-label={`${i.productName} 교환`}
                    disabled={!i.exchangeable}
                    checked={on}
                    onChange={(e) => toggleItem(i.id, e.target.checked)}
                  />
                  <Thumb src={i.image} />
                  <div className="min-w-0 flex-1 text-[13px]">
                    <p className="font-semibold [overflow-wrap:anywhere]">
                      {i.productName} {i.exchangeRole === "new" && <Tag tone="brand">교환 상품</Tag>}
                    </p>
                    {optLabel(i.optionName) && <p className="text-[12px] text-sub [overflow-wrap:anywhere]">{i.optionName}</p>}
                    <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-sub">
                      <OrderStatusBadge status={i.status as ItemStatus} />
                      <span>
                        {i.quantity}개 · {won(i.unitPrice)}
                        {i.estimated && " (판매가 추정)"}
                      </span>
                    </p>
                    {i.exchangeable && on && (
                      <label className="mt-2 flex items-center gap-2 text-[12px] text-ink">
                        교환수량
                        {exQtyInput(i)}
                        <span className="text-sub">/ {i.quantity}개</span>
                      </label>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>

          {/* 넓은 화면: 표 */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[960px]">
              <thead className="border-b border-line bg-[#fafafb]">
                <tr>
                  <th className="w-9 px-2.5 py-2">
                    <input
                      type="checkbox"
                      aria-label="교환 가능한 상품 모두 선택"
                      disabled={!allExchangeable.length}
                      checked={allExchangeable.length > 0 && allExchangeable.every((i) => checked.has(i.id))}
                      onChange={(e) => allExchangeable.forEach((i) => toggleItem(i.id, e.target.checked))}
                    />
                  </th>
                  <th className={`${th} min-w-[220px]`}>상품명 · 옵션</th>
                  <th className={th}>상태</th>
                  <th className={`${th} text-right`}>수량</th>
                  <th className={`${th} text-center`}>교환수량</th>
                  <th className={`${th} text-right`}>판매가</th>
                  <th className={`${th} text-right`}>품목추가금액</th>
                  <th className={`${th} text-right`}>상품구매금액</th>
                  <th className={`${th} text-right`}>상품별할인금액</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((i) => {
                  const on = checked.has(i.id);
                  const dim = !i.exchangeable;
                  return (
                    <tr key={i.id} className={dim ? "bg-[#fafafa] text-[#aaa]" : on ? "bg-brand-soft/40" : ""}>
                      <td className="px-2.5 py-2.5">
                        <input type="checkbox" aria-label={`${i.productName} 교환`} disabled={dim} checked={on} onChange={(e) => toggleItem(i.id, e.target.checked)} />
                      </td>
                      <td className={`${td} ${dim ? "text-[#aaa]" : ""}`}>
                        <div className="flex items-center gap-2.5">
                          <Thumb src={i.image} />
                          <span className="min-w-0">
                            <span className="font-semibold">{i.productName}</span>
                            {optLabel(i.optionName) && <span className="block text-[12px] text-sub">{i.optionName}</span>}
                            {i.exchangeRole === "new" && <Tag tone="brand">교환 상품</Tag>}
                          </span>
                        </div>
                      </td>
                      <td className={td}>
                        <OrderStatusBadge status={i.status as ItemStatus} />
                      </td>
                      <td className={num}>{i.quantity}</td>
                      <td className="px-2.5 py-2.5 text-center">{i.exchangeable ? exQtyInput(i) : <span className="text-[12px]">-</span>}</td>
                      <td className={num}>
                        {won(i.base)}
                        {i.estimated && <span className="block text-[11px] text-sub">추정</span>}
                      </td>
                      <td className={num}>{won(i.surcharge)}</td>
                      <td className={num}>{won(i.unitPrice * i.quantity)}</td>
                      <td className={num}>{won(lineDiscount(i, i.quantity))}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="border-t border-line px-4 py-2.5 text-[12px] leading-5 text-sub md:px-5">
            주문·입금·준비·배송·완료 상태만 교환할 수 있습니다. 판매가 &lsquo;추정&rsquo;은 주문할 때의 옵션 추가금 기록이 없어 지금 옵션 추가금으로 나눈 값입니다.
          </p>
        </section>

        {/* 교환 상품 */}
        <section className="rounded-xl border border-line bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3 md:px-5">
            <h2 className="text-[14px] font-bold text-ink">
              2. 교환 상품 <span className="font-normal text-sub">(새로 보낼 상품 {lines.length}개)</span>
            </h2>
            <div className="flex gap-2">
              <button type="button" className={`${tapBtn} hidden md:inline-flex`} onClick={() => removeLines(lineChecked)} disabled={!lines.length}>
                × 삭제
              </button>
              <button type="button" className={tapBtn} onClick={openPicker} disabled={closedOff}>
                다른 상품 선택 ›
              </button>
            </div>
          </div>

          {lines.length === 0 && <p className="px-5 py-8 text-center text-[13px] leading-6 text-sub">주문 상품을 체크하고 [동일상품으로 교환] 또는 [다른 상품 선택]을 누르세요.</p>}

          {/* 좁은 화면 */}
          <ul className="divide-y divide-line md:hidden">
            {lines.map((l) => {
              const from = l.fromItemId != null ? itemById.get(l.fromItemId) : undefined;
              return (
                <li key={l.key} className="flex gap-3 px-4 py-3">
                  <Thumb src={l.image} />
                  <div className="min-w-0 flex-1 text-[13px]">
                    <p className="font-semibold [overflow-wrap:anywhere]">
                      {l.productName} {from ? <Tag tone="brand">동일상품</Tag> : <Tag>다른 상품</Tag>} {isShort(l) && <Tag tone="red">재고 부족</Tag>}
                    </p>
                    <p className="text-[12px] text-sub [overflow-wrap:anywhere]">{optLabel(l.optionName) || "옵션 없음"}</p>
                    <p className="mt-1 font-semibold">
                      {won(l.unitPrice * l.quantity)}{" "}
                      <span className="text-[12px] font-normal text-sub">
                        ({won(l.unitPrice)} × {l.quantity})
                      </span>
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <button type="button" className={tapBtn} onClick={() => setOptionFor(l.key)}>
                        옵션변경
                      </button>
                      {!from && (
                        <label className="flex items-center gap-1.5 text-[12px]">
                          수량
                          {lineQtyInput(l)}
                        </label>
                      )}
                      <button type="button" className={`${tapBtn} ml-auto text-[#d93036]`} onClick={() => removeLines(new Set([l.key]))} aria-label={`${l.productName} 삭제`}>
                        삭제
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>

          {/* 넓은 화면 */}
          {lines.length > 0 && (
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[860px]">
                <thead className="border-b border-line bg-[#fafafb]">
                  <tr>
                    <th className="w-9 px-2.5 py-2">
                      <input
                        type="checkbox"
                        aria-label="교환 상품 모두 선택"
                        checked={lineChecked.size === lines.length}
                        onChange={(e) => setLineChecked(e.target.checked ? new Set(lines.map((l) => l.key)) : new Set())}
                      />
                    </th>
                    <th className={`${th} min-w-[260px]`}>상품명 · 옵션</th>
                    <th className={`${th} text-center`}>수량</th>
                    <th className={`${th} text-right`}>상품금액</th>
                    <th className={`${th} text-right`}>할인금액</th>
                    <th className={`${th} text-right`}>주문금액</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {lines.map((l) => {
                    const from = l.fromItemId != null ? itemById.get(l.fromItemId) : undefined;
                    return (
                      <tr key={l.key}>
                        <td className="px-2.5 py-2.5">
                          <input
                            type="checkbox"
                            aria-label={`${l.productName} 선택`}
                            checked={lineChecked.has(l.key)}
                            onChange={(e) =>
                              setLineChecked((s) => {
                                const n = new Set(s);
                                if (e.target.checked) n.add(l.key);
                                else n.delete(l.key);
                                return n;
                              })
                            }
                          />
                        </td>
                        <td className={td}>
                          <div className="flex items-center gap-2.5">
                            <Thumb src={l.image} />
                            <span className="min-w-0">
                              <span className="font-semibold">{l.productName}</span> {from ? <Tag tone="brand">동일상품</Tag> : <Tag>다른 상품</Tag>} {isShort(l) && <Tag tone="red">재고 부족</Tag>}
                              <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[12px] text-sub">
                                {optLabel(l.optionName) || "옵션 없음"}
                                <button type="button" className="rounded border border-line px-1.5 py-0.5 text-[11px] font-semibold text-ink hover:border-ink" onClick={() => setOptionFor(l.key)}>
                                  옵션변경
                                </button>
                              </span>
                              {from && l.sellingNow != null && l.sellingNow !== l.unitPrice && (
                                <span className="block text-[11px] text-sub">지금 판매가 {won(l.sellingNow)} (참고 · 교환은 주문 당시 판매가 기준)</span>
                              )}
                            </span>
                          </div>
                        </td>
                        <td className="px-2.5 py-2.5 text-center">
                          {from ? (
                            <span className="text-[13px] text-ink" title="동일상품은 주문 상품의 교환수량을 따릅니다">
                              {l.quantity}
                            </span>
                          ) : (
                            lineQtyInput(l)
                          )}
                        </td>
                        <td className={num}>
                          {won(l.unitPrice * l.quantity)}
                          <span className="block text-[11px] text-sub">
                            판매가 {won(l.base)} + 품목추가 {won(l.surcharge)}
                          </span>
                        </td>
                        <td className={`${num} text-sub`}>-</td>
                        <td className={num}>{won(l.unitPrice * l.quantity)}</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="border-t-2 border-line bg-[#fafafb] font-bold">
                  <tr>
                    <td />
                    <td className={td}>계</td>
                    <td className="px-2.5 py-2.5 text-center text-[13px] text-ink">{lines.reduce((s, l) => s + l.quantity, 0)}</td>
                    <td className={num}>{won(afterAmount)}</td>
                    <td className={num}>{quote ? minusWon(quote.discountMoved) : "-"}</td>
                    <td className={num}>{won(afterAmount - (quote?.discountMoved ?? 0))}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </section>

        <div className="grid gap-4 md:gap-5 lg:grid-cols-[1fr_420px]">
          {/* 교환 배송비 · 재고 · 메모 */}
          <section className="space-y-4 rounded-xl border border-line bg-white p-4 md:p-5">
            <h2 className="text-[14px] font-bold text-ink">3. 배송비 · 재고 · 메모</h2>
            <label className="block">
              <span className="mb-1.5 block text-[13px] font-semibold text-ink">교환 배송비 · 수수료 (고객 부담)</span>
              <span className="flex items-center gap-2">
                <input
                  inputMode="numeric"
                  value={fee}
                  onChange={(e) => setFee(e.target.value.replace(/\D/g, "").replace(/^0+(?=\d)/, ""))}
                  className={`${adminInput} max-w-[180px] text-right`}
                  aria-describedby="fee-help"
                />
                <span className="text-[13px] text-ink">원</span>
              </span>
              <span id="fee-help" className="mt-1 block text-[12px] text-sub">
                주문의 추가 배송비에 더해져 미수금에 들어갑니다. 판매자가 부담하는 교환(불량·오배송)이면 0원으로 두세요.
              </span>
            </label>
            <label className="flex items-start gap-2.5 text-[13px] text-ink">
              <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 md:h-4 md:w-4" checked={restock} onChange={(e) => setRestock(e.target.checked)} />
              <span>
                돌아온 상품을 재고에 다시 더하기
                <span className="block text-[12px] text-sub">이미 출고되어 재고에서 빠진 상품만 교환수량만큼 더합니다. 불량품처럼 다시 팔 수 없으면 체크를 푸세요.</span>
              </span>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-[13px] font-semibold text-ink">메모</span>
              <textarea value={memo} onChange={(e) => setMemo(e.target.value.slice(0, 1000))} rows={3} className={`${adminInput} h-auto py-2`} placeholder="교환 사유 등 (관리자만 봄)" />
            </label>
          </section>

          {/* 결제 정보 */}
          <section className="rounded-xl border border-line bg-white p-4 md:p-5">
            <h2 className="mb-3 text-[14px] font-bold text-ink">결제 정보</h2>
            <MoneyRows quote={quote} beforeAmount={beforeAmount} afterAmount={afterAmount} fee={feeNum} />
            <div className="mt-4 border-t border-line pt-4">
              <p className="text-[12px] text-sub">결제 예정 차액</p>
              <p className={`mt-1 text-[20px] font-bold ${quote ? diffTone(quote.diff) : "text-sub"}`} aria-live="polite">
                {quote ? diffLabel(quote.diff) : "교환 상품을 담으면 계산됩니다"}
              </p>
              {quote && (
                <p className="mt-1 text-[12px] text-sub">
                  미수금 {won(quote.misuBefore)} → {won(quote.misuAfter)}
                </p>
              )}
            </div>
          </section>
        </div>

        {error && !confirming && (
          <p role="alert" className="rounded-lg bg-[#fff0f0] px-4 py-3 text-[13px] text-[#d93036]">
            {error}
          </p>
        )}
      </div>

      {/* 하단 고정: 결제 예정 차액 + 버튼 */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center gap-x-3 gap-y-2 px-3 py-3 md:px-5">
          <p className="w-full text-[13px] md:mr-auto md:w-auto">
            <span className="text-sub">결제 예정 차액 </span>
            <b className={quote ? diffTone(quote.diff) : "text-sub"}>{quote ? diffLabel(quote.diff) : "-"}</b>
          </p>
          <button type="button" className={`${adminBtn.outline} h-11 flex-1 md:h-10 md:flex-none`} onClick={() => close()}>
            닫기
          </button>
          <button type="button" className={`${adminBtn.primary} h-11 flex-[2] md:h-10 md:flex-none`} onClick={review} disabled={busy || closedOff}>
            교환접수
          </button>
        </div>
      </div>

      {optionFor && <OptionDialog line={lines.find((l) => l.key === optionFor)!} onClose={() => setOptionFor(null)} onPick={(p, v) => applyOption(optionFor, p, v)} />}
      {picker && <ProductPicker categories={categories} onClose={() => setPicker(false)} onDone={addPicked} />}

      {/* 접수 전 확인: 무엇을 무엇으로 바꾸고, 고객에게 얼마를 더 받거나 돌려주는지 */}
      {confirming && quote && (
        <Modal
          title="이대로 교환접수할까요?"
          busy={busy}
          onClose={() => setConfirming(false)}
          footer={
            <>
              <button type="button" className={adminBtn.outline} disabled={busy} onClick={() => setConfirming(false)}>
                돌아가기
              </button>
              <button type="button" className={adminBtn.primary} disabled={busy || (shortage != null && !allowShortage)} onClick={submit}>
                {busy ? "접수 중…" : shortage ? "재고 부족이어도 접수" : "교환접수"}
              </button>
            </>
          }
        >
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <p className="text-[12px] font-semibold text-sub">교환 전 (돌려받는 상품)</p>
                <ul className="mt-1 list-disc pl-4 [overflow-wrap:anywhere]">
                  {olds.map((x) => {
                    const it = itemById.get(x.itemId)!;
                    return <li key={x.itemId}>{lineName({ ...it, quantity: x.qty })}</li>;
                  })}
                </ul>
              </div>
              <div>
                <p className="text-[12px] font-semibold text-sub">교환 상품 (새로 보내는 상품)</p>
                <ul className="mt-1 list-disc pl-4 [overflow-wrap:anywhere]">
                  {lines.map((l) => (
                    <li key={l.key}>{lineName(l)}</li>
                  ))}
                </ul>
              </div>
            </div>
            <div className="rounded-lg bg-[#f8f8fa] px-4 py-3">
              <MoneyRows quote={quote} beforeAmount={quote.beforeAmount} afterAmount={quote.afterAmount} fee={quote.fee} />
              <div className="mt-3 border-t border-line pt-3">
                <p className="text-[12px] text-sub">결제 예정 차액</p>
                <p className={`text-[20px] font-bold leading-7 ${diffTone(quote.diff)}`}>{diffLabel(quote.diff)}</p>
                <p className="text-[12px] text-sub">
                  미수금 {won(quote.misuBefore)} → {won(quote.misuAfter)}
                </p>
              </div>
            </div>
            <ul className="list-disc space-y-0.5 pl-4 text-[12px] leading-5 text-sub">
              <li>
                {quote.diff > 0
                  ? "접수한 뒤 고객에게 차액을 받고, 주문 상세 결제상세의 '받은 금액'에 더해 입력하세요."
                  : quote.diff < 0
                    ? "접수한 뒤 고객에게 차액을 환불(카드 부분취소·계좌 환불)하고, 주문 상세 결제상세의 '환불액'에 입력하세요."
                    : "더 받거나 돌려줄 금액이 없습니다."}
              </li>
              <li>교환 상품은 주문에 새 상품으로 추가됩니다. 새 운송장으로 출고해 주세요.</li>
              <li>
                {!restockable
                  ? "교환 전 상품은 아직 출고 전이라 재고에서 빠진 적이 없습니다 (예약만 풀립니다)."
                  : restock
                    ? "돌아온 상품은 재고에 다시 더합니다."
                    : "돌아온 상품은 재고에 더하지 않습니다."}
              </li>
            </ul>
            {!shortage && shortLines.length > 0 && (
              <p className="rounded-lg bg-[#fff9e9] px-3 py-2 text-[12px] leading-5 text-[#8a5a00]">
                재고가 부족해 보이는 교환 상품이 있습니다: {shortLines.map(lineName).join(", ")}. 접수할 때 재고를 다시 확인합니다.
              </p>
            )}
            {shortage && (
              <div role="alert" className="rounded-lg bg-[#fff0f0] px-3 py-3 text-[13px] leading-5 text-[#d93036]">
                <p className="font-semibold">재고가 부족해 접수하지 않았습니다.</p>
                <ul className="mt-1 list-disc pl-4 [overflow-wrap:anywhere]">
                  {shortage.map((x) => (
                    <li key={x.variantId}>
                      {x.productName}
                      {optLabel(x.optionName) ? ` [${x.optionName}]` : ""}: {x.requested}개 필요, 남은 재고 {x.available}개
                    </li>
                  ))}
                </ul>
                <label className="mt-3 flex min-h-11 cursor-pointer items-start gap-2 rounded-md bg-white px-3 py-2.5 text-ink">
                  <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-[#d93036]" checked={allowShortage} disabled={busy} onChange={(e) => setAllowShortage(e.target.checked)} />
                  <span>
                    <span className="font-semibold">재고 부족이어도 접수</span>
                    <span className="block text-[12px] text-sub">재고가 음수가 됩니다. 입고 예정이 확실할 때만 쓰세요. 누가 접수했는지 작업 기록에 남습니다.</span>
                  </span>
                </label>
              </div>
            )}
            {error && (
              <p role="alert" className="rounded-lg bg-[#fff0f0] px-3 py-2 text-[13px] text-[#d93036]">
                {error}
              </p>
            )}
          </div>
        </Modal>
      )}

      {done && (
        <Modal
          title={done.duplicate ? "이미 접수한 교환입니다" : "교환 접수했습니다"}
          onClose={() => close(true)}
          footer={
            <button type="button" className={adminBtn.primary} onClick={() => close(true)}>
              주문 상세로
            </button>
          }
        >
          <p className={`text-[18px] font-bold ${diffTone(done.diff)}`}>{diffLabel(done.diff)}</p>
          <p className="mt-2 text-sub">
            {done.diff > 0
              ? "주문 상세의 '추가 결제 요청'으로 고객에게 결제 링크를 보낼 수 있습니다. 계좌로 직접 받았다면 결제상세의 '받은 금액'에 입력해 주세요."
              : done.diff < 0
                ? "고객에게 차액을 환불한 뒤 결제상세의 '환불액'에 입력해 주세요."
                : "차액은 없습니다."}{" "}
            교환 상품은 &lsquo;배송 준비중&rsquo;에서 새 운송장으로 보내 주세요.
          </p>
        </Modal>
      )}
    </div>
  );
}

const Info = ({ k, v }: { k: string; v: ReactNode }) => (
  <div className="flex items-center gap-3">
    <dt className="w-16 shrink-0 text-sub">{k}</dt>
    <dd className="min-w-0 text-ink [overflow-wrap:anywhere]">{v}</dd>
  </div>
);

const Money = ({ k, v }: { k: string; v: string }) => (
  <div className="flex justify-between gap-4">
    <dt className="text-sub">{k}</dt>
    <dd className="whitespace-nowrap text-ink">{v}</dd>
  </div>
);

/** 금액 내역 (결제 정보 칸과 접수 확인 창이 같이 쓴다) */
function MoneyRows({ quote, beforeAmount, afterAmount, fee }: { quote: Quote | null; beforeAmount: number; afterAmount: number; fee: number }) {
  return (
    <dl className="space-y-2 text-[13px]">
      <Money k="교환 전 상품금액" v={won(beforeAmount)} />
      <Money k="교환 상품금액" v={won(afterAmount)} />
      <Money k="할인 (교환 상품으로 이전)" v={quote ? minusWon(quote.discountMoved) : "-"} />
      {quote && quote.discountLost > 0 && <p className="text-[12px] text-[#b25e00]">교환 상품 금액이 작아 할인 {won(quote.discountLost)}은 옮기지 못합니다.</p>}
      <Money k="교환 배송비" v={won(fee)} />
    </dl>
  );
}

// ---------------------------------------------------------------- 창 (모달)

function Dialog({ title, onClose, children, footer, wide }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className={`m-auto max-h-[90dvh] w-[calc(100%-24px)] ${wide ? "max-w-[1100px]" : "max-w-[820px]"} rounded-xl border border-line bg-white p-0 text-ink backdrop:bg-black/40`}
      aria-label={title}
    >
      <div className="flex max-h-[90dvh] flex-col">
        <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <h2 className="text-[15px] font-bold">{title}</h2>
          <button type="button" onClick={onClose} className="-mr-2 grid h-9 w-9 place-items-center rounded-lg text-[20px] leading-none text-sub hover:bg-[#f4f4f5] hover:text-ink" aria-label="닫기">
            ×
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-3 md:p-5">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
      </div>
    </dialog>
  );
}

const stockState = (v: ExchangeVariant): { label: string; tone: "gray" | "red" | "brand" } =>
  !v.active ? { label: "사용안함", tone: "gray" } : !v.trackStock ? { label: "재고관리 안함", tone: "brand" } : v.available <= 0 ? { label: "품절", tone: "red" } : { label: "판매중", tone: "brand" };

/** 교환 품목 선택: 그 상품의 옵션 전체 */
function OptionDialog({ line, onClose, onPick }: { line: NewLine; onClose: () => void; onPick: (p: ExchangeProduct, v: ExchangeVariant) => void }) {
  const [product, setProduct] = useState<ExchangeProduct | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    api<{ product: ExchangeProduct }>(`/api/admin/exchange/products/${line.productId}`)
      .then((r) => setProduct(r.product))
      .catch((e) => setErr(e instanceof ApiError ? e.message : "옵션을 불러오지 못했습니다."));
  }, [line.productId]);
  const variants = product?.variants.filter((v) => v.kind === line.kind) ?? [];

  function pick(v: ExchangeVariant) {
    if (!product) return;
    // 가용재고가 없어도 고를 수 있다 (교환 상품 줄에 '재고 부족'으로 표시되고, 접수 확인 창에서 다시 알린다)
    onPick(product, v);
  }

  return (
    <Dialog title="교환 품목 선택" onClose={onClose}>
      {err && <p className="text-[13px] text-[#d93036]">{err}</p>}
      {!product && !err && <p className="text-[13px] text-sub">불러오는 중…</p>}
      {product && (
        <>
          <dl className="mb-4 grid gap-x-6 gap-y-1.5 rounded-lg bg-[#fafafb] p-4 text-[13px] sm:grid-cols-2">
            <Info k="상품명" v={product.name} />
            <Info k="상품코드" v={product.code || "-"} />
            <Info k="판매가" v={product.selling !== product.price ? `${won(product.selling)} (정가 ${won(product.price)})` : won(product.price)} />
            <Info k="등록일" v={fmtDate(product.createdAt, false)} />
          </dl>
          {/* 좁은 화면: 옵션마다 한 줄 */}
          <ul className="divide-y divide-line rounded-lg border border-line md:hidden">
            {variants.map((v) => {
              const s = stockState(v);
              const current = v.id === line.variantId;
              return (
                <li key={v.id} className={`flex items-center gap-3 px-3 py-2.5 text-[13px] ${!v.active ? "text-[#aaa]" : ""}`}>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold [overflow-wrap:anywhere]">
                      {optLabel(v.optionName) || "기본"} {current && <Tag tone="purple">현재</Tag>} <Tag tone={s.tone}>{s.label}</Tag>
                    </p>
                    <p className="text-[12px] text-sub">
                      품목추가 {won(v.surcharge)}
                      {v.trackStock && ` · 가용 ${v.available}개`}
                    </p>
                  </div>
                  <button type="button" className={tapBtn} disabled={!v.active && !current} onClick={() => pick(v)}>
                    선택
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[640px]">
              <thead className="border-b border-line bg-[#fafafb]">
                <tr>
                  <th className={`${th} min-w-[160px]`}>품목명</th>
                  <th className={th}>품목코드</th>
                  <th className={`${th} text-right`}>품목추가금액</th>
                  <th className={`${th} text-right`}>재고수량</th>
                  <th className={th}>재고현황</th>
                  <th className={th} />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {variants.map((v) => {
                  const s = stockState(v);
                  const current = v.id === line.variantId;
                  return (
                    <tr key={v.id} className={!v.active ? "text-[#aaa]" : ""}>
                      <td className={td}>
                        {optLabel(v.optionName) || "기본"} {current && <Tag tone="purple">현재</Tag>}
                      </td>
                      <td className={`${td} font-mono text-[12px]`}>{v.sku || "-"}</td>
                      <td className={num}>{won(v.surcharge)}</td>
                      <td className={num}>{v.trackStock ? `${v.stock} (가용 ${v.available})` : "-"}</td>
                      <td className={td}>
                        <Tag tone={s.tone}>{s.label}</Tag>
                      </td>
                      <td className="px-2.5 py-2 text-right">
                        <button type="button" className={adminBtn.small} disabled={!v.active && !current} onClick={() => pick(v)}>
                          옵션선택
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Dialog>
  );
}

type PickRow = { product: ExchangeProduct; variantId: number | null; qty: number };

/** 주문 상품 선택: 검색 → [추가] → 선택 상품 → [상품추가완료] */
function ProductPicker({ categories, onClose, onDone }: { categories: { id: string; name: string }[]; onClose: () => void; onDone: (lines: NewLine[]) => void }) {
  const [field, setField] = useState<"name" | "code">("name");
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [results, setResults] = useState<PickRow[] | null>(null);
  const [more, setMore] = useState(false);
  const [checked, setChecked] = useState<Set<number>>(new Set());
  const [selected, setSelected] = useState<NewLine[]>([]);
  const [selChecked, setSelChecked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function search(e?: React.FormEvent) {
    e?.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const sp = new URLSearchParams({ q, field, category });
      const r = await api<{ products: ExchangeProduct[]; more: boolean }>(`/api/admin/exchange/products?${sp}`);
      setResults(
        r.products.map((p) => {
          const usable = p.variants.filter((v) => v.active);
          return { product: p, variantId: usable.length === 1 ? usable[0].id : null, qty: 1 };
        }),
      );
      setMore(r.more);
      setChecked(new Set());
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "검색하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  const update = (id: number, patch: Partial<PickRow>) => setResults((rs) => rs?.map((r) => (r.product.id === id ? { ...r, ...patch } : r)) ?? rs);

  function add() {
    const rows = (results ?? []).filter((r) => checked.has(r.product.id));
    if (!rows.length) return setErr("추가할 상품을 체크하세요.");
    setErr(null);
    const noOption = rows.filter((r) => r.variantId == null);
    const out: NewLine[] = [];
    for (const r of rows) {
      const v = r.product.variants.find((x) => x.id === r.variantId);
      if (!v) continue;
      out.push({
        key: newKey(),
        fromItemId: null,
        productId: r.product.id,
        variantId: v.id,
        productName: r.product.name,
        optionName: v.optionName,
        image: r.product.imageUrl,
        kind: "option",
        base: r.product.selling,
        surcharge: v.surcharge,
        unitPrice: r.product.selling + v.surcharge,
        quantity: r.qty,
        sellingNow: null,
        // 재고가 모자라도 담는다 ('재고 부족'으로 표시)
        available: v.trackStock ? v.available : null,
      });
    }
    if (noOption.length) setErr(`옵션을 고르지 않은 상품은 빼고 추가했습니다: ${noOption.map((r) => r.product.name).join(", ")}`);
    setSelected((s) => [...s, ...out]);
    setChecked(new Set());
  }

  return (
    <Dialog
      title="주문 상품 선택"
      wide
      onClose={onClose}
      footer={
        <>
          <button type="button" className={adminBtn.outline} onClick={onClose}>
            닫기
          </button>
          <button type="button" className={adminBtn.primary} disabled={!selected.length} onClick={() => onDone(selected)}>
            상품추가완료 ({selected.length})
          </button>
        </>
      }
    >
      <form onSubmit={search} className="mb-4 flex flex-wrap items-center gap-2 rounded-lg bg-[#fafafb] p-3">
        <select aria-label="검색 항목" value={field} onChange={(e) => setField(e.target.value as "name" | "code")} className={`${adminInput} w-[110px] shrink-0`}>
          <option value="name">상품명</option>
          <option value="code">상품코드</option>
        </select>
        <input aria-label="검색어" value={q} onChange={(e) => setQ(e.target.value)} placeholder="검색어" className={`${adminInput} min-w-0 flex-1 sm:w-[220px]`} />
        <select aria-label="상품분류" value={category} onChange={(e) => setCategory(e.target.value)} className={`${adminInput} min-w-0 flex-1 sm:w-[200px] sm:flex-none`}>
          <option value="">전체 분류</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <button className={adminBtn.primary} disabled={busy}>
          {busy ? "검색 중…" : "검색"}
        </button>
      </form>
      {err && <p className="mb-3 text-[13px] text-[#d93036]">{err}</p>}

      {results && (
        <div className="mb-2 flex items-center justify-between gap-2">
          <p className="text-[12px] text-sub">
            {results.length}개{more && " · 최대 50개까지 보입니다. 검색어를 좁혀 주세요."}
          </p>
          <button type="button" className={tapBtn} onClick={add} disabled={!results.length}>
            체크한 상품 추가
          </button>
        </div>
      )}
      {/* 좁은 화면: 상품마다 한 덩어리 (체크 · 옵션 · 수량) */}
      {results && (
        <ul className="divide-y divide-line rounded-lg border border-line md:hidden">
          {results.length === 0 && <li className="px-4 py-8 text-center text-[13px] text-sub">검색 결과가 없습니다.</li>}
          {results.map((r) => {
            const p = r.product;
            const v = p.variants.find((x) => x.id === r.variantId);
            const usable = p.variants.filter((x) => x.active);
            return (
              <li key={p.id} className="flex gap-3 px-3 py-3 text-[13px]">
                <input
                  type="checkbox"
                  className="mt-3.5 h-5 w-5 shrink-0"
                  aria-label={`${p.name} 선택`}
                  checked={checked.has(p.id)}
                  disabled={!usable.length}
                  onChange={(e) =>
                    setChecked((s) => {
                      const n = new Set(s);
                      if (e.target.checked) n.add(p.id);
                      else n.delete(p.id);
                      return n;
                    })
                  }
                />
                <Thumb src={p.imageUrl} />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold [overflow-wrap:anywhere]">
                    {p.name} {p.status === "hidden" && <Tag>판매안함</Tag>}
                    {p.status === "soldout" && <Tag tone="red">품절</Tag>}
                  </p>
                  <p className="text-[12px] text-sub">
                    {won(p.selling + (v?.surcharge ?? 0))}
                    {v && (v.trackStock ? ` · 가용 ${v.available}개` : " · 재고관리 안함")}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {usable.length > 1 || (usable.length === 1 && optLabel(usable[0].optionName)) ? (
                      <select
                        aria-label={`${p.name} 옵션`}
                        value={r.variantId ?? ""}
                        onChange={(e) => {
                          update(p.id, { variantId: e.target.value ? Number(e.target.value) : null });
                          setChecked((s) => new Set(s).add(p.id));
                        }}
                        className={`${adminInput} h-9 min-w-0 flex-1`}
                      >
                        <option value="">옵션 선택</option>
                        {usable.map((x) => (
                          <option key={x.id} value={x.id}>
                            {optLabel(x.optionName) || "기본"}
                            {x.surcharge ? ` (${x.surcharge > 0 ? "+" : ""}${x.surcharge.toLocaleString("ko-KR")}원)` : ""}
                            {x.trackStock && x.available <= 0 ? " [품절]" : ""}
                          </option>
                        ))}
                      </select>
                    ) : usable.length ? (
                      <span className="flex-1 text-[12px] text-sub">옵션 없음</span>
                    ) : (
                      <span className="flex-1 text-[12px] text-[#d93036]">고를 수 있는 옵션 없음</span>
                    )}
                    <input
                      aria-label={`${p.name} 수량`}
                      inputMode="numeric"
                      value={String(r.qty)}
                      onChange={(e) => update(p.id, { qty: Math.min(1000, Math.max(1, Number(e.target.value.replace(/\D/g, "")) || 1)) })}
                      className={`${adminInput} h-9 w-14 shrink-0 text-center`}
                    />
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {results && (
        <div className="hidden overflow-x-auto rounded-lg border border-line md:block">
          <table className="w-full min-w-[980px]">
            <thead className="border-b border-line bg-[#fafafb]">
              <tr>
                <th className="w-9 px-2.5 py-2" />
                <th className={th}>상품코드</th>
                <th className={`${th} min-w-[200px]`}>상품명</th>
                <th className={`${th} min-w-[180px]`}>옵션</th>
                <th className={`${th} text-right`}>판매가</th>
                <th className={`${th} text-right`}>품목추가금액</th>
                <th className={`${th} text-center`}>수량</th>
                <th className={`${th} text-right`}>재고수량</th>
                <th className={th}>등록일</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {results.length === 0 && (
                <tr>
                  <td colSpan={9} className="px-5 py-8 text-center text-[13px] text-sub">
                    검색 결과가 없습니다.
                  </td>
                </tr>
              )}
              {results.map((r) => {
                const p = r.product;
                const v = p.variants.find((x) => x.id === r.variantId);
                const usable = p.variants.filter((x) => x.active);
                return (
                  <tr key={p.id}>
                    <td className="px-2.5 py-2.5">
                      <input
                        type="checkbox"
                        aria-label={`${p.name} 선택`}
                        checked={checked.has(p.id)}
                        disabled={!usable.length}
                        onChange={(e) =>
                          setChecked((s) => {
                            const n = new Set(s);
                            if (e.target.checked) n.add(p.id);
                            else n.delete(p.id);
                            return n;
                          })
                        }
                      />
                    </td>
                    <td className={`${td} font-mono text-[12px]`}>{p.code || "-"}</td>
                    <td className={td}>
                      <div className="flex items-center gap-2.5">
                        <Thumb src={p.imageUrl} />
                        <span className="min-w-0">
                          {p.name}{" "}
                          {p.status === "hidden" && <Tag>판매안함</Tag>}
                          {p.status === "soldout" && <Tag tone="red">품절</Tag>}
                        </span>
                      </div>
                    </td>
                    <td className={td}>
                      {usable.length > 1 || (usable.length === 1 && optLabel(usable[0].optionName)) ? (
                        <select
                          aria-label={`${p.name} 옵션`}
                          value={r.variantId ?? ""}
                          onChange={(e) => {
                            update(p.id, { variantId: e.target.value ? Number(e.target.value) : null });
                            setChecked((s) => new Set(s).add(p.id));
                          }}
                          className={`${adminInput} h-8`}
                        >
                          <option value="">옵션 선택</option>
                          {usable.map((x) => (
                            <option key={x.id} value={x.id}>
                              {optLabel(x.optionName) || "기본"}
                              {x.surcharge ? ` (${x.surcharge > 0 ? "+" : ""}${x.surcharge.toLocaleString("ko-KR")}원)` : ""}
                              {x.trackStock && x.available <= 0 ? " [품절]" : ""}
                            </option>
                          ))}
                        </select>
                      ) : usable.length ? (
                        <span className="text-[12px] text-sub">옵션 없음</span>
                      ) : (
                        <span className="text-[12px] text-[#d93036]">고를 수 있는 옵션 없음</span>
                      )}
                    </td>
                    <td className={num}>
                      {won(p.selling)}
                      {p.selling !== p.price && <span className="block text-[11px] text-sub line-through">{won(p.price)}</span>}
                    </td>
                    <td className={num}>{v ? won(v.surcharge) : "-"}</td>
                    <td className="px-2.5 py-2.5 text-center">
                      <input
                        aria-label={`${p.name} 수량`}
                        inputMode="numeric"
                        value={String(r.qty)}
                        onChange={(e) => update(p.id, { qty: Math.min(1000, Math.max(1, Number(e.target.value.replace(/\D/g, "")) || 1)) })}
                        className={`${adminInput} h-8 w-14 text-center`}
                      />
                    </td>
                    <td className={num}>{v ? (v.trackStock ? v.available : "관리 안함") : "-"}</td>
                    <td className={`${td} whitespace-nowrap text-[12px] text-sub`}>{fmtDate(p.createdAt, false)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="mt-5">
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-[13px] font-bold text-ink">선택 상품 ({selected.length})</h3>
          <button
            type="button"
            className={adminBtn.small}
            disabled={!selChecked.size}
            onClick={() => {
              setSelected((s) => s.filter((l) => !selChecked.has(l.key)));
              setSelChecked(new Set());
            }}
          >
            × 삭제
          </button>
        </div>
        {selected.length === 0 ? (
          <p className="rounded-lg border border-dashed border-line px-4 py-5 text-center text-[13px] text-sub">검색 결과에서 상품을 체크하고 [추가]를 누르세요.</p>
        ) : (
          <ul className="divide-y divide-line rounded-lg border border-line">
            {selected.map((l) => (
              <li key={l.key} className="flex items-center gap-3 px-3 py-2 text-[13px]">
                <input
                  type="checkbox"
                  aria-label={`${l.productName} 선택`}
                  checked={selChecked.has(l.key)}
                  onChange={(e) =>
                    setSelChecked((s) => {
                      const n = new Set(s);
                      if (e.target.checked) n.add(l.key);
                      else n.delete(l.key);
                      return n;
                    })
                  }
                />
                <span className="min-w-0 flex-1">
                  {l.productName} <span className="text-sub">{optLabel(l.optionName)}</span>
                </span>
                <span className="whitespace-nowrap">{l.quantity}개</span>
                <span className="w-[110px] text-right whitespace-nowrap">{won(l.unitPrice * l.quantity)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Dialog>
  );
}
