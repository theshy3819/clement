import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { badRequest, handle } from "@/lib/server/errors";
import { updateQuestion } from "@/lib/server/questions";
import { readJson } from "@/lib/server/http";

/** 문의 답변 저장(빈 값이면 삭제), 숨김·보이기 */
export async function PATCH(req: NextRequest, ctx: RouteContext<"/api/admin/questions/[id]">) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "reviews");
    const id = Number((await ctx.params).id);
    if (!Number.isInteger(id) || id <= 0) throw badRequest("잘못된 번호입니다.");
    const input = z.object({ status: z.enum(["visible", "hidden"]).optional(), answer: z.string().max(3000).optional() }).parse(await readJson(req));
    const { mailed } = await updateQuestion(admin.id, id, input);
    await audit(admin.id, input.answer !== undefined ? "question.answer" : `question.${input.status}`, `question:${id}`, input);
    return NextResponse.json({ ok: true, mailed });
  });
}
