import { NextResponse, type NextRequest } from "next/server";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { memberIdOf, requireOwner } from "@/lib/server/admin/members";
import { revokeCustomerCoupon } from "@/lib/server/coupons";
import { badRequest, handle } from "@/lib/server/errors";

/** 안 쓴 쿠폰 회수. owner 만 */
export async function DELETE(req: NextRequest, ctx: RouteContext<"/api/admin/members/[id]/coupons/[couponId]">) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "members");
    requireOwner(admin, "쿠폰 회수");
    const id = await memberIdOf(ctx);
    const ccId = Number((await ctx.params).couponId);
    if (!Number.isInteger(ccId) || ccId <= 0) throw badRequest("잘못된 쿠폰 번호입니다.");
    await revokeCustomerCoupon(id, ccId);
    await audit(admin.id, "member.coupon.revoke", `member:${id}`, { customerCouponId: ccId });
    return NextResponse.json({ ok: true });
  });
}
