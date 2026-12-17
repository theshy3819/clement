// 주문 만들기: 장바구니 → 서버에서 금액을 다시 계산해 '결제 대기' 주문을 저장하고, 결제창에 넘길 값을 돌려준다
import { admin, handler, json, userOf, UserError } from "../_shared/common.ts";
import { price } from "../_shared/pricing.ts";

const clean = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
const orderId = () => {
  const d = new Date(Date.now() + 9 * 3600e3);   // 한국 날짜
  const ymd = d.toISOString().slice(0, 10).replace(/-/g, "");
  const r = crypto.getRandomValues(new Uint8Array(6));
  const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return `CL${ymd}-${[...r].map(b => A[b % A.length]).join("")}`;
};

Deno.serve(handler(async req => {
  const b = await req.json().catch(() => ({}));
  const user = await userOf(req);
  const ship = b.shipping || {};
  const name = clean(ship.name, 20), phone = clean(ship.phone, 13), addr1 = clean(ship.addr1, 100);
  if (name.length < 2) throw new UserError("받는 분 이름을 확인해 주세요");
  if (!/^01\d-?\d{3,4}-?\d{4}$/.test(phone)) throw new UserError("연락처를 확인해 주세요");
  if (addr1.length < 5) throw new UserError("주소를 확인해 주세요");

  const p = await price(b.items, { userId: user?.id ?? null, userCouponId: b.userCouponId ?? null, usePoints: b.usePoints ?? 0 });
  const id = orderId();
  const { error } = await admin.from("orders").insert({
    id, user_id: user?.id ?? null, status: "pending", items: p.items,
    goods: p.goods, deal_off: p.dealOff, coupon_off: p.couponOff, point_used: p.pointUsed, total: p.total, earn: p.earn,
    user_coupon_id: p.userCouponId, name, phone, zip: clean(ship.zip, 5), addr1, addr2: clean(ship.addr2, 60),
    memo: clean(ship.memo, 50), gift: !!b.gift, gift_msg: b.gift ? clean(b.giftMsg, 80) : "",
  });
  if (error) throw error;
  const first = p.items[0].name, more = p.items.length - 1;
  return json(req, {
    orderId: id, amount: p.total, orderName: (more ? `${first} 외 ${more}건` : first).slice(0, 100),
    goods: p.goods, dealOff: p.dealOff, couponOff: p.couponOff, pointUsed: p.pointUsed, earn: p.earn,
  });
}));
