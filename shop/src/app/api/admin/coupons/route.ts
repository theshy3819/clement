import { NextResponse, type NextRequest } from "next/server";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { requireOwner } from "@/lib/server/admin/members";
import { couponInput, createCoupon, listAdminCoupons } from "@/lib/server/coupons";
import { handle } from "@/lib/server/errors";
import { readJson } from "@/lib/server/http";

export async function GET(req: NextRequest) {
  return handle(async () => {
    await requireAdminApi(req, "coupons");
    return NextResponse.json({ coupons: await listAdminCoupons() });
  });
}

/** 쿠폰 만들기. owner 만 */
export async function POST(req: NextRequest) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "coupons");
    requireOwner(admin, "쿠폰 만들기");
    const coupon = await createCoupon(couponInput.parse(await readJson(req)));
    await audit(admin.id, "coupon.create", `coupon:${coupon.id}`, coupon);
    return NextResponse.json({ coupon }, { status: 201 });
  });
}
