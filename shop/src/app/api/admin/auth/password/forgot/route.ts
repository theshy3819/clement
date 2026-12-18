import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requestAdminPasswordReset } from "@/lib/server/admin/password-reset";
import { handle } from "@/lib/server/errors";
import { assertSameOrigin, readJson } from "@/lib/server/http";
import { clientIp, limit } from "@/lib/server/rate-limit";

const input = z.object({ email: z.email("이메일 형식을 확인해 주세요.").max(200) });

/** 관리자 비밀번호 찾기: 계정이 있든 없든 같은 응답 */
export async function POST(req: NextRequest) {
  return handle(async () => {
    assertSameOrigin(req);
    const { email } = input.parse(await readJson(req));
    // 한 IP 에서 여러 주소로 재설정 메일을 뿌리지 못하게 (계정별 제한은 requestAdminPasswordReset 안에 있다)
    await limit(`admin-forgot:ip:${clientIp(req.headers)}`, 5, 3_600_000, "요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.");
    await requestAdminPasswordReset(email);
    return NextResponse.json({ ok: true });
  });
}
