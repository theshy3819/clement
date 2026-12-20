import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { listCustomerCoupons, registerCouponCode } from "@/lib/server/coupons";
import { requireCustomerApi } from "@/lib/server/customer/auth";
import { AppError, handle } from "@/lib/server/errors";
import { assertSameOrigin, readJson } from "@/lib/server/http";
import { limitFailures } from "@/lib/server/rate-limit";

export async function GET() {
  return handle(async () => {
    const c = await requireCustomerApi();
    return NextResponse.json({ coupons: await listCustomerCoupons(c.id) }, { headers: { "Cache-Control": "private, no-store" } });
  });
}

/** 쿠폰 코드 등록 */
export async function POST(req: NextRequest) {
  return handle(async () => {
    assertSameOrigin(req);
    const c = await requireCustomerApi();
    const { code } = z.object({ code: z.string().trim().min(1, "쿠폰 코드를 입력하세요.").max(40) }).parse(await readJson(req));
    // 쿠폰 코드를 대입해 맞히지 못하게: 틀린 코드를 10분에 10번 넣으면 잠시 막는다
    const name = await limitFailures(
      `coupon-code:${c.id}`,
      10,
      10 * 60_000,
      "쿠폰 코드를 너무 많이 틀리셨습니다. 10분 뒤에 다시 시도해 주세요.",
      (e) => e instanceof AppError && e.status === 404,
      () => registerCouponCode(c.id, code),
    );
    return NextResponse.json({ name }, { status: 201 });
  });
}
