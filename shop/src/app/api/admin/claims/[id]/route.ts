import { NextResponse, type NextRequest } from "next/server";
import { requireAdminApi } from "@/lib/server/admin/auth";
import { claimActionSchema, handleClaim } from "@/lib/server/claims";
import { handle, notFound } from "@/lib/server/errors";
import { readJson } from "@/lib/server/http";

/** 신청 처리: { action: "approve" | "reject" | "complete", answer?, refundAmount?, returnFee? }. 주문 메뉴 권한(관리) */
export async function PATCH(req: NextRequest, ctx: RouteContext<"/api/admin/claims/[id]">) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "orders");
    const id = Number((await ctx.params).id);
    if (!Number.isInteger(id) || id <= 0) throw notFound("신청");
    return NextResponse.json(await handleClaim(admin, id, claimActionSchema.parse(await readJson(req))));
  });
}
