import { NextResponse, type NextRequest } from "next/server";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { deleteDetailTemplate } from "@/lib/server/admin/detail-templates";
import { handle, notFound } from "@/lib/server/errors";

/** 저장한 템플릿 삭제 (이미 이 템플릿으로 만든 상품 상세는 그대로 남는다) */
export async function DELETE(req: NextRequest, ctx: RouteContext<"/api/admin/detail-templates/[id]">) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "products", "write");
    const id = Number((await ctx.params).id);
    if (!Number.isInteger(id) || id <= 0) throw notFound("템플릿");
    const { name } = await deleteDetailTemplate(id);
    await audit(admin.id, "detail_template.delete", `detail_template:${id}`, { name });
    return NextResponse.json({ ok: true });
  });
}
