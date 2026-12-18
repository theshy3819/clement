import { NextResponse, type NextRequest } from "next/server";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { requireOwner } from "@/lib/server/admin/members";
import { handle } from "@/lib/server/errors";
import { recomputeAllGrades } from "@/lib/server/grades";

/** 모든 회원의 등급을 지금 기준으로 다시 산정한다 (직접 지정한 회원 제외). 등급 기준을 바꾼 뒤에 쓴다. owner 만 */
export async function POST(req: NextRequest) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "members");
    requireOwner(admin, "회원 등급 다시 산정");
    const result = await recomputeAllGrades();
    await audit(admin.id, "grade.recompute", "grade:all", result);
    return NextResponse.json({ ok: true, ...result });
  });
}
