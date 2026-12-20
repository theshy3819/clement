import { NextResponse, type NextRequest } from "next/server";
import { getCommerce } from "@/lib/commerce";
import { handle } from "@/lib/server/errors";

/** ?category=분류  또는  ?ids=1,2,3 (최근 본 상품: 준 순서대로, 20개까지) */
export async function GET(req: NextRequest) {
  return handle(async () => {
    const ids = req.nextUrl.searchParams.get("ids");
    if (ids !== null) {
      const want = [...new Set(ids.split(",").filter((v) => /^\d{1,10}$/.test(v)))].slice(0, 20);
      const all = want.length ? await getCommerce().getProducts() : [];
      const byId = new Map(all.map((p) => [p.id, p]));
      return NextResponse.json({ products: want.flatMap((id) => byId.get(id) ?? []) });
    }
    const categoryId = req.nextUrl.searchParams.get("category") ?? undefined;
    const products = await getCommerce().getProducts({ categoryId });
    return NextResponse.json({ products });
  });
}
