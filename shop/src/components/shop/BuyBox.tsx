"use client";

// 상품 상세의 구매 상자 (옵션 선택)
// - 선택옵션: 단계별로 차례로 고른다 (앞 단계를 고르면 다음 단계 항목이 나온다). 마지막 단계를 고르면 아래 '선택한 상품' 목록에 한 줄이 생긴다.
// - 추가옵션: 선택옵션을 하나 이상 고른 뒤에 고를 수 있다 (옵션 없는 상품은 바로). 본상품과 함께만 담긴다.
// - 목록의 줄마다 수량을 바꾸고, 장바구니·바로구매는 목록 전체를 한 번에 담는다.
// - 판매 조건: 상품의 최소·최대 수량은 고른 선택옵션 수량을 모두 더해 따진다 (lib/qty-rules.ts. 서버가 담을 때 다시 확인한다).
//   가격 문의 상품은 구매 버튼 대신 상품 문의로 안내한다.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ApiError, api, notifyCartChanged } from "@/lib/client/api";
import { pixelContents, pixelTrack } from "@/lib/client/pixel";
import type { ProductDetail } from "@/lib/commerce";
import { useMyGrade } from "@/lib/client/my-grade";
import { won } from "@/lib/format";
import { gradeUnitPrice } from "@/lib/grade-calc";
import { MAX_QTY_PER_ITEM } from "@/lib/server/pricing";
import { qtyHint, qtyLimitIssue } from "@/lib/qty-rules";
import type { CartView } from "@/lib/shop-types";
import { QuantityStepper } from "./QuantityStepper";
import { RestockAlert } from "./RestockAlert";
import { btn } from "./ui";

type Picked = { id: string; kind: "option" | "supply"; label: string; price: number; stock: number; qty: number };

const selectCls =
  "h-11 w-full rounded-lg border border-line bg-white px-3 text-[14px] text-ink focus:border-brand focus:outline-none disabled:bg-[#f8f8fa] disabled:text-[#bbb]";

