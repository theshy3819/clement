// 사용법: npm run db:seed:mock -- --yes-demo   개발 DB 의 샘플 상품에 목업 사진·상세 이미지·후기·상품문의를 채운다 (개발용).
// 먼저 npm run db:seed (샘플 상품) 와 npm run mock:images (사진 생성) 가 되어 있어야 한다.
// - 사진: MOCK_IMAGE_DIR(기본 .data/mock-images)의 PNG 를 JPG 로 줄여 업로드 폴더(UPLOAD_DIR, 기본 .data/uploads)에
//   실제 업로드처럼 WebP 여러 크기(mock<키>-<내용해시>s.webp 등)로 저장하고 /uploads/<파일명> 주소로 저장한다. 같은 사진은 같은 이름이라 다시 실행해도 쌓이지 않는다.
// - 상품: 이름이 scripts/mock/catalog.ts 와 같은 상품만 바꾼다 (다른 테스트 상품은 건드리지 않음).
// - 후기/문의: 회원·주문과 연결되지 않은 샘플만 지우고 다시 넣는다.
// - 상세 이미지: products.detail_images 컬럼이 있으면 넣고, 없으면 건너뛴다.
// 내 PC 의 DB(PGlite·localhost) 에서만, --yes-demo 를 붙였을 때만 실행된다. 샘플 후기·문의가 들어가므로 운영 DB 에는 절대 넣지 않는다.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, unlinkSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { and, asc, inArray, isNull, sql } from "drizzle-orm";
import { assertDemoDb } from "./lib/demo-guard";
import { saveMockImage } from "./lib/local-image";
import { mockProducts, questions, shotsOf, textReviews } from "./mock/catalog";

const srcDir = path.resolve(process.env.MOCK_IMAGE_DIR ?? ".data/mock-images");
const uploadDir = path.resolve(process.env.UPLOAD_DIR ?? ".data/uploads");
const DAY = 86_400_000;

/** 원본 PNG → 실제 업로드처럼 WebP 여러 크기로 업로드 폴더에 저장하고 /uploads 주소를 돌려준다 */
async function upload(file: string, width: number, used: Set<string>): Promise<string | null> {
  const src = path.join(srcDir, file);
  if (!existsSync(src)) return null;
  const sharp = (await import("sharp")).default;
  const resized = await sharp(await readFile(src)).resize({ width, withoutEnlargement: true }).png().toBuffer();
  const { url, names } = await saveMockImage(resized, path.basename(file, ".png"), uploadDir);
  for (const n of names) used.add(n);
  return url;
}

