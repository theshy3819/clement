// 결제 금액 계산 — 브라우저(js/checkout.js)에 보이는 금액과 같은 규칙. 최종 금액은 항상 여기서 정한다.
import { admin, UserError } from "./common.ts";

export const RULES = { BONUS: 500000, BONUS_PT: 5000, POINT: 0.01, MIN_PAY: 100 };
const round10 = (n: number) => Math.round(n / 10) * 10;

type Product = { id: string; name: string; price: number; orig?: number | null; real?: boolean; hidden?: boolean;
  sizes?: (string | number)[]; soldOut?: (string | number)[] };

// 상품 데이터는 사이트에 올라간 js/products.js 를 그대로 읽는다 (관리자 저장 → 1~2분 뒤 반영)
let cache: { at: number; list: Product[] } | null = null;
export async function products(): Promise<Product[]> {
  if (cache && Date.now() - cache.at < 60_000) return cache.list;
  const url = Deno.env.get("PRODUCTS_URL")!;   // 예: https://theshy3819.github.io/clement/js/products.js
  const text = await (await fetch(url + "?t=" + Date.now(), { cache: "no-store" })).text();
  const list = JSON.parse(text.slice(text.indexOf("["), text.lastIndexOf("]") + 1));
  cache = { at: Date.now(), list };
  return list;
}

const sizesOf = (p: Product) => (p.sizes && p.sizes.length ? p.sizes : ["FREE"]).map(String);
const sellable = (p: Product) => !p.hidden && (p.real || Deno.env.get("ALLOW_SAMPLES") === "true");

export type Line = { id: string; size: string; qty: number };

export async function price(lines: Line[], opt: { userId: string | null; userCouponId?: number | null; usePoints?: number }) {
  if (!Array.isArray(lines) || !lines.length || lines.length > 30) throw new UserError("주문할 상품이 없어요");
  const list = await products();
  const items = lines.map(l => {
    const p = list.find(x => x.id === String(l.id));
    const qty = Math.floor(Number(l.qty));
    if (!p || !sellable(p)) throw new UserError("판매하지 않는 상품이 있어요. 장바구니를 확인해 주세요");
    if (!(qty >= 1 && qty <= 10)) throw new UserError("수량은 1~10개까지예요");
    const size = String(l.size);
    if (!sizesOf(p).includes(size)) throw new UserError(`${p.name}: 옵션을 다시 골라 주세요`);
    if ((p.soldOut || []).map(String).includes(size)) throw new UserError(`${p.name} (${size}) 은(는) 품절됐어요`);
    return { id: p.id, name: p.name, size, qty, price: p.price, orig: p.orig ?? null };
  });
  const goods = items.reduce((a, i) => a + (i.orig || i.price) * i.qty, 0);
  const sub = items.reduce((a, i) => a + i.price * i.qty, 0);

  // 쿠폰 (회원만)
  let couponOff = 0, userCouponId: number | null = null;
  if (opt.userId && opt.userCouponId) {
    const { data: uc } = await admin.from("user_coupons").select("id, used_at, expires_at, coupons(*)")
      .eq("id", opt.userCouponId).eq("user_id", opt.userId).maybeSingle();
    const c = uc?.coupons as any;
    if (!uc || uc.used_at || new Date(uc.expires_at) < new Date() || !c?.active) throw new UserError("사용할 수 없는 쿠폰이에요");
    if (sub < c.min_order) throw new UserError(`이 쿠폰은 ${c.min_order.toLocaleString("ko-KR")}원 이상 주문에 쓸 수 있어요`);
    if (c.first_order_only) {
      const { count } = await admin.from("orders").select("id", { count: "exact", head: true })
        .eq("user_id", opt.userId).in("status", ["paid", "preparing", "shipped", "delivered"]);
      if (count) throw new UserError("첫 구매에만 쓸 수 있는 쿠폰이에요");
    }
    couponOff = c.rate > 0 ? round10(sub * Number(c.rate)) : c.amount;
    if (c.max_discount) couponOff = Math.min(couponOff, c.max_discount);
    couponOff = Math.min(couponOff, sub - RULES.MIN_PAY);
    userCouponId = uc.id;
  }

  // 적립금 (회원만, 10원 단위)
  let pointUsed = 0;
  if (opt.userId && opt.usePoints) {
    const { data: prof } = await admin.from("profiles").select("points").eq("id", opt.userId).single();
    const want = Math.floor(Math.max(0, Number(opt.usePoints)) / 10) * 10;
    pointUsed = Math.max(0, Math.min(want, prof?.points ?? 0, sub - couponOff - RULES.MIN_PAY));
  }

  const total = sub - couponOff - pointUsed;
  const earn = opt.userId ? round10(total * RULES.POINT) + (sub >= RULES.BONUS ? RULES.BONUS_PT : 0) : 0;
  return { items, goods, dealOff: goods - sub, couponOff, pointUsed, total, earn, userCouponId };
}
