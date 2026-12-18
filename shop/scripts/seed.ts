// 사용법: npm run db:seed -- --yes-demo   기존 카탈로그/장바구니/주문을 비우고 더미 데이터를 넣는다 (개발용. 내 PC 의 DB 에서만 실행된다).
// 넣는 내용: 분류와 상품은 src/lib/commerce/mock.ts (여러 업종이 섞인 잡화점), 큰 배너는 src/lib/commerce/home.ts, 사진은 public/demo.
// 큰 배너는 배너가 하나도 없을 때만 넣는다 (직접 만든 배너를 지우지 않는다).
import { sql } from "drizzle-orm";
import type { Category } from "../src/lib/commerce/types";
import { assertDemoDb } from "./lib/demo-guard";

/** "linear-gradient(135deg, #aaaaaa 0%, #bbbbbb 100%)" 에서 두 색을 꺼낸다 */
const gradientColors = (css: string) => (css.match(/#[0-9a-fA-F]{6}/g) ?? []).slice(0, 2);

async function main() {
  assertDemoDb("db:seed");

  const { db, schema } = await import("../src/lib/db");
  const { mockCatalog, mockAutoRules, demoImages, demoSeeds } = await import("../src/lib/commerce/mock");
  const { homeBanners } = await import("../src/lib/commerce/home");

  await db.execute(
    sql`TRUNCATE payments, order_items, orders, cart_items, carts, product_variants, products, categories RESTART IDENTITY CASCADE`,
  );

  const flat: (typeof schema.categories.$inferInsert)[] = [];
  const walk = (list: Category[], parentId: string | null) =>
    list.forEach((c, i) => {
      flat.push({ id: c.id, name: c.name, parentId, sort: i, autoRule: mockAutoRules[c.id] ?? null, accent: !!c.accent });
      if (c.children) walk(c.children, c.id);
    });
  walk(mockCatalog.categories, null);
  await db.insert(schema.categories).values(flat);

  for (const [i, p] of demoSeeds.entries()) {
    const [row] = await db
      .insert(schema.products)
      .values({
        name: p.name,
        // 옵션이 있으면 옵션명을 같이 적는다. 비워 두면 '옵션 없는 상품'으로 읽혀 정합성 점검에 걸린다
        optionSubjects: p.subjects,
        // 상품 종류는 설정(productKinds)의 목록에 있는 것만 쓴다. 새 상점의 목록은 "일반" 하나다
        kind: "general",
        categoryId: p.categoryId,
        price: p.price,
        salePrice: p.salePrice ?? null,
        description: p.description,
        tone: mockCatalog.products[i].tone,
        // 데모 사진 (public/demo). 추가 사진 목록은 대표 사진을 맨 앞에 둔다 (관리자 상품 화면과 같은 규칙)
        imageUrl: demoImages(i)[0],
        images: demoImages(i),
        brand: p.brand,
        badges: p.badges ?? [],
        // 상품정보제공고시: 어느 품목에나 있는 항목만 채운다 (기본 틀 '기타 재화')
        notice: { model: p.name, origin: "대한민국", manufacturer: `${p.brand} (견본)` },
        minQty: p.minQty ?? 1,
        maxQty: p.maxQty ?? 0,
        shippingType: p.shippingType ?? "default",
        shippingExtra: p.shippingExtra ?? 0,
        sort: i,
      })
      .returning({ id: schema.products.id });

    await db.insert(schema.productVariants).values(
      p.options.map((o, j) => ({
        productId: row.id,
        optionName: o.values.length ? o.values.join(" / ") : "기본",
        optionValues: o.values,
        stock: o.stock,
        priceDelta: o.delta,
        sort: j,
      })),
    );
  }

  // 큰 배너: 하나도 없을 때만
  const [{ n: bannerCount }] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.banners);
  if (bannerCount === 0) {
    await db.insert(schema.banners).values(
      homeBanners.map((b, i) => {
        const [bgFrom = "#f3f4f6", bgTo = "#e5e7eb"] = gradientColors(b.background);
        return {
          position: "hero" as const,
          eyebrow: b.eyebrow ?? "",
          title: b.title,
          subtitle: b.subtitle ?? "",
          href: b.href,
          imageUrl: b.imageUrl ?? null,
          mobileImageUrl: b.mobileImageUrl ?? null,
          bgFrom,
          bgTo,
          dark: !!b.dark,
          sortOrder: i,
        };
      }),
    );
  }

  console.log(`✓ seeded ${flat.length} categories, ${demoSeeds.length} products${bannerCount === 0 ? `, ${homeBanners.length} banners` : ""}`);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
