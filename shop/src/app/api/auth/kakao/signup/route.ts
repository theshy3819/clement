import { NextResponse, type NextRequest } from "next/server";
import { completeKakaoSignup } from "@/lib/server/customer/kakao";
import { kakaoSignupSchema, marketingChoice } from "@/lib/server/customer/validation";
import { assertJoinAllowed, recordJoin } from "@/lib/server/customer/join-guard";
import { handle } from "@/lib/server/errors";
import { assertSameOrigin, readJson } from "@/lib/server/http";

/** 카카오 로그인 뒤 가입 마무리 */
export async function POST(req: NextRequest) {
  return handle(async () => {
    assertSameOrigin(req);
    const input = kakaoSignupSchema.parse(await readJson(req));
    await assertJoinAllowed(input, req.headers);
    const { customer, next } = await completeKakaoSignup({ ...input, marketing: marketingChoice(input.agreeMarketingEmail, input.agreeMarketingSms, input.agreeMarketing) });
    await recordJoin(req.headers);
    return NextResponse.json({ customer: { name: customer.name }, next }, { status: 201 });
  });
}
