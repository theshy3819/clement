import { NextResponse, type NextRequest } from "next/server";
import { handle } from "@/lib/server/errors";
import { remoteFeeFor } from "@/lib/server/shipping";

/** 주문서: 받는 곳 우편번호의 도서산간 추가배송비 (안내용, 실제 금액은 주문 생성 시 서버가 다시 계산) */
export async function GET(req: NextRequest) {
  return handle(async () => {
    const zone = await remoteFeeFor(req.nextUrl.searchParams.get("zipcode") ?? "");
    return NextResponse.json({ remoteFee: zone?.fee ?? 0, zone: zone?.name ?? null });
  });
}
