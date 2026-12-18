import { NextResponse, type NextRequest } from "next/server";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { staffUpdateInput, updateStaff } from "@/lib/server/admin/staff";
import { badRequest, handle } from "@/lib/server/errors";
import { readJson } from "@/lib/server/http";

/** 직원 이름·권한·사용 여부·비밀번호 재설정·잠금 풀기 (대표만) */
export async function PATCH(req: NextRequest, ctx: RouteContext<"/api/admin/staff/[id]">) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "owner");
    const id = Number((await ctx.params).id);
    if (!Number.isInteger(id) || id <= 0) throw badRequest("잘못된 번호입니다.");
    const input = staffUpdateInput.parse(await readJson(req));
    await updateStaff(id, input);
    // 비밀번호는 기록하지 않는다
    const { password, ...rest } = input;
    await audit(admin.id, "staff.update", `admin:${id}`, { ...rest, ...(password !== undefined && { passwordReset: true }) });
    return NextResponse.json({ ok: true });
  });
}
