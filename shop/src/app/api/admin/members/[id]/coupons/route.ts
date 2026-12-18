import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { memberIdOf, requireOwner } from "@/lib/server/admin/members";
import { giveCoupon } from "@/lib/server/coupons";
import { handle } from "@/lib/server/errors";
import { readJson } from "@/lib/server/http";

/** 쿠폰 지급. owner 만 */
export async function POST(req: NextRequest, ctx: RouteContext<"/api/admin/members/[id]/coupons">) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "members");
    requireOwner(admin, "쿠폰 지급");
    const id = await memberIdOf(ctx);
    const { couponId } = z.object({ couponId: z.coerce.number().int().positive() }).parse(await readJson(req));
    await giveCoupon(admin.id, couponId, id);
    await audit(admin.id, "member.coupon.give", `member:${id}`, { couponId });
    return NextResponse.json({ ok: true }, { status: 201 });
  });
}
