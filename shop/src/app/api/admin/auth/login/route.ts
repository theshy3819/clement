import { NextResponse, type NextRequest } from "next/server";
import { assertSameOrigin, login } from "@/lib/server/admin/auth";
import { loginSchema } from "@/lib/server/admin/validation";
import { AppError, handle } from "@/lib/server/errors";
import { readJson } from "@/lib/server/http";
import { clientIp, limitFailures } from "@/lib/server/rate-limit";

/** 한 IP 에서 (이메일을 바꿔 가며) 관리자 로그인에 이만큼 실패하면 잠시 막는다. 이메일별 잠금은 login 안에 따로 있다 */
const IP_MAX_FAILS = 10;
const IP_WINDOW_MS = 15 * 60_000;

export async function POST(req: NextRequest) {
  return handle(async () => {
    assertSameOrigin(req);
    const { email, password } = loginSchema.parse(await readJson(req));
    const ip = clientIp(req.headers);
    const admin = await limitFailures(
      `admin-login:ip:${ip}`,
      IP_MAX_FAILS,
      IP_WINDOW_MS,
      "로그인 시도가 너무 많습니다. 15분 뒤에 다시 시도해 주세요.",
      (e) => e instanceof AppError && (e.status === 401 || e.status === 423),
      () => login(email, password, ip),
    );
    return NextResponse.json({ admin: { name: admin.name, email: admin.email, role: admin.role } });
  });
}
