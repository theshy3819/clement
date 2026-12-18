import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { checkAdminResetToken, resetAdminPassword } from "@/lib/server/admin/password-reset";
import { handle } from "@/lib/server/errors";
import { assertSameOrigin, readJson } from "@/lib/server/http";
import { PASSWORD_MIN_LENGTH } from "@/lib/server/password";
import { clientIp, limit } from "@/lib/server/rate-limit";

const TOKEN = /^[\w-]{20,100}$/;
const input = z.object({
  token: z.string().regex(TOKEN, "링크가 올바르지 않습니다. 비밀번호 찾기를 다시 해 주세요."),
  password: z.string().min(PASSWORD_MIN_LENGTH, `비밀번호는 ${PASSWORD_MIN_LENGTH}자 이상이어야 합니다.`).max(200),
});

const guard = (req: NextRequest) => limit(`admin-reset:ip:${clientIp(req.headers)}`, 30, 3_600_000, "요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.");

/** 재설정 링크가 아직 유효한지 (본문으로 토큰을 받아 주소·로그에 남지 않게) */
export async function PUT(req: NextRequest) {
  return handle(async () => {
    assertSameOrigin(req);
    await guard(req);
    const body = (await readJson(req).catch(() => ({}))) as { token?: unknown };
    const token = typeof body.token === "string" && TOKEN.test(body.token) ? body.token : null;
    return NextResponse.json({ valid: token ? await checkAdminResetToken(token) : false });
  });
}

/** 새 비밀번호 저장. 그 관리자의 모든 로그인이 끊기므로 다시 로그인해야 한다 */
export async function POST(req: NextRequest) {
  return handle(async () => {
    assertSameOrigin(req);
    await guard(req);
    const { token, password } = input.parse(await readJson(req));
    await resetAdminPassword(token, password);
    return NextResponse.json({ ok: true });
  });
}
