// 배송비 계산 (서버·화면 공용, 부수효과 없음). 장바구니·주문 생성·주문 금액 다시 계산(lib/exchange-calc.ts)이 이 함수 하나를 같이 쓴다.
//
// 상품별 배송비 (products.shipping_type)
// - default: 쇼핑몰 기본 배송비를 따른다
// - free   : 무료배송 상품. 담긴 상품이 모두 무료배송 상품이면 기본 배송비가 붙지 않는다
// - extra  : 개별 배송비 추가 (부피가 큰 상품 등). 주문 줄마다 한 번, 수량과 상관없이 붙는다.
//            기본 배송비와 따로 더하고, 무료배송 기준을 넘어도·배송비 무료 쿠폰을 써도 빠지지 않는다
//
// 기본 배송비는 (가) 모든 상품이 무료배송 상품이거나 (나) 상품 금액이 무료배송 기준 이상이면 0, 그 밖에는 설정의 기본 배송비.
// 무료배송 기준은 무료배송 상품 금액까지 더한 전체 상품 금액으로 따진다.
import { shippingFeeFor } from "@/lib/server/pricing";

export type ShippingType = "default" | "free" | "extra";
export const SHIPPING_TYPES: ShippingType[] = ["default", "free", "extra"];

export type ShipLine = { shippingType?: string | null; shippingExtra?: number | null };

export type ShippingParts = {
  /** 기본 배송비 (무료배송 기준·무료배송 상품 반영) */
  base: number;
  /** 상품 개별 배송비 합계 */
  extra: number;
};

/** lines: 배송할 상품 줄, basis: 무료배송 기준과 견줄 상품 금액 */
export function shippingParts(policy: { baseFee: number; freeThreshold: number }, lines: ShipLine[], basis: number): ShippingParts {
  if (!lines.length) return { base: 0, extra: 0 };
  const allFree = lines.every((l) => l.shippingType === "free");
  const base = allFree ? 0 : shippingFeeFor(policy, basis);
  const extra = lines.reduce((s, l) => s + (l.shippingType === "extra" ? Math.max(0, l.shippingExtra ?? 0) : 0), 0);
  return { base, extra };
}

/**
 * 주문 줄에 남길 개별 배송비. 개별 배송비 상품의 본상품(선택옵션) 줄에만 붙고, 같이 담은 추가옵션 줄에는 붙지 않는다
 */
export const lineShippingExtra = (kind: string, shippingType: string, shippingExtra: number) =>
  shippingType === "extra" && kind !== "supply" ? Math.max(0, shippingExtra) : 0;

/** 주문에 남긴 배송비 정책(orders.shipping_policy)에 적힌 '배송비 무료 쿠폰으로 면제한 기본 배송비' */
export function shippingCouponOf(order: { shippingPolicy: unknown }): number {
  const n = (order.shippingPolicy as { shippingCoupon?: unknown } | null)?.shippingCoupon;
  return typeof n === "number" && n > 0 ? Math.floor(n) : 0;
}

/** 상품 화면의 배송비 한 줄 */
export function productShippingText(p: { shippingType: string; shippingExtra: number }, policy: { baseFee: number; freeThreshold: number }): string {
  const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;
  if (p.shippingType === "free") return "무료배송";
  const base =
    policy.freeThreshold === 0 || policy.baseFee === 0 ? "무료배송" : `${won(policy.baseFee)} (${won(policy.freeThreshold)} 이상 구매 시 무료)`;
  if (p.shippingType === "extra" && p.shippingExtra > 0) return `${base} + 이 상품 개별 배송비 ${won(p.shippingExtra)}`;
  return base;
}
