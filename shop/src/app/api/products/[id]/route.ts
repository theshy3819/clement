import { NextResponse, type NextRequest } from "next/server";
import { getCommerce } from "@/lib/commerce";
import { handle, notFound } from "@/lib/server/errors";

export async function GET(_req: NextRequest, ctx: RouteContext<"/api/products/[id]">) {
  return handle(async () => {
    const { id } = await ctx.params;
    const product = await getCommerce().getProduct(id);
    if (!product) throw notFound("상품");
    return NextResponse.json({ product });
  });
}
