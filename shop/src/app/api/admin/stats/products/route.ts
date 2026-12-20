import { type NextRequest } from "next/server";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { productSalesRank, rankCsv, RANK_PAGE_SIZE } from "@/lib/server/admin/stats";
import { handle } from "@/lib/server/errors";

/** 상품판매순위 CSV (지금 조건 그대로, 최대 2,000개) */
export async function GET(req: NextRequest) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "stats");
    const p = req.nextUrl.searchParams;
    const opts = { from: p.get("from") ?? undefined, to: p.get("to") ?? undefined, category: p.get("category") || undefined, sort: p.get("sort") ?? undefined };
    const all = [];
    let range;
    for (let page = 1; page <= 2000 / RANK_PAGE_SIZE; page++) {
      const r = await productSalesRank({ ...opts, page });
      range = r.range;
      all.push(...r.rows);
      if (page >= r.pages) break;
    }
    await audit(admin.id, "stats.rank.export", "stats", opts);
    return new Response(rankCsv(all), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="product-rank-${range!.from}-${range!.to}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  });
}
