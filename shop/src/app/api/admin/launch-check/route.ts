import { NextResponse, type NextRequest } from "next/server";
import { requireAdminApi } from "@/lib/server/admin/auth";
import { getLaunchChecks, launchSummary } from "@/lib/server/admin/launch-check";
import { handle } from "@/lib/server/errors";

/** 오픈 전 점검 목록 (대표만. 설정·환경 상태가 담겨 있다) */
export async function GET(req: NextRequest) {
  return handle(async () => {
    await requireAdminApi(req, "owner");
    const checks = await getLaunchChecks();
    return NextResponse.json({ checks, summary: launchSummary(checks) });
  });
}
