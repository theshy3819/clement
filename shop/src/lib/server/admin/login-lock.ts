// 관리자 로그인 잠금. 계정이 있든 없든 같은 키·같은 횟수로 세어, 잠금 응답으로 관리자 이메일이 맞는지 알아낼 수 없게 한다.
// - 같은 이메일 + 같은 IP: 15분 안에 5번 틀리면 그 IP 에서만 15분 잠긴다 (남이 일부러 틀려도 대표의 다른 기기는 막히지 않는다)
// - 같은 이메일, 여러 IP 합계: 15분 안에 30번 틀리면 그 이메일 전체가 잠긴다 (IP 를 바꿔 가며 대입하는 것을 막는다)
import { createHash } from "node:crypto";
import { like, or, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { hit, peekHits } from "../rate-limit";

const { rateLimits } = schema;

export const LOGIN_MAX_FAILS = 5;
export const LOGIN_MAX_FAILS_ALL = 30;
export const LOGIN_LOCK_MS = 15 * 60_000;

const emailHash = (email: string) => createHash("sha256").update(email.trim().toLowerCase()).digest("hex");

export type LoginLockKeys = { ip: string; all: string };

/** 이메일은 해시로만 키에 넣는다 (기록 표에 이메일이 남지 않게). IP 는 길이를 자른다 */
export function loginLockKeys(email: string, ip: string): LoginLockKeys {
  const h = emailHash(email);
  return { ip: `admin-login:${h}:${ip.slice(0, 60)}`, all: `admin-login:all:${h}` };
}

/** 지금 횟수로 잠겼는지 */
export const isLoginLocked = (ipHits: number, allHits: number) => ipHits >= LOGIN_MAX_FAILS || allHits >= LOGIN_MAX_FAILS_ALL;

export async function loginLocked(keys: LoginLockKeys) {
  const [ipHits, allHits] = await Promise.all([peekHits(keys.ip), peekHits(keys.all)]);
  return isLoginLocked(ipHits, allHits);
}

/** 실패 한 번을 센다. 이 실패로 이메일 전체가 잠겼으면 allLocked */
export async function recordLoginFailure(keys: LoginLockKeys) {
  const [, allHits] = await Promise.all([hit(keys.ip, LOGIN_LOCK_MS), hit(keys.all, LOGIN_LOCK_MS)]);
  return { allLocked: allHits >= LOGIN_MAX_FAILS_ALL };
}

/** 이 이메일의 잠금을 모두 푼다 (로그인 성공, 비밀번호 재설정, 대표가 직원 잠금을 풀 때) */
export async function clearLoginLocks(email: string) {
  const h = emailHash(email);
  await db.delete(rateLimits).where(or(eq(rateLimits.key, `admin-login:all:${h}`), like(rateLimits.key, `admin-login:${h}:%`)));
}
