// 상품 문구 목록 (관리자 > 상품 등록·수정의 '상품 문구'에서 골라 쓰는 글).
// 쇼핑몰 설정(jsonb 한 줄)의 productPhrases 칸에 둔다. 상품에는 고른 글이 그대로 복사되어 저장되므로,
// 여기서 지워도 이미 그 글을 쓰는 상품은 바뀌지 않는다.
import { eq, sql } from "drizzle-orm";
import { revalidateTag } from "next/cache";
import { db, schema } from "@/lib/db";
import { normalizePhrase } from "@/lib/product-phrase";
import { AppError } from "./errors";
import { DEFAULT_SETTINGS, PRODUCT_PHRASE_MAX, PRODUCT_PHRASES_MAX, SETTINGS_TAG } from "./settings";

const { shopSettings } = schema;

/** 지금 저장된 목록. 설정 캐시를 거치지 않고 DB 에서 바로 읽는다 (고치기 직전에 쓴다) */
async function readPhrases(): Promise<string[]> {
  const [row] = await db.select({ list: sql<unknown>`${shopSettings.data} -> 'productPhrases'` }).from(shopSettings).where(eq(shopSettings.id, 1));
  return Array.isArray(row?.list) ? row.list.filter((x): x is string => typeof x === "string" && x.trim() !== "") : [];
}

/** 목록 칸만 바꾼다. 설정의 다른 값은 건드리지 않는다 */
async function writePhrases(adminId: number, list: string[]) {
  const json = JSON.stringify(list);
  await db
    .insert(shopSettings)
    .values({ id: 1, data: { ...DEFAULT_SETTINGS, productPhrases: list }, updatedBy: adminId, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: shopSettings.id,
      set: { data: sql`jsonb_set(${shopSettings.data}, '{productPhrases}', ${json}::jsonb, true)`, updatedBy: adminId, updatedAt: new Date() },
    });
  revalidateTag(SETTINGS_TAG, { expire: 0 });
}

export async function addProductPhrase(adminId: number, text: string): Promise<string[]> {
  const phrase = normalizePhrase(text);
  if (!phrase) throw new AppError(400, "EMPTY_PHRASE", "추가할 문구를 입력하세요.");
  if (phrase.length > PRODUCT_PHRASE_MAX) throw new AppError(400, "PHRASE_TOO_LONG", `문구는 ${PRODUCT_PHRASE_MAX}자까지 목록에 넣을 수 있습니다.`);
  const list = await readPhrases();
  if (list.includes(phrase)) throw new AppError(409, "PHRASE_EXISTS", "이미 목록에 있는 문구입니다.");
  if (list.length >= PRODUCT_PHRASES_MAX) throw new AppError(400, "PHRASE_LIMIT", `문구는 ${PRODUCT_PHRASES_MAX}개까지 넣을 수 있습니다. 안 쓰는 문구를 지우고 다시 추가하세요.`);
  const next = [...list, phrase];
  await writePhrases(adminId, next);
  return next;
}

export async function removeProductPhrase(adminId: number, text: string): Promise<string[]> {
  const phrase = normalizePhrase(text);
  const list = await readPhrases();
  const next = list.filter((p) => p !== phrase);
  if (next.length !== list.length) await writePhrases(adminId, next);
  return next;
}
