import { NextResponse, type NextRequest } from "next/server";
import { requestPasswordReset } from "@/lib/server/customer/password-reset";
import { forgotPasswordSchema } from "@/lib/server/customer/validation";
import { handle } from "@/lib/server/errors";
import { assertSameOrigin, readJson } from "@/lib/server/http";
import { clientIp, limit } from "@/lib/server/rate-limit";

/** 비밀번호 찾기: 가입 여부와 관계없이 같은 응답 */
export async function POST(req: NextRequest) {
  return handle(async () => {
    assertSameOrigin(req);
    const { email } = forgotPasswordSchema.parse(await readJson(req));
    // 한 IP 에서 여러 회원에게 재설정 메일을 뿌리지 못하게 (회원별 제한은 requestPasswordReset 안에 있다)
    await limit(`forgot:ip:${clientIp(req.headers)}`, 10, 3_600_000, "요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.");
    await requestPasswordReset(email);
    return NextResponse.json({ ok: true });
  });
}
