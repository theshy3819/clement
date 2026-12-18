import { NextResponse, type NextRequest } from "next/server";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { importTracking } from "@/lib/server/admin/order-files";
import { badRequest, handle } from "@/lib/server/errors";

/** 송장 일괄 등록 (multipart/form-data, 필드명 file, CSV) */
export async function POST(req: NextRequest) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "orders");
    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) throw badRequest("CSV 파일을 선택하세요.");
    const result = await importTracking(admin, Buffer.from(await file.arrayBuffer()));
    await audit(admin.id, "order.tracking_import", "orders", { file: file.name, shipped: result.shipped, failed: result.failed });
    return NextResponse.json(result);
  });
}
