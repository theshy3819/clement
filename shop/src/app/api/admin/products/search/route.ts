import { NextResponse, type NextRequest } from "next/server";
import { requireAdminApi } from "@/lib/server/admin/auth";
import { searchAdminProducts } from "@/lib/server/admin/products";
import { handle } from "@/lib/server/errors";

/** 혜택·진열 화면의 상품 검색 (?q=단어 단어&category=분류) */
export async function GET(req: NextRequest) {
  return handle(async () => {
    await requireAdminApi(req, ["products", "display"]);
    const sp = req.nextUrl.searchParams;
    const q = (sp.get("q") ?? "").trim().slice(0, 60);
    const category = sp.get("category") || undefined;
    return NextResponse.json({ results: q || category ? await searchAdminProducts(q, category) : [] });
  });
}
