// 사이트맵·robots: 공개 주소만 들어가는지, 숨긴 것·개인 화면이 빠지는지, '검색엔진에 노출하지 않기'를 따르는지 (메모리 DB)
import { beforeAll, describe, expect, it } from "vitest";
import { db, schema } from "@/lib/db";
import { migrateTestDb } from "@/test/db";
import { DEFAULT_SETTINGS } from "./settings";
import { extraProductSitemaps, productSitemapEntries, robotsRules, ROBOTS_DISALLOW, sitemapEntries, sitemapXml } from "./sitemap";

const { categories, products, hiddenBrands, notices, shopSettings } = schema;
const SITE = "https://shop.example.test";
const ids: Record<string, number> = {};

async function setNoindex(noindex: boolean) {
  const data = { ...DEFAULT_SETTINGS, seo: { ...DEFAULT_SETTINGS.seo, noindex } };
  await db.insert(shopSettings).values({ id: 1, data }).onConflictDoUpdate({ target: shopSettings.id, set: { data } });
}

beforeAll(async () => {
  process.env.SITE_URL = `${SITE}/`;
  await migrateTestDb();
  await db.insert(categories).values([
    { id: "top", name: "상의" },
    { id: "tee", name: "티셔츠", parentId: "top" },
    { id: "secret", name: "숨긴 분류", visible: false },
  ]);
  const rows = await db
    .insert(products)
    .values([
      { name: "판매 중", price: 10000, status: "active", categoryId: "tee", brand: "가나 브랜드" },
      { name: "품절", price: 10000, status: "soldout", categoryId: "tee", brand: "숨긴브랜드" },
      { name: "판매안함", price: 10000, status: "hidden", categoryId: "tee" },
      { name: "휴지통", price: 10000, status: "hidden", categoryId: "tee", deletedAt: new Date() },
    ])
    .returning();
  for (const r of rows) ids[r.name] = r.id;
  await db.insert(hiddenBrands).values({ brand: "숨긴브랜드" });
  const ns = await db
    .insert(notices)
    .values([
      { title: "공지", content: "내용" },
      { title: "내린 공지", content: "내용", active: false },
    ])
    .returning();
  ids.notice = ns[0].id;
  ids.noticeOff = ns[1].id;
  await setNoindex(false);
});

describe("sitemap", () => {
  it("메인·분류·판매 중과 품절 상품·브랜드·공지·안내 화면이 기준 주소(SITE_URL)로 들어간다", async () => {
    const urls = (await sitemapEntries()).map((e) => e.url);
    for (const path of ["/", "/category/top", "/category/tee", `/product/${ids["판매 중"]}`, `/product/${ids["품절"]}`, `/brand/${encodeURIComponent("가나 브랜드")}`, `/notice/${ids.notice}`, "/notice", "/faq", "/terms", "/privacy"]) {
      expect(urls).toContain(`${SITE}${path}`);
    }
    expect(new Set(urls).size).toBe(urls.length);
    expect(urls.every((u) => u.startsWith(`${SITE}/`))).toBe(true);
  });

  it("판매안함·휴지통 상품, 숨긴 분류·브랜드, 내린 공지는 빠진다", async () => {
    const urls = (await sitemapEntries()).map((e) => e.url);
    for (const path of [`/product/${ids["판매안함"]}`, `/product/${ids["휴지통"]}`, "/category/secret", `/brand/${encodeURIComponent("숨긴브랜드")}`, `/notice/${ids.noticeOff}`]) {
      expect(urls).not.toContain(`${SITE}${path}`);
    }
  });

  it("관리자·마이페이지·장바구니·주문서·주문·로그인 화면은 없다", async () => {
    const paths = (await sitemapEntries()).map((e) => new URL(e.url).pathname);
    for (const p of paths) expect(/^\/(admin|api|mypage|cart|checkout|order|orders|login|join|search)(\/|$)/.test(p)).toBe(false);
  });

  it("상품에는 마지막으로 고친 때가 붙는다", async () => {
    const entry = (await sitemapEntries()).find((e) => e.url === `${SITE}/product/${ids["판매 중"]}`);
    expect(entry?.lastModified).toBeInstanceOf(Date);
  });

  it("상품이 한 파일에 다 들어가면 추가 사이트맵은 없다", async () => {
    expect(await extraProductSitemaps()).toBe(0);
    expect(await productSitemapEntries(1)).toBeNull();
    expect(await productSitemapEntries(0)).toBeNull();
  });

  it("추가 사이트맵 XML 은 주소의 특수문자를 바꿔 적는다", () => {
    const xml = sitemapXml([{ url: `${SITE}/product/1?a=1&b=<2>`, lastModified: new Date("2026-01-02T03:04:05Z") }]);
    expect(xml).toContain(`<loc>${SITE}/product/1?a=1&amp;b=&lt;2&gt;</loc>`);
    expect(xml).toContain("<lastmod>2026-01-02T03:04:05.000Z</lastmod>");
  });
});

describe("robots", () => {
  it("전체를 열고 관리자·API·개인 화면·주문 과정만 막는다. 사이트맵 주소를 알린다", async () => {
    const r = await robotsRules();
    expect(r.rules).toEqual({ userAgent: "*", allow: "/", disallow: ROBOTS_DISALLOW });
    for (const p of ["/admin", "/api", "/mypage", "/cart", "/checkout", "/order", "/orders", "/login", "/join"]) expect(ROBOTS_DISALLOW).toContain(p);
    expect(r.sitemap).toEqual([`${SITE}/sitemap.xml`]);
  });

  it("'검색엔진에 노출하지 않기'를 켜면 전체를 막고 사이트맵도 비운다", async () => {
    await setNoindex(true);
    try {
      expect(await robotsRules()).toEqual({ rules: { userAgent: "*", disallow: "/" } });
      expect(await sitemapEntries()).toEqual([]);
      expect(await extraProductSitemaps()).toBe(0);
    } finally {
      await setNoindex(false);
    }
    expect((await sitemapEntries()).length).toBeGreaterThan(0);
  });
});
