// 메인 진열 관리 (BEST·NEW 같은 묶음별 진열)
import { asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { BADGE_ID } from "@/lib/badges";
import { db, schema } from "@/lib/db";
import { invalidateCatalog } from "../catalog";
import { image } from "../content";
import { badRequest, notFound } from "../errors";

const { homeSections, homeSectionProducts, products, categories } = schema;

/** 한 진열에 직접 고를 수 있는 상품 수 (원본 섹션 최대 30) */
export const MAX_PICKS = 30;


export const homeSectionInput = z
  .object({
    title: z.string().trim().min(1, "제목을 입력하세요.").max(60),
    subtitle: z.string().trim().max(120).default(""),
    source: z.enum(["badge", "category", "sale", "best"]),
    sourceValue: z.string().trim().max(60).default(""),
    layout: z.enum(["slider", "grid"]),
    maxItems: z.coerce.number().int().min(1).max(40),
    visible: z.boolean().default(true),
    /** 진열 위 띠 배너 사진 (PC 1920×400 / 모바일 720×280). 관리자 화면에서 올린 파일만 */
    bannerImageUrl: image.default(null),
    bannerMobileImageUrl: image.default(null),
    /** 직접 고른 상품 (순서대로). 비우면 진열 기준으로 자동 채움 */
    productIds: z.array(z.coerce.number().int().positive()).max(MAX_PICKS, `직접 고르는 상품은 ${MAX_PICKS}개까지입니다.`).default([]),
  })
  .refine((s) => s.source !== "badge" || BADGE_ID.test(s.sourceValue), { message: "상품유형을 고르세요.", path: ["sourceValue"] })
  .refine((s) => s.source !== "category" || s.sourceValue.length > 0, { message: "분류를 고르세요.", path: ["sourceValue"] });

export type HomeSectionInput = z.infer<typeof homeSectionInput>;

export async function listAdminHomeSections() {
  const [rows, picks] = await Promise.all([
    db.select().from(homeSections).orderBy(asc(homeSections.sort), asc(homeSections.id)),
    db
      .select({ sectionId: homeSectionProducts.sectionId, id: products.id, name: products.name, price: products.price, status: products.status })
      .from(homeSectionProducts)
      .innerJoin(products, eq(products.id, homeSectionProducts.productId))
      .orderBy(asc(homeSectionProducts.sort)),
  ]);
  return rows.map((r) => ({ ...r, picks: picks.filter((p) => p.sectionId === r.id).map(({ id, name, price, status }) => ({ id, name, price, status })) }));
}

const fields = (input: HomeSectionInput) => {
  const { title, subtitle, source, sourceValue, layout, maxItems, visible, bannerImageUrl, bannerMobileImageUrl } = input;
  return { title, subtitle, source, sourceValue: source === "sale" || source === "best" ? "" : sourceValue, layout, maxItems, visible, bannerImageUrl, bannerMobileImageUrl };
};

async function savePicks(sectionId: number, ids: number[]) {
  const unique = [...new Set(ids)];
  await db.transaction(async (tx) => {
    await tx.delete(homeSectionProducts).where(eq(homeSectionProducts.sectionId, sectionId));
    if (!unique.length) return;
    // 있는 상품만, 고른 순서대로
    const found = new Set((await tx.select({ id: products.id }).from(products).where(inArray(products.id, unique))).map((r) => r.id));
    const rows = unique.filter((id) => found.has(id)).map((productId, sort) => ({ sectionId, productId, sort }));
    if (rows.length) await tx.insert(homeSectionProducts).values(rows);
  });
}

async function assertSource(input: HomeSectionInput) {
  if (input.source !== "category") return;
  const [c] = await db.select({ id: categories.id }).from(categories).where(eq(categories.id, input.sourceValue));
  if (!c) throw badRequest("존재하지 않는 분류입니다.");
}

export async function createHomeSection(input: HomeSectionInput) {
  await assertSource(input);
  const all = await db.select({ sort: homeSections.sort }).from(homeSections);
  const [row] = await db
    .insert(homeSections)
    .values({ ...fields(input), sort: all.length ? Math.max(...all.map((s) => s.sort)) + 1 : 0 })
    .returning();
  await savePicks(row.id, input.productIds);
  invalidateCatalog();
  return row;
}

export async function updateHomeSection(id: number, input: HomeSectionInput) {
  await assertSource(input);
  const updated = await db
    .update(homeSections)
    .set(fields(input))
    .where(eq(homeSections.id, id))
    .returning({ id: homeSections.id });
  if (!updated.length) throw notFound("진열");
  await savePicks(id, input.productIds);
  invalidateCatalog();
}

export async function deleteHomeSection(id: number) {
  const deleted = await db.delete(homeSections).where(eq(homeSections.id, id)).returning({ id: homeSections.id });
  if (!deleted.length) throw notFound("진열");
  invalidateCatalog();
}

export async function moveHomeSection(id: number, direction: "up" | "down") {
  await db.transaction(async (tx) => {
    const rows = await tx.select({ id: homeSections.id }).from(homeSections).orderBy(asc(homeSections.sort), asc(homeSections.id));
    const ids = rows.map((r) => r.id);
    const i = ids.indexOf(id);
    if (i < 0) throw notFound("진열");
    const j = direction === "up" ? i - 1 : i + 1;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    for (const [sort, sid] of ids.entries()) await tx.update(homeSections).set({ sort }).where(eq(homeSections.id, sid));
  });
  invalidateCatalog();
}
