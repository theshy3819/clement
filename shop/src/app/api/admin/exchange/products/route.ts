import { NextResponse, type NextRequest } from "next/server";
import { requireAdminApi } from "@/lib/server/admin/auth";
import { exchangeSearchSchema, searchExchangeProducts } from "@/lib/server/admin/exchange";
import { handle } from "@/lib/server/errors";

/** 교환 처리 창의 '주문 상품 선택': ?q=&field=name|code&category= (최대 50개) */
export async function GET(req: NextRequest) {
  return handle(async () => {
    await requireAdminApi(req, "orders", "write");
    const sp = req.nextUrl.searchParams;
    const input = exchangeSearchSchema.parse({ q: sp.get("q") ?? "", field: sp.get("field") ?? "name", category: sp.get("category") ?? "" });
    return NextResponse.json(await searchExchangeProducts(input));
  });
}
