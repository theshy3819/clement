import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { memberIdOf, requireOwner } from "@/lib/server/admin/members";
import { handle } from "@/lib/server/errors";
import { setMemberGrade } from "@/lib/server/grades";
import { readJson } from "@/lib/server/http";

/**
 * 회원 등급 지정. owner 만 (등급에는 할인·적립이 걸려 있다).
 * - { mode: "manual", gradeId } : 그 등급(null 이면 등급 없음)으로 고정. 자동 산정이 바꾸지 않는다
 * - { mode: "auto" } : 고정을 풀고 구매 실적으로 바로 다시 산정한다
 */
export async function PUT(req: NextRequest, ctx: RouteContext<"/api/admin/members/[id]/grade">) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "members");
    requireOwner(admin, "회원 등급 지정");
    const id = await memberIdOf(ctx);
    const input = z
      .discriminatedUnion("mode", [z.object({ mode: z.literal("auto") }), z.object({ mode: z.literal("manual"), gradeId: z.number().int().positive().nullable() })])
      .parse(await readJson(req));
    const now = await setMemberGrade(id, input.mode === "auto" ? "auto" : input.gradeId);
    await audit(admin.id, "member.grade", `member:${id}`, { ...input, result: now });
    return NextResponse.json({ ok: true, ...now });
  });
}
