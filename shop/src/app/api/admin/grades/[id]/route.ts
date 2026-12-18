import { NextResponse, type NextRequest } from "next/server";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { requireOwner } from "@/lib/server/admin/members";
import { badRequest, handle } from "@/lib/server/errors";
import { deleteGrade, updateGrade } from "@/lib/server/grades";
import { readJson } from "@/lib/server/http";
import { gradeInput } from "../input";

async function idOf(ctx: RouteContext<"/api/admin/grades/[id]">) {
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id) || id <= 0) throw badRequest("잘못된 등급 번호입니다.");
  return id;
}

/** 등급 수정. owner 만 */
export async function PATCH(req: NextRequest, ctx: RouteContext<"/api/admin/grades/[id]">) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "members");
    requireOwner(admin, "회원 등급 수정");
    const id = await idOf(ctx);
    const grade = await updateGrade(id, gradeInput.parse(await readJson(req)));
    await audit(admin.id, "grade.update", `grade:${id}`, grade);
    return NextResponse.json({ grade });
  });
}

/** 등급 삭제. 이 등급이던 회원은 등급 없음이 된다. owner 만 */
export async function DELETE(req: NextRequest, ctx: RouteContext<"/api/admin/grades/[id]">) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "members");
    requireOwner(admin, "회원 등급 삭제");
    const id = await idOf(ctx);
    const gone = await deleteGrade(id);
    await audit(admin.id, "grade.delete", `grade:${id}`, gone);
    return NextResponse.json({ ok: true, ...gone });
  });
}
