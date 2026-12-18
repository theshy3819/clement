"use client";

// 브라우저 → 우리 API 호출 헬퍼. 서버의 { error: { code, message } } 를 ApiError 로 바꾼다.

import type { MyGrade } from "@/lib/grade-calc";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(path, {
    method: init?.method ?? (init?.body ? "POST" : "GET"),
    headers: init?.body ? { "Content-Type": "application/json" } : undefined,
    body: init?.body ? JSON.stringify(init.body) : undefined,
    cache: "no-store",
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const err = json?.error ?? {};
    throw new ApiError(res.status, err.code ?? "UNKNOWN", err.message ?? "요청을 처리하지 못했습니다.", err.details);
  }
  return json as T;
}

// ---- 장바구니 개수 동기화 (헤더 배지 등) ----

const CART_EVENT = "cart:changed";

export const notifyCartChanged = (count?: number) =>
  window.dispatchEvent(new CustomEvent(CART_EVENT, { detail: count }));

export const onCartChanged = (fn: (count?: number) => void) => {
  const handler = (e: Event) => fn((e as CustomEvent<number | undefined>).detail);
  window.addEventListener(CART_EVENT, handler);
  return () => window.removeEventListener(CART_EVENT, handler);
};

// ---- 로그인 상태 동기화 (헤더 등) ----

/** newAnswers: 아직 읽지 않은 문의 답변 수 (1:1 문의 + 상품문의) */
export type Me = { name: string; email: string; phone: string; marketingAgreed: boolean; newAnswers?: number; grade?: MyGrade | null };

const AUTH_EVENT = "auth:changed";
let meInflight: Promise<Me | null> | null = null;

// 내 등급 (등급가 표시용). /api/me 를 받을 때마다 여기에 담아 둔다. 읽는 쪽은 lib/client/my-grade.ts 의 useMyGrade
let gradeNow: MyGrade | null | undefined;
const gradeSubs = new Set<() => void>();
function setGrade(g: MyGrade | null) {
  const same = gradeNow !== undefined && gradeNow?.name === g?.name && gradeNow?.discountPercent === g?.discountPercent;
  if (same) return;
  gradeNow = g;
  for (const fn of gradeSubs) fn();
}
export const gradeStore = {
  /** 아직 모르면(받기 전) null */
  get: () => gradeNow ?? null,
  /** /api/me 를 한 번이라도 받았는지 */
  known: () => gradeNow !== undefined,
  subscribe: (fn: () => void) => {
    gradeSubs.add(fn);
    return () => void gradeSubs.delete(fn);
  },
};

/** 여러 컴포넌트가 동시에 불러도 /api/me 요청은 한 번만 보낸다 */
export function fetchMe(): Promise<Me | null> {
  meInflight ??= api<{ customer: Me | null }>("/api/me")
    .then((r) => {
      setGrade(r.customer?.grade ?? null);
      return r.customer;
    })
    .catch(() => null)
    .finally(() => setTimeout(() => (meInflight = null), 0));
  return meInflight;
}

export const notifyAuthChanged = () => window.dispatchEvent(new Event(AUTH_EVENT));

export const onAuthChanged = (fn: () => void) => {
  window.addEventListener(AUTH_EVENT, fn);
  return () => window.removeEventListener(AUTH_EVENT, fn);
};
