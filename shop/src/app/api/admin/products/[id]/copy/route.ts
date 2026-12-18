import { NextResponse, type NextRequest } from "next/server";
import { requireAdminApi } from "@/lib/server/admin/auth";
import { copyProduct } from "@/lib/server/admin/products";
import { badRequest, handle } from "@/lib/server/errors";

/** 상품 복사 → 새 상품 번호 */
export async function POST(req: NextRequest, ctx: RouteContext<"/api/admin/products/[id]/copy">) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "products", "write");
    const id = Number((await ctx.params).id);
    if (!Number.isInteger(id) || id <= 0) throw badRequest("잘못된 번호입니다.");
    return NextResponse.json({ id: await copyProduct(admin, id) }, { status: 201 });
  });
}
