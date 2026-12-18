import { NextResponse, type NextRequest } from "next/server";
import { requireAdminApi } from "@/lib/server/admin/auth";
import { exchangeProductVariants } from "@/lib/server/admin/exchange";
import { z } from "zod";
import { handle, notFound } from "@/lib/server/errors";

const idSchema = z.coerce.number("상품 번호가 올바르지 않습니다.").int("상품 번호가 올바르지 않습니다.").positive("상품 번호가 올바르지 않습니다.");

/** 교환 처리 창의 '교환 품목 선택': 그 상품의 옵션 전체 */
export async function GET(req: NextRequest, ctx: RouteContext<"/api/admin/exchange/products/[id]">) {
  return handle(async () => {
    await requireAdminApi(req, "orders", "write");
    const id = idSchema.parse((await ctx.params).id);
    const product = await exchangeProductVariants(id);
    if (!product) throw notFound("상품");
    return NextResponse.json({ product });
  });
}
