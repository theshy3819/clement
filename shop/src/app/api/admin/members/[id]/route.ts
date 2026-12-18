import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { memberIdOf, updateMember } from "@/lib/server/admin/members";
import { handle } from "@/lib/server/errors";
import { readJson } from "@/lib/server/http";

/** 관리자 메모 저장, 로그인 잠금 풀기 */
export async function PATCH(req: NextRequest, ctx: RouteContext<"/api/admin/members/[id]">) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "members");
    const id = await memberIdOf(ctx);
    const input = z.object({ memo: z.string().trim().max(1000).optional(), unlock: z.boolean().optional() }).parse(await readJson(req));
    await updateMember(id, input);
    await audit(admin.id, input.unlock ? "member.unlock" : "member.memo", `member:${id}`);
    return NextResponse.json({ ok: true });
  });
}
