import { NextResponse, type NextRequest } from "next/server";
import { checkResetToken, resetPassword } from "@/lib/server/customer/password-reset";
import { resetPasswordSchema } from "@/lib/server/customer/validation";
import { handle } from "@/lib/server/errors";
import { assertSameOrigin, readJson } from "@/lib/server/http";

/** 재설정 링크가 아직 유효한지 (본문으로 토큰을 받아 주소·로그에 남지 않게) */
export async function PUT(req: NextRequest) {
  return handle(async () => {
    assertSameOrigin(req);
    const body = (await readJson(req).catch(() => ({}))) as { token?: unknown };
    const token = typeof body.token === "string" && /^[\w-]{20,100}$/.test(body.token) ? body.token : null;
    return NextResponse.json({ valid: token ? await checkResetToken(token) : false });
  });
}

/** 새 비밀번호 저장. 그 회원의 모든 로그인이 끊기므로 다시 로그인해야 한다 */
export async function POST(req: NextRequest) {
  return handle(async () => {
    assertSameOrigin(req);
    const { token, password } = resetPasswordSchema.parse(await readJson(req));
    await resetPassword(token, password);
    return NextResponse.json({ ok: true });
  });
}
