import { NextResponse, type NextRequest } from "next/server";
import { badRequest, handle } from "@/lib/server/errors";
import { replyLabelOf } from "@/lib/reply-label";
import { listProductReviews, reviewSummary } from "@/lib/server/reviews";
import { getSettings } from "@/lib/server/settings";

/** 상품 후기 목록 (?page=&kind=photo|text&sort=recent|high|low). 첫 페이지는 요약과 답변 머리말(replyLabel)을 함께 준다 */
export async function GET(req: NextRequest, ctx: RouteContext<"/api/products/[id]/reviews">) {
  return handle(async () => {
    const id = Number((await ctx.params).id);
    if (!Number.isInteger(id) || id <= 0) throw badRequest("잘못된 상품 번호입니다.");
    const sp = req.nextUrl.searchParams;
    const page = Math.min(100_000, Math.max(1, Math.floor(Number(sp.get("page"))) || 1));
    const sort = (["recent", "high", "low"] as const).find((s) => s === sp.get("sort")) ?? "recent";
    const [list, summary] = await Promise.all([listProductReviews(id, { page, kind: (["photo", "text"] as const).find((k) => k === sp.get("kind")) ?? "all", sort }), page === 1 ? reviewSummary(id) : null]);
    return NextResponse.json({ ...list, summary, ...(page === 1 ? { replyLabel: replyLabelOf((await getSettings()).branding) } : {}) });
  });
}
