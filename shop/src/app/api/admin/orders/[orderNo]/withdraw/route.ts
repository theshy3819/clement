import { NextResponse, type NextRequest } from "next/server";
import { requireAdminApi } from "@/lib/server/admin/auth";
import { getAdminOrder, previewCancelWithdraw, withdrawOrderCancel } from "@/lib/server/admin/orders";
import { handle, notFound } from "@/lib/server/errors";

/** 취소 철회 미리보기: 되돌아갈 상태·재고·적립금·쿠폰, 막히는 이유 */
export async function GET(req: NextRequest, ctx: RouteContext<"/api/admin/orders/[orderNo]/withdraw">) {
  return handle(async () => {
    await requireAdminApi(req, "orders", "write");
    const plan = await previewCancelWithdraw((await ctx.params).orderNo);
    if (!plan) throw notFound("주문");
    return NextResponse.json({ plan });
  });
}

/** 취소 철회 실행 (취소된 주문 → 취소 직전 상태) */
export async function POST(req: NextRequest, ctx: RouteContext<"/api/admin/orders/[orderNo]/withdraw">) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "orders", "write");
    const { orderNo } = await ctx.params;
    const plan = await withdrawOrderCancel(admin, orderNo);
    return NextResponse.json({ plan, order: await getAdminOrder(orderNo) });
  });
}
