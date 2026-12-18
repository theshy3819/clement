import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { handle } from "@/lib/server/errors";
import { readJson } from "@/lib/server/http";
import { cancelPaymentRequest, createPaymentRequest } from "@/lib/server/payment-requests";

const createInput = z.object({ message: z.string().trim().max(500, "안내 문구는 500자까지 적을 수 있습니다.").default("") });
const cancelInput = z.object({ id: z.coerce.number().int().positive() });

/**
 * 추가 결제 요청 보내기. 금액은 받지 않는다 — 서버가 지금 미수금으로 정한다.
 * 주문자 이메일이 있으면 결제 링크를 메일로 보낸다 (mailed). 없으면 관리자가 화면의 주소를 고객에게 직접 전한다.
 */
export async function POST(req: NextRequest, ctx: RouteContext<"/api/admin/orders/[orderNo]/payment-request">) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "orders", "write");
    const { orderNo } = await ctx.params;
    const { message } = createInput.parse(await readJson(req));
    const { request, mailed } = await createPaymentRequest(admin.id, orderNo, message);
    await audit(admin.id, "order.payment_request", `order:${orderNo}`, { requestId: request.id, amount: request.amount, mailed });
    return NextResponse.json({ ok: true, id: request.id, amount: request.amount, mailed }, { status: 201 });
  });
}

/** 열린 추가 결제 요청 취소 */
export async function DELETE(req: NextRequest, ctx: RouteContext<"/api/admin/orders/[orderNo]/payment-request">) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "orders", "write");
    const { orderNo } = await ctx.params;
    const { id } = cancelInput.parse(await readJson(req));
    const row = await cancelPaymentRequest(orderNo, id);
    await audit(admin.id, "order.payment_request_cancel", `order:${orderNo}`, { requestId: row.id, amount: row.amount });
    return NextResponse.json({ ok: true });
  });
}
