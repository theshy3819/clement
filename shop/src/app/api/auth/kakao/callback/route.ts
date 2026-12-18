import { NextResponse, type NextRequest } from "next/server";
import { handleKakaoCallback } from "@/lib/server/customer/kakao";

/** 카카오에서 돌아오는 곳 (카카오 콘솔의 Redirect URI) */
export async function GET(req: NextRequest) {
  const r = await handleKakaoCallback(req.nextUrl.searchParams);
  const to = r.kind === "login" ? r.next : r.kind === "signup" ? "/join/kakao" : "/login?error=kakao";
  return NextResponse.redirect(new URL(to, req.url));
}
