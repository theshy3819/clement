import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { requireOwner } from "@/lib/server/admin/members";
import { couponInput, deleteCoupon, setCouponActive, updateCoupon } from "@/lib/server/coupons";
import { badRequest, handle } from "@/lib/server/errors";
import { readJson } from "@/lib/server/http";

const idOf = async (ctx: RouteContext<"/api/admin/coupons/[id]">) => {
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id) || id <= 0) throw badRequest("잘못된 쿠폰 번호입니다.");
  return id;
};

/** 틀 수정 (안 쓴 쿠폰에도 적용) */
export async function PUT(req: NextRequest, ctx: RouteContext<"/api/admin/coupons/[id]">) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "coupons");
    requireOwner(admin, "쿠폰 수정");
    const id = await idOf(ctx);
    const coupon = await updateCoupon(id, couponInput.parse(await readJson(req)));
    await audit(admin.id, "coupon.update", `coupon:${id}`, coupon);
    return NextResponse.json({ coupon });
  });
}

/** 발급 중지·재개 */
export async function PATCH(req: NextRequest, ctx: RouteContext<"/api/admin/coupons/[id]">) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "coupons");
    requireOwner(admin, "쿠폰 발급 설정");
    const id = await idOf(ctx);
    const { active } = z.object({ active: z.boolean() }).parse(await readJson(req));
    await setCouponActive(id, active);
    await audit(admin.id, active ? "coupon.resume" : "coupon.pause", `coupon:${id}`);
    return NextResponse.json({ ok: true });
  });
}

export async function DELETE(req: NextRequest, ctx: RouteContext<"/api/admin/coupons/[id]">) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "coupons");
    requireOwner(admin, "쿠폰 삭제");
    const id = await idOf(ctx);
    const r = await deleteCoupon(id);
    await audit(admin.id, "coupon.delete", `coupon:${id}`, r);
    return NextResponse.json({ ok: true, ...r });
  });
}