export function BuyBox({ product }: { product: ProductDetail }) {
  const router = useRouter();
  const subjects = product.optionSubjects;
  const hasOptions = subjects.length > 0;
  const base = product.variants[0];
  const limit = { minQty: Math.max(1, product.minQty ?? 1), maxQty: Math.max(0, product.maxQty ?? 0) };
  const hint = qtyHint(limit);
  /** 옵션 하나의 수량 한도: 재고 · 옵션당 한도 · 상품의 최대 수량 */
  const lineCap = (stock: number) => Math.min(stock, MAX_QTY_PER_ITEM, limit.maxQty > 0 ? limit.maxQty : MAX_QTY_PER_ITEM);
  const [picked, setPicked] = useState<Picked[]>(() =>
    // 옵션 없는 상품: 수량은 최소 수량에서 시작한다
    !hasOptions && base && base.stock > 0
      ? [{ id: base.id, kind: "option", label: product.name, price: base.price, stock: base.stock, qty: Math.max(1, Math.min(limit.minQty, lineCap(base.stock))) }]
      : [],
  );
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState<"cart" | "buy" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState(false);
  // 회원 등급가: 등급 할인이 있는 회원에게만 보인다 (비회원은 null → 아무것도 그리지 않는다).
  // 줄 단가(p.price)는 장바구니 줄의 단가와 같은 값이라 주문서의 등급 할인과 1원까지 같다 (lib/grade-calc.ts)
  const grade = useMyGrade();
  const memberUnit = (price: number) => (grade ? gradeUnitPrice(price, grade.discountPercent, product.benefitPriced) : null);

  const soldOut = product.soldOut || product.variants.every((v) => v.stock <= 0);
  const sellingPrice = product.salePrice ?? product.price;
  const hasMain = picked.some((p) => p.kind === "option");
  /** 고른 선택옵션 수량 합계 (id 를 주면 그 줄은 빼고) */
  const mainQty = (exceptId?: string) => picked.filter((p) => p.kind === "option" && p.id !== exceptId).reduce((s, p) => s + p.qty, 0);

  const update = (id: string, patch: Partial<Picked>) => setPicked((ps) => ps.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  const remove = (id: string) =>
    setPicked((ps) => {
      const next = ps.filter((p) => p.id !== id);
      // 본상품을 모두 빼면 추가옵션도 뺀다
      return next.some((p) => p.kind === "option") ? next : [];
    });

  function pick(item: Picked) {
    setError(null);
    setAdded(false);
    if (picked.some((p) => p.id === item.id)) {
      setError("이미 선택한 옵션입니다. 아래 목록에서 수량을 바꿔 주세요.");
      return;
    }
    setPicked((ps) => [...ps, item]);
  }

  /** 앞 단계까지 고른 값과 맞는 옵션들 */
  const matching = (level: number, values = chosen) =>
    product.variants.filter((v) => values.slice(0, level).every((x, i) => v.values[i] === x));

  function choose(level: number, value: string) {
    const next = [...chosen.slice(0, level), value];
    if (next.length < subjects.length) {
      setChosen(next);
      return;
    }
    const v = product.variants.find((x) => x.values.every((y, i) => y === next[i]));
    setChosen([]);
    if (!v || v.stock <= 0) return;
    // 처음 고르는 옵션은 최소 수량에서 시작한다. 더 고르는 옵션은 1개부터 (합계로 따진다)
    const already = mainQty();
    if (limit.maxQty > 0 && already >= limit.maxQty) {
      setError(`이 상품은 한 번에 최대 ${limit.maxQty}개까지 살 수 있습니다.`);
      return;
    }
    const room = limit.maxQty > 0 ? limit.maxQty - already : MAX_QTY_PER_ITEM;
    const qty = Math.max(1, Math.min(Math.max(1, limit.minQty - already), v.stock, MAX_QTY_PER_ITEM, room));
    pick({ id: v.id, kind: "option", label: v.values.join(" / "), price: v.price, stock: v.stock, qty });
  }

  const add = async (mode: "cart" | "buy") => {
    setError(null);
    if (!hasMain) {
      setError("옵션을 선택해 주세요.");
      return;
    }
    const issue = qtyLimitIssue(limit, mainQty());
    if (issue) {
      setError(`이 상품은 ${issue}`);
      return;
    }
    setBusy(mode);
    try {
      const { cart } = await api<{ cart: CartView }>("/api/cart/items", {
        body: { items: picked.map((p) => ({ variantId: Number(p.id), quantity: p.qty })) },
      });
      notifyCartChanged(cart.lines.reduce((s, l) => s + l.quantity, 0));
      const qty = picked.filter((p) => p.kind === "option").reduce((s, p) => s + p.qty, 0);
      pixelTrack("AddToCart", { ...pixelContents([{ id: product.id, quantity: qty }], total), content_name: product.name });
      if (mode === "buy") {
        // 비회원을 로그인 화면으로 보낼지는 주문서(/checkout)가 서버에서 정한다 (장바구니의 주문 버튼과 같은 길).
        // 방금 담은 상품·옵션·수량은 로그인하면 회원 장바구니로 넘어가 주문서에 그대로 나온다
        router.push("/checkout");
        return;
      }
      setAdded(true);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "잠시 후 다시 시도해 주세요.");
    } finally {
      setBusy(null);
    }
  };

  if (product.priceInquiry) {
    // 가격 문의 상품: 주문을 받지 않는다. 아래 상품 문의로 안내한다
    return (
      <div className="mt-6 rounded-lg bg-[#f8f8fa] px-4 py-4">
        <p className="text-[14px] font-semibold text-ink">가격은 문의로 안내해 드려요</p>
        <p className="mt-1 text-[13px] leading-5 text-sub">이 상품은 바로 주문할 수 없습니다. 상품 문의를 남겨 주시면 가격과 구매 방법을 알려 드립니다.</p>
        <a href="#qna" className={`${btn.brand} mt-4 w-full`}>
          상품 문의하기
        </a>
      </div>
    );
  }

  if (soldOut) {
    return (
      <>
        <button type="button" disabled className={`${btn.primary} mt-6 w-full`}>
          품절
        </button>
        <RestockAlert product={product} />
      </>
    );
  }

  const supplyGroups = [...new Set(product.supplies.map((s) => s.subject))];
  const total = picked.reduce((s, p) => s + p.price * p.qty, 0);
  const memberTotal = picked.reduce((s, p) => s + (memberUnit(p.price) ?? p.price) * p.qty, 0);

  return (
    <div className="mt-6">
      {hasOptions && (
        <div className="space-y-2">
          {subjects.map((subject, level) => {
            const enabled = level <= chosen.length;
            const last = level === subjects.length - 1;
            const values = enabled ? [...new Set(matching(level).map((v) => v.values[level]))] : [];
            return (
              <select
                key={subject}
                aria-label={subject}
                disabled={!enabled}
                value={chosen[level] ?? ""}
                onChange={(e) => e.target.value && choose(level, e.target.value)}
                className={selectCls}
              >
                <option value="">
                  {subject} 선택{!enabled ? ` (${subjects[level - 1]} 먼저)` : ""}
                </option>
                {values.map((val) => {
                  const group = matching(level + 1, [...chosen.slice(0, level), val]);
                  const out = group.every((v) => v.stock <= 0);
                  const v = last ? group[0] : null;
                  const diff = v ? v.price - sellingPrice : 0;
                  return (
                    <option key={val} value={val} disabled={out}>
                      {val}
                      {diff !== 0 ? ` (${diff > 0 ? "+" : "−"}${won(Math.abs(diff))})` : ""}
                      {out ? " · 품절" : v && v.stock <= 3 ? ` · ${v.stock}개 남음` : ""}
                    </option>
                  );
                })}
              </select>
            );
          })}
        </div>
      )}

      {supplyGroups.length > 0 && (
        <div className="mt-3 space-y-2">
          <p className="text-[13px] font-semibold text-ink">추가 구매</p>
          {supplyGroups.map((subject) => (
            <select
              key={subject}
              aria-label={subject}
              disabled={!hasMain}
              value=""
              onChange={(e) => {
                const s = product.supplies.find((x) => x.id === e.target.value);
                if (s && s.stock > 0) pick({ id: s.id, kind: "supply", label: `${s.subject}: ${s.item}`, price: s.price, stock: s.stock, qty: 1 });
              }}
              className={selectCls}
            >
              <option value="">
                {subject} 선택{!hasMain ? " (옵션 먼저)" : ""}
              </option>
              {product.supplies
                .filter((s) => s.subject === subject)
                .map((s) => (
                  <option key={s.id} value={s.id} disabled={s.stock <= 0}>
                    {s.item} ({won(s.price)}){s.stock <= 0 ? " · 품절" : ""}
                  </option>
                ))}
            </select>
          ))}
        </div>
      )}

      {picked.length > 0 && (
        <ul className="mt-4 space-y-2" aria-label="선택한 상품">
          {picked.map((p) => {
            const fixed = !hasOptions && p.kind === "option";
            return (
              <li key={p.id} className="rounded-lg bg-[#f8f8fa] px-4 py-3">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-[13px] text-ink">
                    {p.kind === "supply" && <span className="mr-1 rounded bg-white px-1 py-0.5 text-[11px] font-semibold text-sub">추가</span>}
                    {p.label}
                  </p>
                  {!fixed && (
                    <button type="button" onClick={() => remove(p.id)} aria-label={`${p.label} 빼기`} className="-mr-1 -mt-1 h-7 w-7 shrink-0 text-[16px] text-sub hover:text-ink">
                      ×
                    </button>
                  )}
                </div>
                <div className="mt-2 flex items-center justify-between">
                  <QuantityStepper
                    value={p.qty}
                    min={p.kind === "option" ? Math.max(1, limit.minQty - mainQty(p.id)) : 1}
                    max={p.kind === "option" && limit.maxQty > 0 ? Math.max(1, Math.min(p.stock, MAX_QTY_PER_ITEM, limit.maxQty - mainQty(p.id))) : Math.min(p.stock, MAX_QTY_PER_ITEM)}
                    onChange={(qty) => update(p.id, { qty })}
                  />
                  <p className="text-right text-[15px] font-bold text-ink">
                    {won(p.price * p.qty)}
                    {memberUnit(p.price) !== null && <span className="block text-[12px] font-semibold text-brand">회원가 {won(memberUnit(p.price)! * p.qty)}</span>}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {hint && <p className="mt-3 text-[12px] text-sub">{hint}</p>}

      <div className="mt-4 flex items-baseline justify-between">
        <span className="text-[13px] text-sub">총 상품금액</span>
        <span className="text-[20px] font-extrabold text-ink">{won(total)}</span>
      </div>
      {grade && memberTotal < total && (
        <div className="mt-1 flex items-baseline justify-between text-brand">
          <span className="text-[13px]">{grade.name} 회원가</span>
          <span className="text-[15px] font-bold">{won(memberTotal)}</span>
        </div>
      )}

      {error && (
        <p role="alert" className="mt-3 text-[13px] text-[#e5484d]">
          {error}
        </p>
      )}

      <div className="mt-4 grid grid-cols-2 gap-2">
        <button type="button" className={btn.outline} disabled={!!busy} onClick={() => add("cart")}>
          {busy === "cart" ? "담는 중…" : "장바구니"}
        </button>
        <button type="button" className={btn.brand} disabled={!!busy} onClick={() => add("buy")}>
          {busy === "buy" ? "이동 중…" : "바로 구매"}
        </button>
      </div>

      {added && (
        <div role="status" className="mt-3 flex items-center justify-between rounded-lg border border-brand/30 bg-brand-soft px-4 py-3 text-[13px]">
          <span className="font-semibold text-brand">장바구니에 담았습니다.</span>
          <Link href="/cart" className="font-bold text-ink underline underline-offset-4">
            장바구니 보기
          </Link>
        </div>
      )}

      {/* 품절된 옵션이 있으면 재입고 알림 신청 */}
      <RestockAlert product={product} />
    </div>
  );
}
