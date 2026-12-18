// 검색엔진용 사이트맵·robots 내용 (app/sitemap.ts · app/robots.ts · app/sitemaps/products/[page]/route.ts 가 쓴다).
// - 들어가는 주소: 메인, 분류, 판매 중·품절 상품, 브랜드, 공지, 자주 묻는 질문·후기·약관·개인정보처리방침.
// - 빠지는 주소: 판매안함·휴지통 상품, 숨긴 분류·브랜드, 관리자·마이페이지·장바구니·주문서·주문 화면.
// - '검색엔진에 노출하지 않기'(seo.noindex)를 켠 상점은 사이트맵을 비우고 robots 로 전체를 막는다.
// - 주소의 기준은 SITE_URL (mail/send.ts siteUrl). 운영에서 SITE_URL 이 없으면 주소를 만들 수 없어 비운다.
import { and, asc, inArray, isNull, sql } from "drizzle-orm";
import { cacheLife, cacheTag } from "next/cache";
import { getCommerce, type Category } from "@/lib/commerce";
import { CATALOG_TAG } from "@/lib/commerce/db";
import { db, schema } from "@/lib/db";
import { listBrands } from "./brands";
import { getPublicNotices } from "./content";
import { siteUrl } from "./mail/send";
import { getSettings } from "./settings";

const { products } = schema;

/** 사이트맵 파일 하나에 넣을 수 있는 주소 수 (검색엔진 공통 한도) */
export const SITEMAP_URL_MAX = 50_000;
/** 파일 하나에 넣는 상품 주소 수. 첫 파일(/sitemap.xml)은 상품 말고도 분류·브랜드·공지가 들어가므로 여유를 둔다 */
export const SITEMAP_PRODUCTS_PER_FILE = 40_000;

export type SitemapEntry = { url: string; lastModified?: Date };

/** 검색엔진이 들어오지 않아야 하는 경로 (관리자·API·개인 화면·주문 과정) */
export const ROBOTS_DISALLOW = ["/admin", "/api", "/mypage", "/cart", "/checkout", "/order", "/orders", "/login", "/join"];

const mock = () => process.env.COMMERCE_PROVIDER === "mock";

/** 쇼핑몰에 보이는 상품: 판매 중·품절이고 휴지통에 없는 것 */
const listed = and(inArray(products.status, ["active", "soldout"]), isNull(products.deletedAt));

async function productCount(): Promise<number> {
  "use cache";
  cacheTag(CATALOG_TAG);
  cacheLife("hours");
  if (mock()) return (await getCommerce().getProducts()).length;
  const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(products).where(listed);
  return row?.n ?? 0;
}

/** 상품 주소 한 묶음 (번호 순. page 0 이 첫 묶음) */
async function productRows(page: number, size: number): Promise<{ id: string; updatedAt?: Date }[]> {
  "use cache";
  cacheTag(CATALOG_TAG);
  cacheLife("hours");
  if (mock()) return (await getCommerce().getProducts()).slice(page * size, (page + 1) * size).map((p) => ({ id: p.id }));
  const rows = await db
    .select({ id: products.id, updatedAt: products.updatedAt })
    .from(products)
    .where(listed)
    .orderBy(asc(products.id))
    .limit(size)
    .offset(page * size);
  return rows.map((r) => ({ id: String(r.id), updatedAt: r.updatedAt }));
}

/** 기준 주소. 만들 수 없으면(운영인데 SITE_URL 없음) null */
function baseUrl(): string | null {
  try {
    return siteUrl();
  } catch {
    return null;
  }
}

/** 분류 화면이 있는 분류: 최상위와 그 바로 아래 (proxy.ts categoryExists 와 같은 기준) */
const flat = (tree: Category[]): Category[] => tree.flatMap((c) => [c, ...(c.children ?? [])]);

/** 검색엔진에 알릴 수 있는 상점인지와 기준 주소 */
async function scope(): Promise<string | null> {
  const { seo } = await getSettings();
  return seo.noindex ? null : baseUrl();
}

/** /sitemap.xml 의 내용: 상품 말고 모든 공개 주소 + 상품 첫 묶음 */
export async function sitemapEntries(): Promise<SitemapEntry[]> {
  const site = await scope();
  if (!site) return [];
  const [tree, brands, notices, first] = await Promise.all([
    getCommerce().getCategories(),
    mock() ? [] : listBrands(),
    mock() ? [] : getPublicNotices(),
    productRows(0, SITEMAP_PRODUCTS_PER_FILE),
  ]);
  const at = (path: string, lastModified?: Date): SitemapEntry => ({ url: `${site}${path}`, ...(lastModified ? { lastModified } : {}) });
  const fixed = [at("/"), at("/brand"), at("/reviews"), at("/notice"), at("/faq"), at("/terms"), at("/privacy")];
  const others = [
    ...flat(tree).map((c) => at(`/category/${encodeURIComponent(c.id)}`)),
    ...brands.map((b) => at(`/brand/${encodeURIComponent(b.name)}`)),
    ...notices.map((n) => at(`/notice/${n.id}`, n.createdAt)),
  ];
  const items = first.map((p) => at(`/product/${p.id}`, p.updatedAt));
  // 분류·브랜드가 아주 많은 상점에서도 한도를 넘지 않게: 상품을 먼저 채우고 남는 만큼만 넣는다
  return [...fixed, ...items, ...others].slice(0, SITEMAP_URL_MAX);
}

/** 상품이 첫 묶음을 넘는 상점의 추가 상품 사이트맵 수 (대부분 0) */
export async function extraProductSitemaps(): Promise<number> {
  if (!(await scope())) return 0;
  return Math.max(0, Math.ceil((await productCount()) / SITEMAP_PRODUCTS_PER_FILE) - 1);
}

/** 추가 상품 사이트맵 한 장 (page 1부터). 없는 장이면 null */
export async function productSitemapEntries(page: number): Promise<SitemapEntry[] | null> {
  const site = await scope();
  if (!site || !Number.isInteger(page) || page < 1 || page > (await extraProductSitemaps())) return null;
  return (await productRows(page, SITEMAP_PRODUCTS_PER_FILE)).map((p) => ({ url: `${site}/product/${p.id}`, ...(p.updatedAt ? { lastModified: p.updatedAt } : {}) }));
}

const xmlText = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

/** 사이트맵 XML (추가 상품 사이트맵용. /sitemap.xml 은 Next 가 만든다) */
export function sitemapXml(entries: SitemapEntry[]): string {
  const rows = entries.map((e) => `<url><loc>${xmlText(e.url)}</loc>${e.lastModified ? `<lastmod>${e.lastModified.toISOString()}</lastmod>` : ""}</url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows.join("\n")}\n</urlset>\n`;
}

export type RobotsRules = { rules: { userAgent: string; allow?: string; disallow: string | string[] }; sitemap?: string[] };

/** robots.txt 의 내용. 노출하지 않는 상점은 전체를 막고 사이트맵을 알리지 않는다 */
export async function robotsRules(): Promise<RobotsRules> {
  const { seo } = await getSettings();
  if (seo.noindex) return { rules: { userAgent: "*", disallow: "/" } };
  const rules = { userAgent: "*", allow: "/", disallow: ROBOTS_DISALLOW };
  const site = baseUrl();
  if (!site) return { rules };
  const extra = await extraProductSitemaps();
  return { rules, sitemap: [`${site}/sitemap.xml`, ...Array.from({ length: extra }, (_, i) => `${site}/sitemaps/products/${i + 1}`)] };
}
