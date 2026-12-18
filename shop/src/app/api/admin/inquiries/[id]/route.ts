import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { badRequest, handle } from "@/lib/server/errors";
import { readJson } from "@/lib/server/http";
import { answerInquiry, deleteInquiry } from "@/lib/server/inquiries";

const idOf = async (ctx: RouteContext<"/api/admin/inquiries/[id]">) => {
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id) || id <= 0) throw badRequest("잘못된 번호입니다.");
  return id;
};

/** 답변 저장 (빈 값이면 답변 삭제). 내용이 바뀌면 고객에게 메일 */
export async function PATCH(req: NextRequest, ctx: RouteContext<"/api/admin/inquiries/[id]">) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "reviews", "write");
    const id = await idOf(ctx);
    const { answer } = z.object({ answer: z.string().max(3000) }).parse(await readJson(req));
    const r = await answerInquiry(admin.id, id, answer);
    await audit(admin.id, "inquiry.answer", `inquiry:${id}`, { length: answer.trim().length, mailed: r.mailed });
    return NextResponse.json({ ok: true, ...r });
  });
}

export async function DELETE(req: NextRequest, ctx: RouteContext<"/api/admin/inquiries/[id]">) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "reviews", "write");
    const id = await idOf(ctx);
    await deleteInquiry(id);
    await audit(admin.id, "inquiry.delete", `inquiry:${id}`);
    return NextResponse.json({ ok: true });
  });
}
