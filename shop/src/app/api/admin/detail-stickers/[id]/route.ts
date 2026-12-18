import { NextResponse, type NextRequest } from "next/server";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { deleteDetailSticker } from "@/lib/server/admin/detail-stickers";
import { handle, notFound } from "@/lib/server/errors";

/** 스티커 삭제 (이미 워터마크를 넣은 사진은 그대로 남는다) */
export async function DELETE(req: NextRequest, ctx: RouteContext<"/api/admin/detail-stickers/[id]">) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "products");
    const id = Number((await ctx.params).id);
    if (!Number.isInteger(id) || id <= 0) throw notFound("스티커");
    const { name } = await deleteDetailSticker(id);
    await audit(admin.id, "detail_sticker.delete", `detail_sticker:${id}`, { name });
    return NextResponse.json({ ok: true });
  });
}
