import { NextResponse, type NextRequest } from "next/server";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { detailBlockInput, isDetailPosition, saveDetailBlock } from "@/lib/server/content";
import { handle, notFound } from "@/lib/server/errors";
import { readJson } from "@/lib/server/http";

/** 상세페이지 공통 상단·하단 이미지 저장 (전체 공통 또는 분류별). 바꾸기 전 목록을 기록에 남긴다 */
export async function PUT(req: NextRequest, ctx: RouteContext<"/api/admin/detail-blocks/[position]">) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "content", "write");
    const position = (await ctx.params).position;
    if (!isDetailPosition(position)) throw notFound("공통 이미지");
    const { images, categoryId } = detailBlockInput.parse(await readJson(req));
    const before = await saveDetailBlock(admin.id, position, images, categoryId);
    await audit(admin.id, "detail_block.update", `detail_block:${position}${categoryId ? `:${categoryId}` : ""}`, { images, before });
    return NextResponse.json({ ok: true });
  });
}
