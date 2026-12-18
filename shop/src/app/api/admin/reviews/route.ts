import { NextResponse, type NextRequest } from "next/server";
import { requireAdminApi } from "@/lib/server/admin/auth";
import { handle } from "@/lib/server/errors";
import { searchProductsForReview } from "@/lib/server/reviews";

/** 후기 연결 화면의 상품 검색 */
export async function GET(req: NextRequest) {
  return handle(async () => {
    await requireAdminApi(req, "reviews", "read");
    const q = (req.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 50);
    return NextResponse.json({ results: q ? await searchProductsForReview(q) : [] });
  });
}
