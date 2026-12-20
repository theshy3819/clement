// 쿠폰 할인 계산. 서버와 주문서 화면이 같은 함수를 쓴다.
// - 상품 쿠폰: 상품 하나(그 상품의 옵션·추가옵션 줄 전체)에 한 장
// - 주문서 쿠폰: 주문 하나에 한 장. 쿠폰을 쓸 수 있는 상품 금액에서 상품 쿠폰 할인을 뺀 금액이 상한
// - 할인 기준: before 정가(기간 할인·할인가 전) · after 지금 판매가. 어느 쪽이든 실제 결제할 상품 금액을 넘지 않는다
// - 쿠폰 제외 상품(products.coupon_excluded)의 줄은 계산에서 통째로 뺀다: 할인 대상 금액에도, 최소 주문 금액에도 들어가지 않는다
// - 배송비 무료 쿠폰(kind shipping): 주문서 쿠폰 자리에 쓰고, 그 주문의 기본 배송비만큼 할인한다
//   (상품 개별 배송비·도서산간 추가배송비는 그대로). 기본 배송비가 없는 주문에는 쓸 수 없다

export type CouponLine = {
  productId: number;
  unitPrice: number;
  listUnitPrice: number;
  quantity: number;
  /** 쿠폰을 쓸 수 없는 상품의 줄 */
  couponExcluded?: boolean;
};

export type CouponKind = "amount" | "percent" | "shipping";

export type CouponRule = {
  /** 고객이 가진 쿠폰 한 장의 id */
  id: number;
  couponId: number;
  name: string;
  scope: "order" | "item";
  kind: CouponKind;
  value: number;
  maxDiscount: number;
  truncUnit: number;
  minMode: "none" | "order" | "item";
  minOrder: number;
  calcBase: "before" | "after";
  sameLimit: number;
  payMethods: string[];
  /** 쿠폰을 쓸 수 있는 상품 (상품·분류 범위를 서버가 미리 계산) */
  eligibleProductIds: number[];
};

export type CouponSelection = { order: number | null; items: Record<number, number> };

export type CouponResult = {
  /** 상품별 상품 쿠폰 할인 */
  itemDiscounts: Record<number, number>;
  orderDiscount: number;
  /** 배송비 무료 쿠폰으로 면제한 기본 배송비 (orderDiscount 와 따로 센다) */
  shippingDiscount: number;
  total: number;
  /** 쿠폰 한 장 한 장 쓴 금액 */
  uses: { id: number; discount: number; productId: number | null }[];
  /** 고를 수 없는 이유 (쿠폰 id → 문구) */
  errors: Record<number, string>;
};

const sumBy = (lines: CouponLine[], base: "before" | "after") =>
  lines.reduce((s, l) => s + (base === "before" ? Math.max(l.listUnitPrice, l.unitPrice) : l.unitPrice) * l.quantity, 0);
const paid = (lines: CouponLine[]) => lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0);
/** 쿠폰 계산에 넣는 줄 (쿠폰 제외 상품은 뺀다) */
const couponable = (lines: CouponLine[]) => lines.filter((l) => !l.couponExcluded);
/** 쿠폰 제외 상품 수 (주문서 안내용) */
export const couponExcludedCount = (lines: CouponLine[]) => new Set(lines.filter((l) => l.couponExcluded).map((l) => l.productId)).size;

export function rawDiscount(r: Pick<CouponRule, "kind" | "value" | "maxDiscount" | "truncUnit">, base: number) {
  if (base <= 0 || r.kind === "shipping") return 0;
  if (r.kind === "amount") return r.value;
  const unit = r.truncUnit > 0 ? r.truncUnit : 1;
  const d = Math.floor((base * r.value) / 100 / unit) * unit;
  return r.maxDiscount > 0 ? Math.min(d, r.maxDiscount) : d;
}

/**
 * 이 쿠폰을 쓸 수 없는 이유. 쓸 수 있으면 null.
 * shippingBase: 이 주문의 기본 배송비 (배송비 무료 쿠폰 판단용). 주지 않으면 배송비는 따지지 않는다
 */
