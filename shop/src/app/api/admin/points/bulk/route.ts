import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { requireOwner } from "@/lib/server/admin/members";
import { handle } from "@/lib/server/errors";
import { readJson } from "@/lib/server/http";
import { grantPointsToAll } from "@/lib/server/points";

/** 적립금 일괄 지급 (이용 중인 모든 회원). owner 만 */
export async function POST(req: NextRequest) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "members");
    requireOwner(admin, "적립금 일괄 지급");
    const input = z
      .object({
        amount: z.coerce.number().int().min(1, "금액을 입력하세요.").max(1_000_000, "1인당 100만원까지 지급할 수 있습니다."),
        memo: z.string().trim().min(1, "내용을 입력하세요.").max(100),
      })
      .parse(await readJson(req));
    const result = await grantPointsToAll(admin.id, input.amount, input.memo);
    await audit(admin.id, "points.bulk", "points", { ...input, ...result });
    return NextResponse.json(result, { status: 201 });
  });
}