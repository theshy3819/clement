import { NextResponse, type NextRequest } from "next/server";
import { requireCustomerApi } from "@/lib/server/customer/auth";
import { handle, tooMany } from "@/lib/server/errors";
import { assertSameOrigin, readJson } from "@/lib/server/http";
import { createInquiry, inquiryInput } from "@/lib/server/inquiries";
import { hit } from "@/lib/server/rate-limit";

/** 1:1 문의 쓰기 */
export async function POST(req: NextRequest) {
  return handle(async () => {
    assertSameOrigin(req);
    const me = await requireCustomerApi();
    // 도배 방지: 한 시간에 10건
    if ((await hit(`inquiry:${me.id}`, 3_600_000)) > 10) throw tooMany("문의를 너무 많이 남기셨습니다. 잠시 후 다시 시도해 주세요.");
    const r = await createInquiry(me, inquiryInput.parse(await readJson(req)));
    return NextResponse.json(r, { status: 201 });
  });
}
