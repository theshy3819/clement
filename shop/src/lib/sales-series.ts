import { CARD_METHODS } from "./shop-types";

/**
 * 매출현황의 결제수단 계열 (순서·색 고정. 표·목록·차트·CSV 가 이 목록 하나를 따른다).
 * methods = 이 계열에 드는 결제수단 코드. null 은 '어느 계열에도 들지 않은 나머지' (가져온 주문의 옛 결제수단 등).
 * 결제수단을 더하거나 계열을 나누려면 이 목록만 고치면 된다 — 집계 SQL 은 목록에서 만든다 (계열을 다 더하면 순매출)
 */
export const PAY_SERIES = [
  { key: "card", label: "카드결제", color: "#257de0", methods: CARD_METHODS as readonly string[] },
  { key: "bank", label: "무통장입금", color: "#00b894", methods: ["bank"] as readonly string[] },
  { key: "etc", label: "기타", color: "#f47230", methods: null },
] as const;

export type PaySeriesKey = (typeof PAY_SERIES)[number]["key"];

/** 결제수단 코드 → 계열 */
export function paySeriesOf(method: string): PaySeriesKey {
  return PAY_SERIES.find((s) => s.methods?.includes(method))?.key ?? "etc";
}
