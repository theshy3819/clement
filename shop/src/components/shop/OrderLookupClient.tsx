"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { STORAGE } from "@/lib/app-keys";
import { formatPhone, phoneOk } from "@/lib/checkout";
import { ApiError, api } from "@/lib/client/api";
import type { OrderDetail } from "@/lib/shop-types";
import { ORDER_CHANGED_EVENT } from "./OptionChangeButton";
import { OrderDetailView } from "./OrderDetailView";
import { Field, btn, inputCls } from "./ui";

type Errors = { orderNo?: string; phone?: string };

export function OrderLookupClient() {
  const [orderNo, setOrderNo] = useState("");
  const [phone, setPhone] = useState("");
  const [order, setOrder] = useState<OrderDetail | null>(null);
  /** 결제 전 취소 버튼을 보일 주문인가 (비회원 주문, 또는 로그인한 본인의 주문) */
  const [canCancel, setCanCancel] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const result = useRef<HTMLDivElement>(null);

  // 방금 이 탭에서 넣은 주문이면 주문번호·휴대폰을 미리 채운다 (주문서가 남겨 둔 값. 이미 적은 칸은 건드리지 않는다)
  useEffect(() => {
    const t = window.setTimeout(() => {
      try {
        const last = JSON.parse(sessionStorage.getItem(STORAGE.lastOrder) ?? "null") as { orderNo?: unknown; phone?: unknown } | null;
        if (typeof last?.orderNo === "string") setOrderNo((v) => v || String(last.orderNo).slice(0, 64));
        if (typeof last?.phone === "string") setPhone((v) => v || formatPhone(String(last.phone)));
      } catch {
        // 남겨 둔 값이 없거나 읽을 수 없으면 빈 칸으로 둔다
      }
    }, 0);
    return () => window.clearTimeout(t);
  }, []);

  // 옵션 변경 뒤 바뀐 주문을 다시 그린다
  useEffect(() => {
    const on = (e: Event) => setOrder((e as CustomEvent<OrderDetail>).detail);
    window.addEventListener(ORDER_CHANGED_EVENT, on);
    return () => window.removeEventListener(ORDER_CHANGED_EVENT, on);
  }, []);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    const found: Errors = {};
    if (!orderNo.trim()) found.orderNo = "주문번호를 입력해 주세요.";
    if (!phone.trim()) found.phone = "주문할 때 적은 휴대폰 번호를 입력해 주세요.";
    else if (!phoneOk(phone)) found.phone = "휴대폰 번호를 확인해 주세요.";
    setErrors(found);
    if (found.orderNo || found.phone) {
      document.querySelector<HTMLElement>(`[name="${found.orderNo ? "orderNo" : "phone"}"]`)?.focus();
      return;
    }
    setBusy(true);
    try {
      const res = await api<{ order: OrderDetail; canCancel?: boolean }>("/api/orders/lookup", { body: { orderNo: orderNo.trim().toUpperCase(), phone } });
      setOrder(res.order);
      setCanCancel(res.canCancel === true);
      // 조회 결과로 눈길을 옮긴다 (모바일에서는 폼 아래에 있어 안 보일 수 있다)
      window.setTimeout(() => result.current?.focus(), 0);
    } catch (err) {
      setOrder(null);
      setError(
        err instanceof ApiError && err.status === 404
          ? "일치하는 주문이 없습니다. 주문번호와 휴대폰 번호를 확인해 주세요."
          : err instanceof ApiError
            ? err.message
            : "연결이 원활하지 않습니다. 잠시 후 다시 시도해 주세요.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-10 pb-10">
      <form onSubmit={onSubmit} noValidate className="space-y-4 rounded-xl border border-line p-5">
        <Field label="주문번호" required error={errors.orderNo}>
          <input
            name="orderNo"
            className={`${inputCls} font-mono uppercase placeholder:font-sans placeholder:normal-case`}
            placeholder="예: 20261208-7K3Q9XAB"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={64}
            value={orderNo}
            onChange={(e) => {
              setOrderNo(e.target.value);
              setErrors((x) => ({ ...x, orderNo: undefined }));
            }}
          />
        </Field>
        <Field label="주문자 휴대폰" required error={errors.phone}>
          <input
            name="phone"
            className={inputCls}
            type="tel"
            inputMode="numeric"
            autoComplete="tel"
            placeholder="010-0000-0000"
            value={phone}
            onChange={(e) => {
              setPhone(formatPhone(e.target.value));
              setErrors((x) => ({ ...x, phone: undefined }));
            }}
          />
        </Field>
        {error && (
          <p role="alert" className="rounded-lg bg-[#fff0f0] px-3 py-2.5 text-[13px] leading-5 text-[#d93036]">
            {error}
          </p>
        )}
        <button type="submit" disabled={busy} aria-busy={busy} className={`${btn.primary} w-full`}>
          {busy ? "조회 중…" : "조회하기"}
        </button>
        <p className="text-center text-[12px] leading-5 text-sub">주문번호는 주문 완료 화면과 주문 안내 메일에서 확인할 수 있어요. 회원 주문은 마이페이지에서도 볼 수 있습니다.</p>
      </form>
      <div ref={result} tabIndex={-1} className="outline-none" aria-label={order ? "조회한 주문" : undefined}>
        {/* 결제(입금) 전 주문이면 '주문 취소하고 장바구니로' 버튼이 함께 보인다 (주문 완료·결제 화면과 같다) */}
        {order && <OrderDetailView order={order} canCancel={canCancel} />}
      </div>
    </div>
  );
}
