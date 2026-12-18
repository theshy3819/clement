import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireAdminApi } from "@/lib/server/admin/auth";
import { changeOrderItemOption, getAdminOrder, previewOrderItemOption } from "@/lib/server/admin/orders";
import { badRequest, handle, notFound } from "@/lib/server/errors";
import { readJson } from "@/lib/server/http";

const changeSchema = z.object({
  itemId: z.coerce.number().int().positive(),
  fromVariantId: z.coerce.number().int().positive(),
  toVariantId: z.coerce.number().int().positive(),
});

/** 고를 수 있는 옵션 (?itemId=). 관리자는 배송 전이면 가격이 다른 옵션도 고를 수 있다 */
export async function GET(req: NextRequest, ctx: RouteContext<"/api/admin/orders/[orderNo]/option">) {
  return handle(async () => {
    await requireAdminApi(req, "orders", "write");
    const itemId = Number(req.nextUrl.searchParams.get("itemId"));
    if (!Number.isInteger(itemId) || itemId <= 0) throw badRequest("상품을 확인해 주세요.");
    const info = await previewOrderItemOption((await ctx.params).orderNo, itemId);
    if (!info) throw notFound("주문");
    return NextResponse.json({ info });
  });
}

/** 옵션 변경 실행 */
export async function POST(req: NextRequest, ctx: RouteContext<"/api/admin/orders/[orderNo]/option">) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "orders", "write");
    const { orderNo } = await ctx.params;
    await changeOrderItemOption(admin, orderNo, changeSchema.parse(await readJson(req)));
    return NextResponse.json({ order: await getAdminOrder(orderNo) });
  });
}
