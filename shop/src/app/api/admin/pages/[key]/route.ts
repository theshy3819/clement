import { NextResponse, type NextRequest } from "next/server";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { isPageKey, pageInput, savePage } from "@/lib/server/content";
import { handle, notFound } from "@/lib/server/errors";
import { readJson } from "@/lib/server/http";

/** 약관·안내문 저장. 바꾸기 전 전문을 기록에 남긴다 (약관 변경 이력) */
export async function PUT(req: NextRequest, ctx: RouteContext<"/api/admin/pages/[key]">) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "content");
    const key = (await ctx.params).key;
    if (!isPageKey(key)) throw notFound("문서");
    const input = pageInput.parse(await readJson(req));
    const before = await savePage(admin.id, key, input);
    await audit(admin.id, "page.update", `page:${key}`, {
      effectiveDate: input.effectiveDate,
      length: input.content.length,
      before: before ? { content: before.content, effectiveDate: before.effectiveDate, updatedAt: before.updatedAt } : null,
    });
    return NextResponse.json({ ok: true });
  });
}
