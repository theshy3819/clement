import { NextResponse, type NextRequest } from "next/server";
import { requireAdminApi } from "@/lib/server/admin/auth";
import { exchangeSubmitSchema, getExchangeContext, submitExchange } from "@/lib/server/admin/exchange";
import { handle, notFound } from "@/lib/server/errors";
import { readJson } from "@/lib/server/http";

/** 교환 처리 창 데이터 (주문 정보·주문상품·금액 계산 재료) */
export async function GET(req: NextRequest, ctx: RouteContext<"/api/admin/orders/[orderNo]/exchange">) {
  return handle(async () => {
    await requireAdminApi(req, "orders", "write");
    const data = await getExchangeContext((await ctx.params).orderNo);
    if (!data) throw notFound("주문");
    return NextResponse.json(data);
  });
}

/** 교환접수. 금액·옵션·재고는 서버가 다시 계산한다. 같은 접수 키(requestKey)로 다시 보내면 처음 접수한 결과를 돌려준다 */
export async function POST(req: NextRequest, ctx: RouteContext<"/api/admin/orders/[orderNo]/exchange">) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "orders", "write");
    const { orderNo } = await ctx.params;
    const result = await submitExchange(admin, orderNo, exchangeSubmitSchema.parse(await readJson(req)));
    return NextResponse.json(result);
  });
}
