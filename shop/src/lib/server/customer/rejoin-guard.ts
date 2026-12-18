// 탈퇴 뒤 재가입으로 가입 혜택(가입 적립금·가입 쿠폰)을 되풀이해 받는 것을 막는다.
// 탈퇴할 때 이메일·휴대폰·소셜 계정 번호의 해시만 일정 기간 남겨 두고(원문은 지운다), 그 기간 안에 같은 값으로 다시 가입하면 가입 혜택을 주지 않는다.
// 가입 자체는 막지 않는다. 보관 기간이 지나면 기록은 저절로 지워진다 (rate_limits 표의 만료 정리).
// 개인정보처리방침에 '부정 이용 방지를 위한 탈퇴 회원 식별값(해시) 보관'과 기간을 적어야 한다.
import { createHash } from "node:crypto";
import { and, gt, inArray, sql } from "drizzle-orm";
import { db, schema, type Tx } from "@/lib/db";

const { rateLimits } = schema;

/** 탈퇴 뒤 이 날수 동안은 재가입해도 가입 혜택을 주지 않는다 */
export const REJOIN_BENEFIT_HOLD_DAYS = 90;

type Identity = { email?: string | null; phone?: string | null; kakaoId?: string | null };

const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");

/** 식별값마다 키 하나. 값이 없는 항목은 뺀다 */
export function rejoinKeys(id: Identity): string[] {
  const email = id.email?.trim().toLowerCase();
  const phone = id.phone?.replace(/\D/g, "");
  const kakao = id.kakaoId?.trim();
  return [
    // 탈퇴 처리된 계정의 자리표시 주소(@invalid)는 식별값이 아니다
    email && !email.endsWith("@invalid") ? `rejoin:${sha256(`email:${email}`)}` : null,
    phone && phone.length >= 9 ? `rejoin:${sha256(`phone:${phone}`)}` : null,
    kakao ? `rejoin:${sha256(`kakao:${kakao}`)}` : null,
  ].filter((k): k is string => !!k);
}

/** 탈퇴하는 회원의 식별값 해시를 남긴다 (탈퇴 트랜잭션 안에서) */
export async function rememberWithdrawn(tx: Tx, id: Identity, now = new Date()) {
  const keys = rejoinKeys(id);
  if (!keys.length) return;
  const resetAt = new Date(now.getTime() + REJOIN_BENEFIT_HOLD_DAYS * 86_400_000);
  await tx
    .insert(rateLimits)
    .values(keys.map((key) => ({ key, hits: 1, resetAt })))
    .onConflictDoUpdate({ target: rateLimits.key, set: { hits: 1, resetAt } });
}

/** 보관 기간 안에 탈퇴한 적이 있는 식별값인지 */
export async function recentlyWithdrawn(id: Identity): Promise<boolean> {
  const keys = rejoinKeys(id);
  if (!keys.length) return false;
  const [row] = await db
    .select({ key: rateLimits.key })
    .from(rateLimits)
    .where(and(inArray(rateLimits.key, keys), gt(rateLimits.resetAt, sql`now()`)))
    .limit(1);
  return !!row;
}
