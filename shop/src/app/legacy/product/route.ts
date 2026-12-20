import { and, eq, inArray, isNull } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db, schema } from "@/lib/db";
import { getSettings } from "@/lib/server/settings";

const { products } = schema;

/**
 * 이전 쇼핑몰의 상품 주소를 새 상품 화면으로 보낸다: /legacy/product?no=<예전 상품번호>
 * 상품을 옮겨 올 때 products.external_id 에 "<출처>:<번호>" 를 적어 두고, 설정의 '이전 쇼핑몰 구분 값'에 그 출처 이름을 넣으면 동작한다.
 * 옛 도메인 자체는 호스팅의 도메인 리다이렉트로 이 주소에 연결한다.
 * 찾으면 301(검색엔진이 새 주소로 바꿔 기억한다), 못 찾으면 첫 화면으로 보낸다.
 */
export async function GET(req: NextRequest) {
  const home = NextResponse.redirect(new URL("/", req.url), 302);
  const p = req.nextUrl.searchParams;
  const no = (p.get("no") ?? p.get("product_no") ?? "").trim();
  if (!/^[\w-]{1,40}$/.test(no)) return home;
  try {
    const { legacy } = await getSettings();
    if (!legacy.platform) return home;
    const [row] = await db
      .select({ id: products.id })
      .from(products)
      .where(and(eq(products.externalId, `${legacy.platform}:${no}`), inArray(products.status, ["active", "soldout"]), isNull(products.deletedAt)));
    if (!row) return home;
    return NextResponse.redirect(new URL(`/product/${row.id}`, req.url), 301);
  } catch (e) {
    console.error("[legacy] 상품 주소 연결 실패", e);
    return home;
  }
}
