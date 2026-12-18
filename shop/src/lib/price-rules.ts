// 판매가 계산 (가격 칸을 덮어쓰지 않고 읽을 때 계산한다). 서버·클라이언트 공용.
//
// - price 는 정가(시중가), salePrice 는 상시 할인가.
// - 기간 할인(saleType/saleValue/saleStart/saleEnd) 이 지금 기간 안이면 정가에서 깎은 값을 판매가로 쓴다.
//   시작만 있으면 무기한, 끝만 있으면 바로 시작 (원본 그대로). 둘 다 없으면 쓰지 않는다.
// - 원본은 이 값을 상품 판매가 컬럼에 덮어써서, 기간이 끝나면 관리자가 넣어 둔 상시 할인가까지 정가로 되돌리는 문제가 있었다.
//   여기서는 아무것도 덮어쓰지 않으므로 기간 밖에서는 상시 할인가가 그대로 쓰인다.

export type SaleType = "none" | "amount" | "percent";

export type PriceFields = {
  price: number;
  salePrice: number | null;
  saleType: string;
  saleValue: number;
  saleStart: Date | string | null;
  saleEnd: Date | string | null;
};

const time = (d: Date | string | null) => (d == null ? null : new Date(d).getTime());

/** 기간 할인이 지금 걸려 있는지 */
export function periodSaleActive(p: PriceFields, now = Date.now()): boolean {
  if (p.saleType !== "amount" && p.saleType !== "percent") return false;
  if (p.saleValue <= 0) return false;
  const start = time(p.saleStart);
  const end = time(p.saleEnd);
  if (start == null && end == null) return false;
  return (start == null || now >= start) && (end == null || now <= end);
}

/** 기간 할인가 (기간과 상관없이 설정값으로 계산) */
export function periodSalePrice(p: Pick<PriceFields, "price" | "saleType" | "saleValue">): number {
  const raw = p.saleType === "amount" ? p.price - p.saleValue : Math.round((p.price * (100 - p.saleValue)) / 100);
  return Math.max(0, raw);
}

/** 지금 판매가 */
export function effectivePrice(p: PriceFields, now = Date.now()): number {
  if (periodSaleActive(p, now)) return periodSalePrice(p);
  return p.salePrice ?? p.price;
}

/**
 * 선택옵션 추가금: 상품이 할인 중이면 추가금에도 같은 할인율을 적용해 10원 단위로 반올림한다.
 * 예) 30% 할인 상품의 +50,000원 옵션 → +35,000원. 0 이하 추가금과 추가옵션(supply)에는 쓰지 않는다.
 */
export function optionSurcharge(price: number, sellingPrice: number, delta: number): number {
  if (delta <= 0 || price <= 0 || sellingPrice <= 0 || sellingPrice >= price) return delta;
  const pct = Math.round((1 - sellingPrice / price) * 100);
  return Math.round((delta * (100 - pct)) / 100 / 10) * 10;
}

/** 옵션 한 줄의 단가: 선택옵션 = 판매가 + 추가금(할인 반영), 추가옵션 = 그 옵션 가격 */
export function variantUnitPrice(kind: string, price: number, sellingPrice: number, delta: number): number {
  return kind === "supply" ? delta : sellingPrice + optionSurcharge(price, sellingPrice, delta);
}

// ---------------------------------------------------------------- 고객 혜택

/**
 * 지금 걸 수 있는 혜택 하나. 대상은 mode 로 줄였다: all 전체 · in productIds 만 · out productIds 빼고 전체.
 * (분류 혜택은 서버가 그 분류 상품들의 id 로 바꿔 넣는다)
 */
export type BenefitRule = {
  id: number;
  name: string;
  startsAt: string;
  /** null 이면 끝나는 날이 없는 상시 혜택 */
  endsAt: string | null;
  type: "amount" | "percent";
  value: number;
  unit: number;
  rounding: "round" | "floor" | "ceil";
  mode: "all" | "in" | "out";
  productIds: number[];
};

/** 혜택가: 정가에서 깎고 단위에 맞춰 반올림·내림·올림, 0 ~ 정가 */
export function benefitCalc(base: number, r: Pick<BenefitRule, "type" | "value" | "unit" | "rounding">): number {
  const raw = r.type === "amount" ? base - r.value : (base * (100 - r.value)) / 100;
  const n = raw / r.unit;
  const q = r.rounding === "floor" ? Math.floor(n + 1e-9) : r.rounding === "ceil" ? Math.ceil(n - 1e-9) : Math.round(n);
  return Math.min(base, Math.max(0, q * r.unit));
}

/**
 * 상품에서 '고객 혜택 적용 안 함'으로 둔 것(excluded)을 혜택 대상에서 뺀다.
 * 전체 → excluded 빼고 전체, 특정 상품·분류 → 목록에서 지움, 제외 상품 → 제외 목록에 더함
 */
export function withoutProducts(mode: BenefitRule["mode"], productIds: number[], excluded: number[]): Pick<BenefitRule, "mode" | "productIds"> {
  if (!excluded.length) return { mode, productIds };
  if (mode === "all") return { mode: "out", productIds: excluded };
  const skip = new Set(excluded);
  if (mode === "in") return { mode, productIds: productIds.filter((id) => !skip.has(id)) };
  return { mode, productIds: [...new Set([...productIds, ...excluded])] };
}

const appliesTo = (r: BenefitRule, productId: number) => (r.mode === "all" ? true : r.mode === "in" ? r.productIds.includes(productId) : !r.productIds.includes(productId));

/** 이 상품에 지금 걸리는 혜택 중 가장 싼 값 */
export function bestBenefit(rules: BenefitRule[], productId: number, base: number, now = Date.now()): { price: number; rule: BenefitRule } | null {
  let best: { price: number; rule: BenefitRule } | null = null;
  if (base <= 0) return null;
  for (const r of rules) {
    if (now < Date.parse(r.startsAt) || (r.endsAt !== null && now > Date.parse(r.endsAt)) || !appliesTo(r, productId)) continue;
    const price = benefitCalc(base, r);
    if (!best || price < best.price) best = { price, rule: r };
  }
  return best;
}

export type Selling = {
  /** 지금 판매가 */
  price: number;
  /** 할인이 끝나는 때 (기간 할인·혜택이 이긴 경우), 상시 할인이면 null */
  endsAt: string | null;
  /** 혜택이 판매가를 정했으면 그 혜택 */
  benefit: { id: number; name: string } | null;
};

/**
 * 최종 판매가 = min(혜택가 중 최저, 상품 자체 판매가(기간 할인 또는 상시 할인가)). 중복 할인은 없다.
 * 이긴 쪽의 종료 시각을 함께 준다 (혜택으로 깎인 상품도 '기간한정' 종료 시각을 보여 줄 수 있게). 상시 혜택이면 null.
 */
export function sellingPrice(p: PriceFields & { id: number }, rules: BenefitRule[], now = Date.now()): Selling {
  const own = effectivePrice(p, now);
  const b = bestBenefit(rules, p.id, p.price, now);
  if (b && b.price < own) return { price: b.price, endsAt: b.rule.endsAt, benefit: { id: b.rule.id, name: b.rule.name } };
  const period = periodSaleActive(p, now) && own < p.price;
  return { price: own, endsAt: period && p.saleEnd ? new Date(p.saleEnd).toISOString() : null, benefit: null };
}
