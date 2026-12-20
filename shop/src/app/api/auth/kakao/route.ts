import { NextResponse, type NextRequest } from "next/server";
import { kakaoAuthorizeUrl, kakaoEnabled, safeNextPath } from "@/lib/server/customer/kakao";

/** 카카오 로그인 시작: 카카오 동의 화면으로 보낸다 */
export async function GET(req: NextRequest) {
  if (!kakaoEnabled()) return NextResponse.redirect(new URL("/login?error=kakao", req.url));
  const next = safeNextPath(req.nextUrl.searchParams.get("next"));
  return NextResponse.redirect(await kakaoAuthorizeUrl(next));
}
