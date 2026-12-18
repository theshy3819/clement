import { NextResponse, type NextRequest } from "next/server";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { shippingZoneInput } from "@/lib/server/admin/validation";
import { AppError, handle } from "@/lib/server/errors";
import { createShippingZone, listShippingZones } from "@/lib/server/shipping";
import { readJson } from "@/lib/server/http";

export async function GET(req: NextRequest) {
  return handle(async () => {
    await requireAdminApi(req, "settings");
    return NextResponse.json({ zones: await listShippingZones() });
  });
}

export async function POST(req: NextRequest) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "settings");
    if (admin.role !== "owner") throw new AppError(403, "OWNER_ONLY", "배송비 구간은 대표 관리자(owner)만 바꿀 수 있습니다.");
    const zone = await createShippingZone(shippingZoneInput.parse(await readJson(req)));
    await audit(admin.id, "shipping_zone.create", `shipping_zone:${zone.id}`, zone);
    return NextResponse.json({ zone }, { status: 201 });
  });
}
