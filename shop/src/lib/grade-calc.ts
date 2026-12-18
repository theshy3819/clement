// 회원 등급 계산 (서버·주문서 화면 공용, 부수효과 없음).
//
// 등급 할인 규칙
// - 등급 할인율(%)은 주문상품 단가에 건다: 개당 할인 = floor(단가 × 할인율 / 100). 단가에서 바로 뺀다.
//   → 부분 취소·반품은 그 상품의 (할인된) 단가 × 수량만큼만 빠지므로 할인도 상품 단위로 정확히 같이 빠진다.
// - 고객 혜택(lib/price-rules.ts)이 판매가를 정한 상품에는 걸지 않는다 (그 상품의 추가옵션 줄 포함). 중복 할인 없음.
// - 쿠폰보다 먼저 계산한다. 쿠폰·적립금의 최소 주문 금액과 할인 상한은 등급 할인 뒤 금액으로 따진다.
// - 배송비(무료배송 기준)는 등급 할인 전 상품 금액으로 따진다 (등급 할인 때문에 배송비가 새로 붙지 않게).
//
// 등급 산정 규칙
// - 자동 등급: 누적 구매액·구매 횟수 기준을 모두 채운 등급 중 가장 높은(sort 가 큰) 등급.
// - 기준이 둘 다 0 인 등급은 수동 지정 전용이라 자동 산정에서 빠진다.

export type GradeRule = { id: number; name: string; sort: number; minSpend: number; minOrders: number; discountPercent: number; pointRateBp: number };

export type GradeStats = {
  /** 누적 구매액 (결제 금액 − 환불 금액) */
  spent: number;
  /** 배송완료된 주문 수 */
  orders: number;
};

/** 수동 지정 전용 등급인지 (자동 승급 기준이 없다) */
export const isManualGrade = (g: Pick<GradeRule, "minSpend" | "minOrders">) => g.minSpend <= 0 && g.minOrders <= 0;

const meets = (g: GradeRule, s: GradeStats) => s.spent >= g.minSpend && s.orders >= g.minOrders;

/** 자동 산정 등급: 기준을 채운 등급 중 가장 높은 것. 없으면 null */
export function resolveGrade(grades: GradeRule[], stats: GradeStats): GradeRule | null {
  let best: GradeRule | null = null;
  for (const g of grades) {
    if (isManualGrade(g) || !meets(g, stats)) continue;
    if (!best || g.sort > best.sort || (g.sort === best.sort && g.id > best.id)) best = g;
  }
  return best;
}

export type NextGrade = { grade: GradeRule; spendLeft: number; ordersLeft: number };

/**
 * 다음 등급: 지금 등급보다 높은 자동 등급 중 아직 채우지 못한 가장 낮은 등급과 남은 구매액·횟수.
 * 더 올라갈 등급이 없으면 null
 */
export function nextGrade(grades: GradeRule[], current: Pick<GradeRule, "sort"> | null, stats: GradeStats): NextGrade | null {
  const above = grades
    .filter((g) => !isManualGrade(g) && (current == null || g.sort > current.sort) && !meets(g, stats))
    .sort((a, b) => a.sort - b.sort || a.id - b.id);
  const g = above[0];
  if (!g) return null;
  return { grade: g, spendLeft: Math.max(0, g.minSpend - stats.spent), ordersLeft: Math.max(0, g.minOrders - stats.orders) };
}

/** 개당 등급 할인 */
export const gradeUnitDiscount = (unitPrice: number, percent: number) => (percent > 0 && unitPrice > 0 ? Math.floor((unitPrice * Math.min(percent, 99)) / 100) : 0);

export type GradeLine = {
  unitPrice: number;
  /** 단가 중 선택옵션 추가금 */
  optionPrice: number;
  quantity: number;
  lineTotal: number;
  /** 고객 혜택이 판매가를 정한 상품의 줄 (등급 할인을 걸지 않는다) */
  benefitPriced?: boolean;
};

