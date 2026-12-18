import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { savePins } from "@/lib/server/admin/category-pins";
import { handle } from "@/lib/server/errors";
import { readJson } from "@/lib/server/http";

/** 분류 진열 고정 순서 저장. productIds = 고정할 상품을 보일 순서대로 */
export async function PUT(req: NextRequest, ctx: RouteContext<"/api/admin/categories/[id]/pins">) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "display", "write");
    const id = (await ctx.params).id;
    const { productIds } = z.object({ productIds: z.array(z.coerce.number().int().positive()).max(2000) }).parse(await readJson(req));
    await savePins(id, productIds);
    await audit(admin.id, "category.pins", `category:${id}`, { n: productIds.length });
    return NextResponse.json({ ok: true });
  });
}
