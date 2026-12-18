import { NextResponse, type NextRequest } from "next/server";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { AppError, badRequest, handle } from "@/lib/server/errors";
import { deleteShippingZone } from "@/lib/server/shipping";

export async function DELETE(req: NextRequest, ctx: RouteContext<"/api/admin/shipping-zones/[id]">) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "settings");
    if (admin.role !== "owner") throw new AppError(403, "OWNER_ONLY", "배송비 구간은 대표 관리자(owner)만 바꿀 수 있습니다.");
    const id = Number((await ctx.params).id);
    if (!Number.isInteger(id) || id <= 0) throw badRequest("잘못된 번호입니다.");
    await deleteShippingZone(id);
    await audit(admin.id, "shipping_zone.delete", `shipping_zone:${id}`);
    return NextResponse.json({ ok: true });
  });
}
