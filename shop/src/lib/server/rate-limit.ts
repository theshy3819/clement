// DB 기반 시도 횟수 제한. 서버리스(Vercel)는 인스턴스가 여러 개라 메모리로는 셀 수 없다.
import { and, eq, gt, lt, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { tooMany } from "./errors";

const { rateLimits } = schema;

/** 지금 창(window) 안의 횟수. 창이 지났으면 0 */
export async function peekHits(key: string): Promise<number> {
  const [row] = await db
    .select({ hits: rateLimits.hits })
    .from(rateLimits)
    .where(and(eq(rateLimits.key, key), gt(rateLimits.resetAt, sql`now()`)));
  return row?.hits ?? 0;
}

/** 한 번 센다. 창이 지났으면 1부터 다시. 센 뒤의 횟수를 돌려준다 */
export async function hit(key: string, windowMs: number): Promise<number> {
  const resetAt = new Date(Date.now() + windowMs);
  const [row] = await db
    .insert(rateLimits)
    .values({ key, hits: 1, resetAt })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        hits: sql`case when ${rateLimits.resetAt} <= now() then 1 else ${rateLimits.hits} + 1 end`,
        resetAt: sql`case when ${rateLimits.resetAt} <= now() then excluded.reset_at else ${rateLimits.resetAt} end`,
      },
    })
    .returning({ hits: rateLimits.hits });
  // 가끔 지난 기록을 치운다
  if (Math.random() < 0.02) await db.delete(rateLimits).where(lt(rateLimits.resetAt, sql`now() - interval '1 day'`));
  return row.hits;
}

/** 한 번 세고, 창 안에서 max 번을 넘었으면 429 로 거절한다 */
export async function limit(key: string, max: number, windowMs: number, message: string) {
  if ((await hit(key, windowMs)) > max) throw tooMany(message);
}

/**
 * 실패만 세는 제한 (로그인처럼 성공한 요청은 막지 않아야 할 때).
 * 이미 max 번 실패했으면 429. 아니면 fn 을 실행하고, failed(e) 가 참인 오류로 끝나면 한 번 센다.
 */
export async function limitFailures<T>(key: string, max: number, windowMs: number, message: string, failed: (e: unknown) => boolean, fn: () => Promise<T>): Promise<T> {
  if ((await peekHits(key)) >= max) throw tooMany(message);
  try {
    return await fn();
  } catch (e) {
    if (failed(e)) await hit(key, windowMs);
    throw e;
  }
}

export async function clearHits(key: string) {
  await db.delete(rateLimits).where(eq(rateLimits.key, key));
}

/** 요청한 쪽 IP. Vercel 은 x-forwarded-for 첫 값이 실제 접속 IP */
export function clientIp(headers: Headers): string {
  return headers.get("x-forwarded-for")?.split(",")[0]?.trim() || headers.get("x-real-ip") || "unknown";
}
