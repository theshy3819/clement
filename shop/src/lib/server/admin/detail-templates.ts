// 상세페이지 빌더 템플릿 (관리자가 저장한 것). 기본 템플릿은 lib/detail-templates.ts 에 있다.
import { desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { DETAIL_MAX_BLOCKS, visibleBlocks, type DetailBlock } from "@/lib/detail-layout";
import { AppError, notFound } from "../errors";
import { detailBlock } from "./validation";

const { detailTemplates } = schema;

/** 저장할 수 있는 템플릿 수 */
export const DETAIL_TEMPLATES_MAX = 100;

export const detailTemplateInput = z.object({
  name: z.string().trim().min(1, "템플릿 이름을 입력하세요.").max(40, "템플릿 이름은 40자까지 쓸 수 있습니다."),
  blocks: z
    .array(detailBlock)
    .max(DETAIL_MAX_BLOCKS, `상세페이지 블록은 ${DETAIL_MAX_BLOCKS}개까지 넣을 수 있습니다.`)
    .transform(visibleBlocks)
    .refine((b) => b.length > 0, "비어 있는 상세는 템플릿으로 저장할 수 없습니다."),
});

export type SavedDetailTemplate = { id: number; name: string; blocks: DetailBlock[]; createdAt: string };

const toRow = (r: typeof detailTemplates.$inferSelect): SavedDetailTemplate => ({ id: r.id, name: r.name, blocks: r.blocks, createdAt: r.createdAt.toISOString() });

/** 최근에 저장한 것부터 */
export async function listDetailTemplates(): Promise<SavedDetailTemplate[]> {
  const rows = await db.select().from(detailTemplates).orderBy(desc(detailTemplates.createdAt), desc(detailTemplates.id));
  return rows.map(toRow);
}

export async function createDetailTemplate(adminId: number, input: { name: string; blocks: DetailBlock[] }): Promise<SavedDetailTemplate> {
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(detailTemplates);
  if (n >= DETAIL_TEMPLATES_MAX) throw new AppError(400, "TEMPLATE_LIMIT", `템플릿은 ${DETAIL_TEMPLATES_MAX}개까지 저장할 수 있습니다. 안 쓰는 템플릿을 지우고 다시 저장하세요.`);
  const [row] = await db.insert(detailTemplates).values({ name: input.name, blocks: input.blocks, createdBy: adminId }).returning();
  return toRow(row);
}

export async function deleteDetailTemplate(id: number): Promise<{ name: string }> {
  const [row] = await db.delete(detailTemplates).where(eq(detailTemplates.id, id)).returning({ name: detailTemplates.name });
  if (!row) throw notFound("템플릿");
  return row;
}
