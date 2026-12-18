import { NextResponse, type NextRequest } from "next/server";
import { requireAdminApi } from "@/lib/server/admin/auth";
import { applyOrderAction, getAdminOrder } from "@/lib/server/admin/orders";
import { orderActionSchema } from "@/lib/server/admin/validation";
import { handle, notFound } from "@/lib/server/errors";
import { readJson } from "@/lib/server/http";

export async function GET(req: NextRequest, ctx: RouteContext<"/api/admin/orders/[orderNo]">) {
  return handle(async () => {
    await requireAdminApi(req, "orders");
    const order = await getAdminOrder((await ctx.params).orderNo);
    if (!order) throw notFound("주문");
    return NextResponse.json({ order });
  });
}

/** 주문 처리: { action: "prepare" | "ship" | "deliver" | "cancel" | "memo", ... } */
export async function PATCH(req: NextRequest, ctx: RouteContext<"/api/admin/orders/[orderNo]">) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "orders");
    const { orderNo } = await ctx.params;
    await applyOrderAction(admin, orderNo, orderActionSchema.parse(await readJson(req)));
    return NextResponse.json({ order: await getAdminOrder(orderNo) });
  });
}
