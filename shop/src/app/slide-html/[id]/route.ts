import { type NextRequest } from "next/server";
import { getBannerHtml } from "@/lib/server/content";

/**
 * 모션 배너: 관리자가 올린 HTML 파일을 그대로 내려준다. 메인 슬라이드가 iframe(sandbox) 으로 띄운다.
 * 올린 HTML 이 쇼핑몰의 쿠키·화면에 닿지 못하게 응답에도 CSP sandbox 를 건다 — 이 주소를 직접 열어도 출처가 따로 떨어진다.
 * ?m=1 이면 모바일용.
 */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const id = Number((await ctx.params).id);
  const html = Number.isInteger(id) && id > 0 && id <= 2_147_483_647 ? await getBannerHtml(id, req.nextUrl.searchParams.get("m") ? "mobile" : "pc") : null;
  if (html === null) return new Response("Not found", { status: 404 });
  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": "sandbox allow-scripts",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      // 주소의 v 가 고칠 때마다 바뀌므로 길게 캐시해도 된다
      "Cache-Control": req.nextUrl.searchParams.has("v") ? "public, max-age=86400" : "no-store",
    },
  });
}