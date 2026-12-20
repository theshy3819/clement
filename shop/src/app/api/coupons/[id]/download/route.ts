import { NextResponse, type NextRequest } from "next/server";
import { downloadCoupon } from "@/lib/server/coupons";
import { requireCustomerApi } from "@/lib/server/customer/auth";
import { badRequest, handle } from "@/lib/server/errors";
import { assertSameOrigin } from "@/lib/server/http";

/** 쿠폰 받기 */
export async function POST(req: NextRequest, ctx: RouteContext<"/api/coupons/[id]/download">) {
  return handle(async () => {
    assertSameOrigin(req);
    const c = await requireCustomerApi();
    const id = Number((await ctx.params).id);
    if (!Number.isInteger(id) || id <= 0) throw badRequest("잘못된 쿠폰입니다.");
    const name = await downloadCoupon(c.id, id);
    return NextResponse.json({ name }, { status: 201 });
  });
}
