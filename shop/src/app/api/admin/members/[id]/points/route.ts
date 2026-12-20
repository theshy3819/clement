import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { memberIdOf, requireOwner } from "@/lib/server/admin/members";
import { handle } from "@/lib/server/errors";
import { adjustPoints } from "@/lib/server/points";
import { readJson } from "@/lib/server/http";

/** 적립금 지급(+)·차감(−). owner 만 */
export async function POST(req: NextRequest, ctx: RouteContext<"/api/admin/members/[id]/points">) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "members");
    requireOwner(admin, "적립금 지급·차감");
    const id = await memberIdOf(ctx);
    const input = z
      .object({
        delta: z.coerce.number().int().min(-10_000_000).max(10_000_000).refine((n) => n !== 0, "금액을 입력하세요."),
        memo: z.string().trim().min(1, "사유를 입력하세요.").max(100),
      })
      .parse(await readJson(req));
    await adjustPoints(admin.id, id, input.delta, input.memo);
    await audit(admin.id, "member.points", `member:${id}`, input);
    return NextResponse.json({ ok: true });
  });
}