/** 이름으로 정해지는 의사 난수 (다시 실행해도 같은 결과) */
function seeded(text: string) {
  let h = createHash("md5").update(text).digest().readUInt32LE(0);
  return () => ((h = (h * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

async function main() {
  assertDemoDb("db:seed:mock");
  const { db, schema } = await import("../src/lib/db");
  const { products, productVariants, reviews, productQuestions } = schema;

  await mkdir(uploadDir, { recursive: true });
  const rows = await db
    .select({ id: products.id, name: products.name, categoryId: products.categoryId })
    .from(products)
    .where(inArray(products.name, mockProducts.map((p) => p.name)))
    .orderBy(asc(products.id));
  const byName = new Map<string, (typeof rows)[number]>();
  for (const r of rows) if (!byName.has(r.name)) byName.set(r.name, r);
  if (!byName.size) throw new Error("샘플 상품이 없습니다. 먼저 npm run db:seed 를 실행하세요.");

  const [{ exists: hasDetail }] = (
    await db.execute<{ exists: boolean }>(
      sql`SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'products' AND column_name = 'detail_images') AS exists`,
    )
  ).rows;

  const variants = await db
    .select({ productId: productVariants.productId, optionName: productVariants.optionName })
    .from(productVariants)
    .where(inArray(productVariants.productId, rows.map((r) => r.id)));

  const used = new Set<string>();
  const reviewImages = new Map<string, string>();
  let photos = 0;
  let missing = 0;

  for (const p of mockProducts) {
    const row = byName.get(p.name);
    if (!row) {
      console.warn(`· 상품 없음: ${p.name}`);
      continue;
    }
    const url: Record<string, string | null> = {};
    for (const kind of shotsOf(p)) {
      url[kind] = await upload(`${p.key}-${kind}.png`, kind === "main" || kind === "alt" ? 1200 : 1000, used);
      if (url[kind]) photos++;
      else missing++;
    }
    if (p.photoReview) {
      const r = await upload(`${p.key}-review.png`, 1080, used);
      if (r) reviewImages.set(p.key, r);
      else missing++;
    }
    const detail = (["scene", "detail", "flat"] as const).map((k) => url[k]).filter((u): u is string => !!u);
    await db
      .update(products)
      .set({
        // 목업 사진이 없으면 지금 사진(데모 그림 등)을 그대로 둔다
        ...(url.main ? { imageUrl: url.main, images: url.alt ? [url.main, url.alt] : [url.main] } : {}),
        updatedAt: new Date(),
      })
      .where(sql`${products.id} = ${row.id}`);
    // 목업 사진이 없어졌는데 예전 목업 주소가 남아 있으면 비운다 (아래에서 그 파일을 지우므로 깨진 사진이 된다)
    if (!url.main) await db.execute(sql`UPDATE products SET image_url = NULL, images = '{}' WHERE id = ${row.id} AND image_url LIKE '/uploads/mock%'`);
    // schema.ts 에 아직 컬럼이 없을 수 있어 SQL 로 직접 넣는다 (배열은 Postgres 배열 문자열로 넘김; /uploads 주소라 따옴표·쉼표 없음)
    const literal = `{${detail.map((u) => `"${u}"`).join(",")}}`;
    if (hasDetail) await db.execute(sql`UPDATE products SET detail_images = ${literal}::text[] WHERE id = ${row.id}`);
  }

  // 이전 실행에서 남은 목업 파일 정리 (mock 으로 시작하는 파일만)
  for (const f of readdirSync(uploadDir)) if (f.startsWith("mock") && !used.has(f)) unlinkSync(path.join(uploadDir, f));

  // ---- 후기
  const ids = [...byName.values()].map((r) => r.id);
  await db.delete(reviews).where(and(isNull(reviews.orderItemId), isNull(reviews.customerId)));
  const now = Date.now();
  const reviewRows: (typeof reviews.$inferInsert)[] = [];
  for (const p of mockProducts) {
    const row = byName.get(p.name);
    if (!row) continue;
    const rand = seeded(p.key);
    const options = variants.filter((v) => v.productId === row.id).map((v) => v.optionName);
    const option = () => options[Math.floor(rand() * options.length)] ?? "기본";
    if (p.photoReview) {
      const r = p.photoReview;
      const createdAt = new Date(now - Math.floor(1 + rand() * 20) * DAY);
      reviewRows.push({
        productId: row.id,
        authorName: r.author,
        optionName: option(),
        rating: r.rating,
        content: r.content,
        images: reviewImages.has(p.key) ? [reviewImages.get(p.key)!] : [],
        adminReply: r.reply ?? null,
        repliedAt: r.reply ? new Date(createdAt.getTime() + DAY / 3) : null,
        createdAt,
      });
    }
    // 후기 문구는 상위 분류(분류 id 의 앞부분)별로 고른다
    const pool = textReviews[row.categoryId.split("-")[0]] ?? textReviews.living;
    const count = 2 + Math.floor(rand() * 3); // 2~4개
    const start = Math.floor(rand() * pool.length);
    for (let i = 0; i < Math.min(count, pool.length); i++) {
      const [authorName, rating, content] = pool[(start + i) % pool.length];
      reviewRows.push({
        productId: row.id,
        authorName,
        optionName: option(),
        rating,
        content,
        createdAt: new Date(now - Math.floor(3 + rand() * 60) * DAY - Math.floor(rand() * DAY)),
      });
    }
  }
  await db.insert(reviews).values(reviewRows);

  // ---- 상품 문의
  await db.delete(productQuestions).where(and(isNull(productQuestions.customerId), inArray(productQuestions.productId, ids)));
  const keyToId = new Map(mockProducts.map((p) => [p.key, byName.get(p.name)?.id]));
  const qRows = questions
    .map(([key, authorName, title, content, secret, answer], i) => {
      const productId = keyToId.get(key);
      if (!productId) return null;
      const createdAt = new Date(now - (questions.length - i) * 2 * DAY);
      return {
        productId,
        authorName,
        title,
        content,
        secret,
        answer,
        answeredAt: answer ? new Date(createdAt.getTime() + DAY / 2) : null,
        createdAt,
      };
    })
    .filter((q) => q !== null);
  if (qRows.length) await db.insert(productQuestions).values(qRows);

  console.log(
    `✓ 상품 ${byName.size}개: 사진 ${photos}장${missing ? ` (없는 사진 ${missing}장 — npm run mock:images)` : ""}, 상세 이미지 ${hasDetail ? "채움" : "건너뜀(detail_images 컬럼 없음)"}`,
  );
  console.log(`✓ 후기 ${reviewRows.length}개 (사진 후기 ${reviewImages.size}개), 상품 문의 ${qRows.length}개`);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
