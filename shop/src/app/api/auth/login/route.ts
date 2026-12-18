import { NextResponse, type NextRequest } from "next/server";
import { login } from "@/lib/server/customer/auth";
import { loginSchema } from "@/lib/server/customer/validation";
import { AppError, handle } from "@/lib/server/errors";
import { assertSameOrigin, readJson } from "@/lib/server/http";
import { clientIp, limitFailures } from "@/lib/server/rate-limit";

/** 한 IP 에서 로그인에 이만큼 실패하면 잠시 막는다 (여러 계정에 비밀번호를 대입하는 것 방지. 계정별 잠금은 login 안에 따로 있다) */
const IP_MAX_FAILS = 20;
const IP_WINDOW_MS = 10 * 60_000;

export async function POST(req: NextRequest) {
  return handle(async () => {
    assertSameOrigin(req);
    const { email, password } = loginSchema.parse(await readJson(req));
    const customer = await limitFailures(
      `login:ip:${clientIp(req.headers)}`,
      IP_MAX_FAILS,
      IP_WINDOW_MS,
      "로그인 시도가 너무 많습니다. 10분 뒤에 다시 시도해 주세요.",
      (e) => e instanceof AppError && (e.status === 401 || e.status === 423),
      () => login(email, password),
    );
    return NextResponse.json({ customer: { name: customer.name } });
  });
}
