import { NextResponse, type NextRequest } from "next/server";
import { requireAdminApi } from "@/lib/server/admin/auth";
import { searchCustomersForCoupon, searchProductsForCoupon } from "@/lib/server/coupons";
import { handle } from "@/lib/server/errors";

/** 쿠폰 만들기 화면의 상품·회원 검색 */
export async function GET(req: NextRequest) {
  return handle(async () => {
    // 회원 검색(이름·이메일)은 쿠폰을 만들고 주는 대표만 쓴다. 쿠폰 '보기' 권한만으로 회원 정보를 훑지 못하게 한다
    const customer = req.nextUrl.searchParams.get("type") === "customer";
    await requireAdminApi(req, customer ? "owner" : "coupons");
    const q = (req.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 50);
    if (!q) return NextResponse.json({ results: [] });
    const results = customer ? await searchCustomersForCoupon(q) : await searchProductsForCoupon(q);
    return NextResponse.json({ results });
  });
}
