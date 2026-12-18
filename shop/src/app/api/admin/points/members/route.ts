import { NextResponse, type NextRequest } from "next/server";
import { requireAdminApi } from "@/lib/server/admin/auth";
import { searchCustomersForCoupon } from "@/lib/server/coupons";
import { handle } from "@/lib/server/errors";

/** 적립금 지급 화면의 회원 검색 (이름·이메일·휴대폰) */
export async function GET(req: NextRequest) {
  return handle(async () => {
    await requireAdminApi(req, "members");
    const q = (req.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 50);
    return NextResponse.json({ results: q ? await searchCustomersForCoupon(q) : [] });
  });
}
