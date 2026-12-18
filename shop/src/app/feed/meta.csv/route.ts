// Meta(페이스북·인스타그램) 카탈로그 데이터 피드. 커머스 관리자 > 데이터 소스 > 데이터 피드 > URL 에
// `${SITE_URL}/feed/meta.csv` 를 넣는다. 주소가 .csv 로 끝나야 Meta 가 지원 파일로 알아본다.
// 판매 중·품절 상품 전체를 내보낸다 (판매안함·휴지통 상품은 빠진다). 가격은 쇼핑몰에 보이는 값과 같다.
// 사진은 JPEG 주소로 보낸다 (feedImage). 브랜드가 빈 상품은 쇼핑몰 이름을 브랜드로 쓴다.
import { inArray } from "drizzle-orm";
import { cacheLife, cacheTag } from "next/cache";
import { connection } from "next/server";
import { getCommerce } from "@/lib/commerce";
import { CATALOG_TAG } from "@/lib/commerce/db";
import { db, schema } from "@/lib/db";
import { feedImage } from "@/lib/feed-image";
import { siteUrl } from "@/lib/server/mail/send";
import { getSettings } from "@/lib/server/settings";

const { products } = schema;

const COLUMNS = ["id", "title", "description", "availability", "condition", "price", "sale_price", "link", "image_link", "additional_image_link", "brand"] as const;

/** 따옴표·쉼표·줄바꿈이 있어도 한 칸으로 읽히게 감싼다 */
const cell = (v: string) => `"${v.replace(/"/g, '""')}"`;
const oneLine = (v: string) => v.replace(/\s+/g, " ").trim();

async function feedCsv(): Promise<string> {
  "use cache";
  cacheTag(CATALOG_TAG);
  cacheLife("minutes");

  const [list, settings] = await Promise.all([getCommerce().getProducts(), getSettings()]);
  // 목록에는 없는 설명·추가 사진만 따로 읽는다 (mock 모드는 DB 가 없다)
  const extra = new Map<string, { description: string; images: string[] }>();
  if (process.env.COMMERCE_PROVIDER !== "mock" && list.length) {
    const rows = await db
      .select({ id: products.id, description: products.description, images: products.images })
      .from(products)
      .where(inArray(products.status, ["active", "soldout"]));
    for (const r of rows) extra.set(String(r.id), { description: r.description, images: r.images });
  }

  const site = siteUrl();
  const lines = [COLUMNS.join(",")];
  for (const p of list) {
    // 대표 이미지 없이 전환 썸네일만 넣은 상품은 그 첫 장을 쓴다
    const photo = p.imageUrl ?? p.slides?.[0];
    if (!photo) continue; // 사진 없는 상품은 Meta 가 거절한다
    const more = extra.get(p.id);
    const row: Record<(typeof COLUMNS)[number], string> = {
      id: p.id,
      title: oneLine(p.name).slice(0, 200),
      // 설명은 필수 칸이라 비어 있으면 상품명을 넣는다
      description: (oneLine(more?.description ?? "") || oneLine(p.name)).slice(0, 5000),
      availability: p.soldOut ? "out of stock" : "in stock",
      condition: "new",
      price: `${p.price} KRW`,
      sale_price: p.salePrice !== undefined ? `${p.salePrice} KRW` : "",
      link: `${site}/product/${p.id}`,
      image_link: feedImage(photo, site),
      additional_image_link: (more?.images ?? [])
        .filter((u) => u && u !== photo)
        .slice(0, 10)
        .map((u) => feedImage(u, site))
        .join(","),
      brand: p.brand || settings.shopName,
    };
    lines.push(COLUMNS.map((c) => cell(row[c])).join(","));
  }
  return lines.join("\r\n") + "\r\n";
}

export async function GET() {
  await connection();
  // 피드의 상품·사진 주소는 도메인까지 적어야 한다. 운영에서 SITE_URL 이 없으면 이유를 알 수 있게 답한다
  try {
    siteUrl();
  } catch {
    return new Response("SITE_URL 환경변수가 없어 피드를 만들 수 없습니다.", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  }
  try {
    return new Response(await feedCsv(), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'inline; filename="meta.csv"',
        "Cache-Control": "public, max-age=0, s-maxage=600",
      },
    });
  } catch (e) {
    console.error("[feed/meta.csv]", e);
    return new Response("feed error", { status: 500 });
  }
}
