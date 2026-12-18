import { NextResponse, type NextRequest } from "next/server";
import { requireAdminApi } from "@/lib/server/admin/auth";
import { listAdminClaims } from "@/lib/server/claims";
import { handle } from "@/lib/server/errors";

/** 취소·반품·교환 신청 목록 (?status=&type=&id=&page=). 주문 메뉴 권한(보기) */
export async function GET(req: NextRequest) {
  return handle(async () => {
    await requireAdminApi(req, "orders");
    const sp = req.nextUrl.searchParams;
    const num = (k: string) => Math.max(0, Math.floor(Number(sp.get(k))) || 0);
    return NextResponse.json(await listAdminClaims({ status: sp.get("status") ?? "", type: sp.get("type") ?? "", id: num("id") || undefined, page: num("page") || 1 }));
  });
}
