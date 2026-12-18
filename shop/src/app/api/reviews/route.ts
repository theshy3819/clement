import { NextResponse, type NextRequest } from "next/server";
import { requireCustomerApi } from "@/lib/server/customer/auth";
import { reviewSchema } from "@/lib/server/customer/validation";
import { handle } from "@/lib/server/errors";
import { assertSameOrigin, readJson } from "@/lib/server/http";
import { createReview } from "@/lib/server/reviews";

/** 리뷰 작성: 로그인 회원 + 본인 주문 + 배송 완료 상품만 */
export async function POST(req: NextRequest) {
  return handle(async () => {
    assertSameOrigin(req);
    const customer = await requireCustomerApi();
    const input = reviewSchema.parse(await readJson(req));
    const r = await createReview(customer, input);
    return NextResponse.json(r, { status: 201 });
  });
}