export function couponBlocker(r: CouponRule, all: CouponLine[], payMethod: string | null, productId?: number, shippingBase?: number): string | null {
  if (payMethod && r.payMethods.length && !r.payMethods.includes(payMethod)) return "선택한 결제수단으로는 쓸 수 없는 쿠폰입니다.";
  if (r.kind === "shipping" && r.scope !== "order") return "쓸 수 없는 쿠폰입니다.";
  if (r.scope === "item" && productId !== undefined && all.some((l) => l.productId === productId && l.couponExcluded)) return "쿠폰을 쓸 수 없는 상품입니다.";
  const lines = couponable(all);
  const target = r.scope === "item" ? lines.filter((l) => l.productId === productId) : lines.filter((l) => r.eligibleProductIds.includes(l.productId));
  if (r.scope === "item" && (productId === undefined || !r.eligibleProductIds.includes(productId))) return "이 상품에는 쓸 수 없는 쿠폰입니다.";
  if (!target.length) return "쿠폰을 쓸 수 있는 상품이 없습니다.";
  if (r.minMode === "order" && paid(lines) < r.minOrder) return `주문 상품 금액이 ${r.minOrder.toLocaleString()}원 이상이어야 합니다.`;
  if (r.minMode === "item" && sumBy(target, r.calcBase) < r.minOrder) return `쿠폰 적용 상품 금액이 ${r.minOrder.toLocaleString()}원 이상이어야 합니다.`;
  if (r.kind === "shipping" && shippingBase !== undefined && shippingBase <= 0) return "배송비가 없는 주문입니다.";
  return null;
}

/** shippingBase: 이 주문의 기본 배송비 (lib/shipping-calc.ts shippingParts 의 base). 배송비 무료 쿠폰이 이만큼 할인한다 */
export function computeCoupons(all: CouponLine[], rules: CouponRule[], sel: CouponSelection, payMethod: string | null, shippingBase = 0): CouponResult {
  const byId = new Map(rules.map((r) => [r.id, r]));
  const res: CouponResult = { itemDiscounts: {}, orderDiscount: 0, shippingDiscount: 0, total: 0, uses: [], errors: {} };
  const lines = couponable(all);
  const perTemplate = new Map<number, number>();
  const count = (r: CouponRule) => {
    const n = (perTemplate.get(r.couponId) ?? 0) + 1;
    perTemplate.set(r.couponId, n);
    return n <= Math.max(1, r.sameLimit);
  };

  for (const [pidStr, ccId] of Object.entries(sel.items)) {
    const pid = Number(pidStr);
    const r = byId.get(ccId);
    if (!r || r.scope !== "item") {
      res.errors[ccId] = "쓸 수 없는 쿠폰입니다.";
      continue;
    }
    const block = couponBlocker(r, all, payMethod, pid);
    if (block) {
      res.errors[ccId] = block;
      continue;
    }
    if (!count(r)) {
      res.errors[ccId] = `같은 쿠폰은 한 주문에 ${r.sameLimit}장까지 쓸 수 있습니다.`;
      continue;
    }
    const pl = lines.filter((l) => l.productId === pid);
    const d = Math.min(rawDiscount(r, sumBy(pl, r.calcBase)), paid(pl));
    if (d <= 0) continue;
    res.itemDiscounts[pid] = d;
    res.uses.push({ id: ccId, discount: d, productId: pid });
  }

  if (sel.order) {
    const r = byId.get(sel.order);
    const block = !r || r.scope !== "order" ? "쓸 수 없는 쿠폰입니다." : couponBlocker(r, all, payMethod, undefined, Math.max(0, shippingBase));
    if (r && !block && !count(r)) res.errors[sel.order] = `같은 쿠폰은 한 주문에 ${r.sameLimit}장까지 쓸 수 있습니다.`;
    else if (block) res.errors[sel.order] = block;
    else if (r && r.kind === "shipping") {
      res.shippingDiscount = Math.max(0, Math.floor(shippingBase));
      res.uses.push({ id: r.id, discount: res.shippingDiscount, productId: null });
    } else if (r) {
      const el = lines.filter((l) => r.eligibleProductIds.includes(l.productId));
      const elIds = new Set(el.map((l) => l.productId));
      const itemOff = Object.entries(res.itemDiscounts).reduce((s, [p, d]) => s + (elIds.has(Number(p)) ? d : 0), 0);
      const d = Math.min(rawDiscount(r, sumBy(el, r.calcBase)), Math.max(0, paid(el) - itemOff));
      if (d > 0) {
        res.orderDiscount = d;
        res.uses.push({ id: r.id, discount: d, productId: null });
      }
    }
  }
  res.total = res.orderDiscount + res.shippingDiscount + Object.values(res.itemDiscounts).reduce((s, d) => s + d, 0);
  return res;
}

export function describeRule(c: { kind: CouponKind; value: number; maxDiscount: number; minMode: string; minOrder: number; scope: string }) {
  const off = c.kind === "shipping" ? "배송비 무료" : c.kind === "amount" ? `${c.value.toLocaleString()}원 할인` : `${c.value}% 할인${c.maxDiscount ? ` (최대 ${c.maxDiscount.toLocaleString()}원)` : ""}`;
  const where = c.scope === "item" && c.kind !== "shipping" ? "상품 쿠폰" : "주문서 쿠폰";
  const min = c.minMode !== "none" && c.minOrder ? ` · ${c.minOrder.toLocaleString()}원 이상 구매 시` : "";
  return `${where} · ${off}${min}`;
}
