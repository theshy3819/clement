import { NextResponse } from "next/server";
import { listDownloadable } from "@/lib/server/coupons";
import { getCustomer } from "@/lib/server/customer/auth";
import { handle } from "@/lib/server/errors";

/** 쿠폰존: 받을 수 있는 다운로드 쿠폰 */
export async function GET() {
  return handle(async () => {
    const me = await getCustomer();
    return NextResponse.json({ coupons: await listDownloadable(me?.id ?? null) }, { headers: { "Cache-Control": "private, no-store" } });
  });
}
