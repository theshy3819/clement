// 상세페이지 빌더 워터마크 스티커 (관리자가 올린 PNG). 기본 스티커는 lib/client/watermark.ts 에 있다.
import { desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { AppError, notFound } from "../errors";
import { isUploadedImageUrl } from "../uploads";

const { detailStickers } = schema;

/** 저장할 수 있는 스티커 수 */
export const DETAIL_STICKERS_MAX = 60;

export const detailStickerInput = z.object({
  name: z.string().trim().min(1, "스티커 이름을 입력하세요.").max(40, "스티커 이름은 40자까지 쓸 수 있습니다."),
  // 우리 저장소에 올린 사진만 (워터마크를 합성할 때 브라우저가 읽을 수 있어야 한다)
  src: z.string().trim().max(500).refine(isUploadedImageUrl, "스티커 사진을 먼저 올려 주세요."),
});

export type SavedDetailSticker = { id: number; name: string; src: string; createdAt: string };

const toRow = (r: typeof detailStickers.$inferSelect): SavedDetailSticker => ({ id: r.id, name: r.name, src: r.src, createdAt: r.createdAt.toISOString() });

/** 최근에 올린 것부터 */
export async function listDetailStickers(): Promise<SavedDetailSticker[]> {
  const rows = await db.select().from(detailStickers).orderBy(desc(detailStickers.createdAt), desc(detailStickers.id));
  return rows.map(toRow);
}

export async function createDetailSticker(adminId: number, input: { name: string; src: string }): Promise<SavedDetailSticker> {
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(detailStickers);
  if (n >= DETAIL_STICKERS_MAX) throw new AppError(400, "STICKER_LIMIT", `스티커는 ${DETAIL_STICKERS_MAX}개까지 저장할 수 있습니다. 안 쓰는 스티커를 지우고 다시 올리세요.`);
  const [row] = await db.insert(detailStickers).values({ name: input.name, src: input.src, createdBy: adminId }).returning();
  return toRow(row);
}

export async function deleteDetailSticker(id: number): Promise<{ name: string }> {
  const [row] = await db.delete(detailStickers).where(eq(detailStickers.id, id)).returning({ name: detailStickers.name });
  if (!row) throw notFound("스티커");
  return row;
}
