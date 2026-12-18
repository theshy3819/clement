// 사용법: npm run db:seed:demo-images -- --yes-demo
// 이미 들어 있는 데모 상품 가운데 사진이 하나도 없는 상품에만 데모 사진(public/demo)을 넣는다. 아무것도 지우지 않는다.
// - 대상: 이름이 데모 상품(src/lib/commerce/mock.ts)과 같고, 대표 사진·추가 사진·전환 썸네일이 모두 비어 있는 상품
// - 사진을 직접 올렸거나 이름을 바꾼 상품, 새로 등록한 상품은 건드리지 않는다. 여러 번 실행해도 결과가 같다.
// 내 PC 의 DB(PGlite·localhost) 에서만, --yes-demo 를 붙였을 때만 실행된다.
// 내장 PGlite 는 한 번에 한 프로세스만 열 수 있으므로 개발 서버를 끄고 실행한다.
import { existsSync } from "node:fs";
import path from "node:path";
import { and, eq, isNull, sql } from "drizzle-orm";
import { assertDemoDb } from "./lib/demo-guard";

async function main() {
  assertDemoDb("db:seed:demo-images");
  const { db, schema } = await import("../src/lib/db");
  const { mockCatalog, demoImages } = await import("../src/lib/commerce/mock");
  const { products } = schema;

  let filled = 0;
  for (const [i, p] of mockCatalog.products.entries()) {
    const urls = demoImages(i);
    const lost = urls.filter((u) => !existsSync(path.resolve("public", u.slice(1))));
    if (lost.length) throw new Error(`데모 사진 파일이 없습니다: ${lost.join(", ")} (npm run demo:images 로 다시 만드세요)`);
    const rows = await db
      .update(products)
      .set({ imageUrl: urls[0], images: urls })
      .where(
        and(
          eq(products.name, p.name),
          isNull(products.imageUrl),
          sql`cardinality(${products.images}) = 0`,
          sql`cardinality(${products.thumbSlides}) = 0`,
        ),
      )
      .returning({ id: products.id });
    filled += rows.length;
  }

  console.log(`✓ 데모 사진을 넣은 상품 ${filled}개 (사진이 이미 있는 상품은 그대로 둠)`);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