/**
 * 장바구니 줄에 등급 할인을 건다. 단가·줄 합계가 할인 뒤 금액으로 바뀌고, 줄마다 개당 할인(gradeDiscount)이 붙는다.
 * discount = 할인 합계. 할인율이 0 이면 줄은 그대로다 (gradeDiscount 0).
 * 선택옵션 추가금도 같은 비율로 줄인다 (판매가 = 단가 − 추가금 관계가 그대로 남게).
 */
export function applyGradeDiscount<T extends GradeLine>(lines: T[], percent: number): { lines: (T & { gradeDiscount: number })[]; discount: number } {
  let discount = 0;
  const out = lines.map((l) => {
    const d = l.benefitPriced ? 0 : gradeUnitDiscount(l.unitPrice, percent);
    if (!d) return { ...l, gradeDiscount: 0 };
    const unitPrice = l.unitPrice - d;
    const optionPrice = Math.min(unitPrice, Math.max(0, l.optionPrice - gradeUnitDiscount(l.optionPrice, percent)));
    discount += d * l.quantity;
    return { ...l, unitPrice, optionPrice, lineTotal: unitPrice * l.quantity, gradeDiscount: d };
  });
  return { lines: out, discount };
}

/** 화면에 등급가를 보여 줄 때 쓰는 내 등급 (할인율이 있는 등급만 내려 준다) */
export type MyGrade = { name: string; discountPercent: number };

/**
 * 등급가(개당): 등급 할인을 뺀 단가. 할인이 걸리지 않으면(할인율 0 · 고객 혜택가 상품) null.
 * 상품 화면·목록 카드가 쓴다. 주문 금액과 어긋나지 않게 applyGradeDiscount 를 그대로 부른다.
 * unitPrice 는 장바구니 줄의 단가와 같은 값이어야 한다 (선택옵션 = 판매가 + 추가금, 추가옵션 = 그 옵션 가격).
 */
export function gradeUnitPrice(unitPrice: number, percent: number, benefitPriced = false): number | null {
  const [l] = applyGradeDiscount([{ unitPrice, optionPrice: 0, quantity: 1, lineTotal: unitPrice, benefitPriced }], percent).lines;
  return l.gradeDiscount > 0 ? l.unitPrice : null;
}

/**
 * 장바구니 화면의 등급가 미리보기. 줄은 모두 등급 할인 뒤 단가로 바꾸고(줄마다 gradeDiscount),
 * discount 는 지금 주문할 수 있는 줄만 더한다 — 주문서가 계산하는 등급 할인(applyGradeDiscount(주문 가능한 줄))과 같은 값이다.
 * 결제 예정 금액 = 장바구니 합계(total) − discount.
 */
export function gradeCartPreview<T extends GradeLine & { available: boolean }>(lines: T[], percent: number): { lines: (T & { gradeDiscount: number })[]; discount: number } {
  const all = applyGradeDiscount(lines, percent).lines;
  return { lines: all, discount: all.reduce((s, l) => s + (l.available ? l.gradeDiscount * l.quantity : 0), 0) };
}

/** 구매 적립금 = floor(실결제 상품 금액 × 적립률). 적립률은 1/100 % (150 = 1.5%) */
export const purchasePoints = (paidProductAmount: number, pointRateBp: number) =>
  pointRateBp > 0 && paidProductAmount > 0 ? Math.floor((paidProductAmount * pointRateBp) / 10000) : 0;

/** 적립률 표시: 150 → "1.5%" */
export const pointRateText = (bp: number) => `${(bp / 100).toFixed(2).replace(/\.?0+$/, "")}%`;

/** 등급 혜택 한 줄: "3% 할인 · 1.5% 적립". 혜택이 없으면 빈 문자열 */
export function gradeBenefitText(g: Pick<GradeRule, "discountPercent" | "pointRateBp">): string {
  return [g.discountPercent > 0 ? `${g.discountPercent}% 할인` : "", g.pointRateBp > 0 ? `구매 금액의 ${pointRateText(g.pointRateBp)} 적립` : ""].filter(Boolean).join(" · ");
}
