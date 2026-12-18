import { type NextRequest } from "next/server";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { exportMembersCsv, requireOwner } from "@/lib/server/admin/members";
import { handle } from "@/lib/server/errors";

/**
 * 회원 CSV 내려받기. 회원 관리 화면의 지금 조건 그대로.
 * 개인정보를 한꺼번에 내보내는 일이라 대표 관리자만, 누가 언제 받았는지 기록한다.
 */
export async function GET(req: NextRequest) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "members");
    requireOwner(admin, "회원 내려받기");
    const p = req.nextUrl.searchParams;
    const status = ["withdrawn", "all"].includes(p.get("status") ?? "") ? p.get("status")! : "";
    const opts = { q: p.get("q")?.trim() || undefined, status, marketing: p.get("marketing") === "1" };
    const { csv, count } = await exportMembersCsv(opts);
    await audit(admin.id, "member.export", "members", { ...opts, count });
    const day = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="members-${day}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  });
}
