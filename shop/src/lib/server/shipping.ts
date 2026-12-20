import { and, asc, eq, gte, lte } from "drizzle-orm";
import { db, schema, type Tx } from "@/lib/db";
import { notFound } from "./errors";

const { shippingZones } = schema;

/** 받는 곳 우편번호의 도서산간 추가배송비. 여러 구간에 걸리면 가장 비싼 금액 */
export async function remoteFeeFor(zipcode: string, tx: Tx | typeof db = db): Promise<{ name: string; fee: number } | null> {
  if (!/^\d{5}$/.test(zipcode)) return null;
  const rows = await tx
    .select({ name: shippingZones.name, fee: shippingZones.fee })
    .from(shippingZones)
    .where(and(lte(shippingZones.zipFrom, zipcode), gte(shippingZones.zipTo, zipcode)));
  return rows.sort((a, b) => b.fee - a.fee)[0] ?? null;
}

export const listShippingZones = () => db.select().from(shippingZones).orderBy(asc(shippingZones.zipFrom));

export async function createShippingZone(input: { name: string; zipFrom: string; zipTo: string; fee: number }) {
  const [row] = await db.insert(shippingZones).values(input).returning();
  return row;
}

export async function deleteShippingZone(id: number) {
  const deleted = await db.delete(shippingZones).where(eq(shippingZones.id, id)).returning({ id: shippingZones.id });
  if (!deleted.length) throw notFound("배송비 구간");
}
