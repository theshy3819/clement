import { NextResponse, type NextRequest } from "next/server";
import { requireAdminApi } from "@/lib/server/admin/auth";
import { deleteProduct, getAdminProduct, updateProduct } from "@/lib/server/admin/products";
import { productInput } from "@/lib/server/admin/validation";
import { handle, notFound } from "@/lib/server/errors";
import { idParam } from "@/lib/server/validation";
import { readJson } from "@/lib/server/http";
import { queueRestockAlerts } from "@/lib/server/restock";

export async function GET(req: NextRequest, ctx: RouteContext<"/api/admin/products/[id]">) {
  return handle(async () => {
    await requireAdminApi(req, "products");
    const product = await getAdminProduct(idParam.parse((await ctx.params).id));
    if (!product) throw notFound("상품");
    return NextResponse.json({ product });
  });
}

export async function PUT(req: NextRequest, ctx: RouteContext<"/api/admin/products/[id]">) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "products");
    const id = idParam.parse((await ctx.params).id);
    await updateProduct(admin, id, productInput.parse(await readJson(req)));
    // 재고를 채웠거나 품절을 판매중으로 돌렸으면 재입고 알림을 응답 뒤에 보낸다
    queueRestockAlerts();
    return NextResponse.json({ id });
  });
}

export async function DELETE(req: NextRequest, ctx: RouteContext<"/api/admin/products/[id]">) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "products");
    await deleteProduct(admin, idParam.parse((await ctx.params).id));
    return NextResponse.json({ ok: true });
  });
}
