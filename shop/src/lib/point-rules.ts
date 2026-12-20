// 주문서 적립금 사용 한도 (최소 보유액 · 최소 상품 금액 · 최대 사용액 · 사용 단위 절사). 값은 설정(points)에서 읽는다.
// 서버와 주문서 화면이 같은 함수를 쓴다.
// 원본은 화면은 쿠폰 전 금액, 서버는 쿠폰 후 금액으로 '10만원 이상'을 따져 경계에서 엇갈렸다. 여기서는 둘 다 쿠폰 후 상품 금액.

export type PointRule = { minUse: number; minOrder: number; maxUse: number; unit: number };

export type PointLimit = { max: number; reason: string | null };

export function pointLimit(
  rule: PointRule,
  input: {
    /** 지금 쓸 수 있는 적립금 */
    available: number;
    /** 쿠폰 할인 뒤 상품 금액 (배송비 제외) */
    itemsAfterCoupon: number;
    /** 적립금 쓰기 전 결제 금액 (배송비 포함) */
    payBeforePoints: number;
    /** 최소 결제 금액 */
    minPayment: number;
  },
): PointLimit {
  const won = (n: number) => `${n.toLocaleString()}원`;
  if (input.available <= 0) return { max: 0, reason: "쓸 수 있는 적립금이 없습니다." };
  if (input.available < rule.minUse) return { max: 0, reason: `적립금은 ${won(rule.minUse)} 이상 모이면 쓸 수 있습니다.` };
  if (rule.minOrder > 0 && input.itemsAfterCoupon < rule.minOrder) return { max: 0, reason: `상품 금액(쿠폰 적용 후) ${won(rule.minOrder)} 이상 주문에 쓸 수 있습니다.` };
  let max = Math.min(input.available, input.itemsAfterCoupon, input.payBeforePoints - input.minPayment);
  if (rule.maxUse > 0) max = Math.min(max, rule.maxUse);
  const unit = rule.unit > 0 ? rule.unit : 1;
  max = Math.max(0, Math.floor(max / unit) * unit);
  return { max, reason: max > 0 ? null : "이 주문에는 적립금을 쓸 수 없습니다." };
}
