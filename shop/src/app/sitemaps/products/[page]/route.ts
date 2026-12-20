// 추가 상품 사이트맵 (/sitemaps/products/1, 2, …). 상품이 /sitemap.xml 한 파일에 다 들어가지 않는 상점에서만 쓰인다.
// 주소는 robots.txt 가 알린다 (lib/server/sitemap.ts robotsRules). 없는 장은 404.
import { connection } from "next/server";
import { productSitemapEntries, sitemapXml } from "@/lib/server/sitemap";

export async function GET(_req: Request, ctx: RouteContext<"/sitemaps/products/[page]">) {
  await connection();
  const { page } = await ctx.params;
  const entries = /^\d{1,4}$/.test(page) ? await productSitemapEntries(Number(page)) : null;
  if (!entries) return new Response("not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  return new Response(sitemapXml(entries), { headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=0, s-maxage=3600" } });
}
