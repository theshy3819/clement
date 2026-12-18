import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { requireOwner } from "@/lib/server/admin/members";
import { handle } from "@/lib/server/errors";
import { reorderGrades } from "@/lib/server/grades";
import { readJson } from "@/lib/server/http";

/** 등급 순서 바꾸기 (낮은 등급부터 높은 등급 순의 id 목록). 자동 산정은 기준을 채운 등급 중 가장 높은 것을 고른다. owner 만 */
export async function PUT(req: NextRequest) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "members");
    requireOwner(admin, "회원 등급 순서 변경");
    const { ids } = z.object({ ids: z.array(z.number().int().positive()).min(1).max(200) }).parse(await readJson(req));
    await reorderGrades(ids);
    await audit(admin.id, "grade.reorder", "grade:all", { ids });
    return NextResponse.json({ ok: true });
  });
}
