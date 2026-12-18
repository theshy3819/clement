import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { AppError, handle, notFound } from "@/lib/server/errors";
import { readJson } from "@/lib/server/http";
import { db, schema } from "@/lib/db";
import { eq } from "drizzle-orm";
import { listOrderPayments, refundOrderPayment } from "@/lib/server/payments/service";

const { orders } = schema;

const refundInput = z.object({
  paymentId: z.coerce.number().int().positive(),
  amount: z.coerce.number().int().min(1, "환불 금액을 입력하세요.").max(100_000_000),
  reason: z.string().trim().min(1, "환불 사유를 적어 주세요.").max(200),
  /** 화면이 환불 창을 열 때 만든 키. 같은 키로 다시 보내면 한 번만 환불된다 */
  idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{16,80}$/),
});

/** 주문의 결제·환불 내역 */
export async function GET(req: NextRequest, ctx: RouteContext<"/api/admin/orders/[orderNo]/refund">) {
  return handle(async () => {
    await requireAdminApi(req, "orders", "read");
    const [order] = await db.select({ id: orders.id }).from(orders).where(eq(orders.orderNo, (await ctx.params).orderNo));
    if (!order) throw notFound("주문");
    return NextResponse.json({ payments: await listOrderPayments(order.id) });
  });
}

/**
 * 환불 (전액·부분). 결제사로 받은 결제는 결제사에 취소를 요청하고, 직접 받은 결제(무통장 등)는 돌려준 금액을 기록한다.
 * 환불 금액 확정은 메뉴 권한과 상관없이 대표만 한다.
 */
export async function POST(req: NextRequest, ctx: RouteContext<"/api/admin/orders/[orderNo]/refund">) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "orders", "write");
    if (admin.role !== "owner") throw new AppError(403, "OWNER_ONLY", "환불은 대표 관리자만 할 수 있습니다.");
    const { orderNo } = await ctx.params;
    const input = refundInput.parse(await readJson(req));
    const result = await refundOrderPayment(orderNo, { ...input, adminId: admin.id });
    await audit(admin.id, "order.refund", orderNo, { paymentId: input.paymentId, amount: input.amount, reason: input.reason, state: result.state, cancelId: result.cancelId });
    const [order] = await db.select({ id: orders.id }).from(orders).where(eq(orders.orderNo, orderNo));
    return NextResponse.json({ result, payments: order ? await listOrderPayments(order.id) : [] });
  });
}
