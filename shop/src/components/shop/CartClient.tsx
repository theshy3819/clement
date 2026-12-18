"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ApiError, api, notifyCartChanged } from "@/lib/client/api";
import { won } from "@/lib/format";
import { gradeCartPreview } from "@/lib/grade-calc";
import { MAX_QTY_PER_ITEM } from "@/lib/server/pricing";
import { qtyHint } from "@/lib/qty-rules";
import type { CartLine, CartView } from "@/lib/shop-types";
import { CloseIcon } from "../icons";
import { QuantityStepper } from "./QuantityStepper";
import { EmptyState, Skeleton, SummaryRows, btn } from "./ui";
import { thumbSrc } from "@/lib/image";

/** shopName: 사진이 없는 상품 칸에 대신 적는 쇼핑몰 이름 */
export function CartClient({ shopName }: { shopName: string }) {
  const [cart, setCart] = useState<CartView | null>(null);
  const [pending, setPending] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const apply = useCallback((c: CartView) => {
    setCart(c);
    notifyCartChanged(c.lines.reduce((s, l) => s + l.quantity, 0));
  }, []);

  const load = useCallback(() => {
    api<{ cart: CartView }>("/api/cart")
      .then(({ cart }) => {
        setError(null);
        setCart(cart);
      })
      .catch(() => setError("장바구니를 불러오지 못했습니다."));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const mutate = async (line: CartLine, quantity: number | null) => {
    setPending(line.itemId);
    setError(null);
    try {
      const { cart } = await api<{ cart: CartView }>(`/api/cart/items/${line.itemId}`, {
        method: quantity === null ? "DELETE" : "PATCH",
        body: quantity === null ? undefined : { quantity },
      });
      apply(cart);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "잠시 후 다시 시도해 주세요.");
    } finally {
      setPending(null);
    }
  };

  if (!cart) {
    return error ? (
      <div className="py-20 text-center">
        <p role="alert" className="text-[15px] font-bold text-ink">
          {error}
        </p>
        <p className="mt-1.5 text-[13px] text-sub">인터넷 연결을 확인한 뒤 다시 시도해 주세요.</p>
        <button
          type="button"
          onClick={() => {
            setError(null);
            load();
          }}
          className={`${btn.outline} mt-6 h-11 text-[14px]`}
        >
          다시 불러오기
        </button>
      </div>
    ) : (
      <div className="space-y-3" aria-busy="true" aria-label="장바구니를 불러오는 중">
        <Skeleton className="h-28" />
        <Skeleton className="h-28" />
      </div>
    );
  }

  if (!cart.lines.length) {
    return <EmptyState title="장바구니가 비어 있습니다" desc="마음에 드는 상품을 담아보세요." action={{ href: "/", label: "쇼핑 계속하기" }} />;
  }

  const blocked = cart.lines.filter((l) => !l.available);
  /** 같은 상품의 다른 선택옵션 줄 수량 합계 (수량 제한은 상품 단위로 따진다) */
  const othersQty = (line: CartLine) =>
    cart.lines.filter((l) => l.productId === line.productId && l.kind === "option" && l.itemId !== line.itemId).reduce((s, l) => s + l.quantity, 0);

  // 회원 등급가: 주문서와 같은 함수로 계산한다 (lib/grade-calc.ts). 비회원·할인 없는 등급은 cart.grade 가 없어 아무것도 바뀌지 않는다
  const graded = gradeCartPreview(cart.lines, cart.grade?.discountPercent ?? 0);

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_320px] lg:items-start">
      <div>
        {error && (
          <p role="alert" className="mb-3 rounded-lg bg-[#fff1f1] px-4 py-3 text-[13px] text-[#e5484d]">
            {error}
          </p>
        )}
        {blocked.length > 0 && (
          <p className="mb-3 rounded-lg bg-[#fff8e6] px-4 py-3 text-[13px] text-[#9a6700]">
            {blocked.every((l) => l.limitIssue) ? "지금 수량으로는 주문할 수 없는 상품이 있어요. 수량을 조정하거나 삭제해 주세요." : "품절되었거나 재고가 부족한 상품이 있어요. 수량을 조정하거나 삭제해 주세요."}
          </p>
        )}
        <ul className="divide-y divide-line border-y border-line">
          {cart.lines.map((l, i) => {
            const busy = pending === l.itemId;
            // 등급가는 지금 주문할 수 있는 줄에만 보여 준다 (요약의 등급 할인과 같은 범위)
            const member = l.available && graded.lines[i].gradeDiscount > 0 ? graded.lines[i] : null;
            // 수량 범위: 재고·옵션당 한도와 상품의 최소·최대 수량 (추가옵션 줄은 상품 수량 제한을 받지 않는다)
            const others = l.kind === "option" ? othersQty(l) : 0;
            const stockMax = Math.max(l.quantity > l.stock ? l.quantity : 1, Math.min(l.stock, MAX_QTY_PER_ITEM));
            const qtyMax = l.kind === "option" && l.maxQty > 0 ? Math.max(1, Math.min(stockMax, l.maxQty - others)) : stockMax;
            const qtyMin = l.kind === "option" ? Math.max(1, l.minQty - others) : 1;
            const hint = l.kind === "option" ? qtyHint(l) : null;
            return (
              <li key={l.itemId} className={`flex gap-3 py-4 transition-opacity ${busy ? "opacity-50" : ""}`}>
                <Link
                  href={`/product/${l.productId}`}
                  className="grid h-24 w-24 shrink-0 place-items-center overflow-hidden rounded-lg px-1 text-center font-logo text-[13px] italic text-black/20"
                  style={{ background: l.tone }}
                >
                  {l.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={thumbSrc(l.imageUrl)} alt="" decoding="async" className="h-full w-full rounded-lg object-cover" />
                  ) : (
                    <span className="line-clamp-2 break-all" aria-hidden>
                      {shopName}
                    </span>
                  )}
                </Link>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <Link href={`/product/${l.productId}`} className="line-clamp-2 text-[14px] font-semibold text-ink">
                      {l.productName}
                    </Link>
                    <button
                      type="button"
                      aria-label={`${l.productName} 삭제`}
                      disabled={busy}
                      onClick={() => mutate(l, null)}
                      className="-m-1 p-1 text-[#999] hover:text-ink"
                    >
                      <CloseIcon width={18} height={18} />
                    </button>
                  </div>
                  <p className="mt-0.5 text-[12px] text-sub">
                    {l.kind === "supply" ? "추가상품" : "옵션"}: {l.optionName}
                  </p>
                  {!l.available && (
                    <p className="mt-1 text-[12px] font-semibold text-[#e5484d]">
                      {l.needsMain ? "본상품과 함께만 살 수 있어요" : l.stock <= 0 ? "품절" : l.quantity > l.stock ? `재고 ${l.stock}개 남음` : (l.limitIssue ?? "지금은 살 수 없는 상품이에요")}
                    </p>
                  )}
                  {l.available && hint && <p className="mt-1 text-[12px] text-sub">{hint}</p>}
                  {l.shippingExtra > 0 && <p className="mt-1 text-[12px] text-sub">개별 배송비 {won(l.shippingExtra)}</p>}
                  <div className="mt-2.5 flex items-center justify-between">
                    <QuantityStepper
                      size="sm"
                      value={l.quantity}
                      min={qtyMin}
                      max={qtyMax}
                      disabled={busy || l.stock <= 0}
                      onChange={(q) => mutate(l, q)}
                    />
                    {member ? (
                      <div className="text-right">
                        <p className="text-[12px] font-semibold text-brand">
                          {cart.grade?.name} 등급가{l.quantity > 1 ? ` · 개당 ${won(member.unitPrice)}` : ""}
                        </p>
                        <p className="text-[15px] font-bold text-ink">
                          <span className="mr-1.5 text-[12px] font-normal text-[#aaa] line-through">{won(l.lineTotal)}</span>
                          {won(member.lineTotal)}
                        </p>
                      </div>
                    ) : (
                      <p className="text-[15px] font-bold text-ink">{won(l.lineTotal)}</p>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      <aside className="rounded-xl border border-line p-5 lg:sticky lg:top-24">
        {/* 상품금액·무료배송 기준은 등급 할인 전 금액 그대로, 등급 할인은 따로 한 줄 (주문서와 같은 모양) */}
        <SummaryRows
          subtotal={cart.subtotal}
          gradeDiscount={graded.discount}
          shippingFee={cart.shippingFee}
          productExtraFee={cart.shippingExtra}
          total={cart.total - graded.discount}
          freeThreshold={cart.freeShippingThreshold}
        />
        {cart.orderable ? (
          <Link href="/checkout" className={`${btn.brand} mt-5 w-full`}>
            주문하기
          </Link>
        ) : (
          <button type="button" disabled className={`${btn.brand} mt-5 w-full`}>
            주문할 수 없는 상품이 있어요
          </button>
        )}
      </aside>
    </div>
  );
}
