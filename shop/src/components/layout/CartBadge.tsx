"use client";

import { useEffect, useState } from "react";
import { api, onAuthChanged, onCartChanged } from "@/lib/client/api";
import type { CartView } from "@/lib/shop-types";

// 헤더·하단탭 배지가 동시에 마운트돼도 요청은 한 번만 보낸다.
let inflight: Promise<number> | null = null;
const fetchCount = () =>
  (inflight ??= api<{ cart: CartView }>("/api/cart")
    .then(({ cart }) => cart.lines.reduce((s, l) => s + l.quantity, 0))
    .finally(() => setTimeout(() => (inflight = null), 500)));

/** 장바구니 수량 배지. 담기/수정 시 notifyCartChanged() 로 갱신된다. */
export function CartBadge({ className = "" }: { className?: string }) {
  const [count, setCount] = useState(0);

  useEffect(() => {
    const load = () =>
      fetchCount()
        .then(setCount)
        .catch(() => {});
    load();
    const offCart = onCartChanged((n) => (typeof n === "number" ? setCount(n) : load()));
    // 로그인하면 회원 장바구니와 합쳐지고, 로그아웃하면 비워지므로 다시 읽는다
    const offAuth = onAuthChanged(() => {
      inflight = null;
      load();
    });
    return () => {
      offCart();
      offAuth();
    };
  }, []);

  if (count === 0) return null;
  return (
    <span
      className={`grid h-4 min-w-4 place-items-center rounded-full bg-brand px-1 text-[10px] font-bold leading-none text-on-brand ${className}`}
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}
