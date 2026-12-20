import { type NextRequest } from "next/server";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { parseStatsRange, salesStats, statsCsv } from "@/lib/server/admin/stats";
import { handle } from "@/lib/server/errors";

/** 매출 통계 기간별 표 CSV. ?from=YYYY-MM-DD&to=YYYY-MM-DD&group=day|month */
export async function GET(req: NextRequest) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "stats");
    const p = req.nextUrl.searchParams;
    const range = parseStatsRange({ from: p.get("from") ?? undefined, to: p.get("to") ?? undefined, group: p.get("group") ?? undefined });
    const { rows, totals } = await salesStats(range);
    await audit(admin.id, "stats.export", "stats", range);
    return new Response(statsCsv(rows, totals), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="sales-${range.from}-${range.to}-${range.group}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  });
}
