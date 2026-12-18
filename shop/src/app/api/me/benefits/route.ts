import { NextResponse } from "next/server";
import { getCart } from "@/lib/server/cart";
import { checkoutCoupons } from "@/lib/server/coupons";
import { listAddresses } from "@/lib/server/customer/addresses";
import { requireCustomerApi } from "@/lib/server/customer/auth";
import { handle } from "@/lib/server/errors";
import { gradeOf } from "@/lib/server/grades";
import { db } from "@/lib/db";
import { pointBalance } from "@/lib/server/points";
import { MIN_PAYMENT_AMOUNT } from "@/lib/server/pricing";
import { getSettings } from "@/lib/server/settings";
import { lastShippingAddress } from "@/lib/server/orders";

/** 주문서용: 지금 장바구니 기준으로 쓸 수 있는 적립금·쿠폰 (실제 적용은 주문 생성 때 서버가 다시 확인) */
export async function GET() {
  return handle(async () => {
    const c = await requireCustomerApi();
    const [cart, balance, { points }, lastAddress, addresses] = await Promise.all([getCart(), pointBalance(c.id), getSettings(), lastShippingAddress(c.id), listAddresses(c.id)]);
    const coupons = await checkoutCoupons(c.id, cart.lines.filter((l) => l.available));
    // 회원 등급: 주문서가 같은 함수(lib/grade-calc.ts applyGradeDiscount)로 등급 할인을 미리 계산한다. 주문 생성 때 서버가 다시 계산한다
    const g = await gradeOf(db, c.id);
    const grade = g ? { name: g.name, discountPercent: g.discountPercent, pointRateBp: g.pointRateBp } : null;
    return NextResponse.json(
      { points: { ...balance, rule: { minUse: points.minUse, minOrder: points.minOrder, maxUse: points.maxUse, unit: points.unit } }, minPayment: MIN_PAYMENT_AMOUNT, coupons, grade, lastAddress, addresses },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  });
}
