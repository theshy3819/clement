import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { robotsRules } from "@/lib/server/sitemap";

/**
 * /robots.txt. 관리자·API·마이페이지·장바구니·주문 과정은 막고 나머지는 연다.
 * 관리자 > 검색 노출에서 '검색엔진에 노출하지 않기'를 켜면 전체를 막는다.
 */
export default async function robots(): Promise<MetadataRoute.Robots> {
  await connection();
  return robotsRules();
}
