import { NextResponse, type NextRequest } from "next/server";
import { requireAdminApi } from "@/lib/server/admin/auth";
import { bulkOrderAction } from "@/lib/server/admin/orders";
import { orderBulkSchema } from "@/lib/server/admin/validation";
import { handle } from "@/lib/server/errors";
import { readJson } from "@/lib/server/http";

/** 주문 여러 건을 다음 단계로: { to, orderNos, thenPrepare?, shipments? } */
export async function POST(req: NextRequest) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "orders", "write");
    return NextResponse.json(await bulkOrderAction(admin, orderBulkSchema.parse(await readJson(req))));
  });
}
