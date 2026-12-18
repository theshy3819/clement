import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { sitemapEntries } from "@/lib/server/sitemap";

/**
 * /sitemap.xml. 내용은 lib/server/sitemap.ts 가 정한다 (공개 화면과 판매 중·품절 상품만. 노출하지 않는 상점은 빈 목록).
 * 상품이 아주 많아 한 파일에 다 못 담는 상점은 나머지를 /sitemaps/products/{n} 으로 나눠 내고 robots.txt 가 같이 알린다.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // 설정·상품이 바뀌면 바로 따라가게 요청 때 만든다 (안쪽 조회는 캐시된다)
  await connection();
  return sitemapEntries();
}
