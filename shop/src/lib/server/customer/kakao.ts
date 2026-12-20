// 카카오 로그인 (REST API, 인가 코드 방식).
//
// 1. /api/auth/kakao       : state 쿠키를 심고 카카오 동의 화면으로 보낸다.
// 2. /api/auth/kakao/callback : state 를 확인하고 코드로 토큰 → 사용자 정보를 받는다.
//    - 이 카카오 계정으로 가입한 회원이 있으면 로그인.
//    - 카카오가 "인증된" 이메일을 주고 그 이메일의 회원이 있으면 계정을 연결하고 로그인.
//      이때 그 계정의 예전 비밀번호와 다른 기기 로그인은 지운다 (이메일 가입은 메일 주인 확인을 하지 않으므로).
//    - 없으면 social_signups 에 받은 정보를 두고 /join/kakao 에서 약관 동의·이름·연락처·닉네임(선택)을 받아 가입.
//      이름·휴대폰은 카카오 동의항목(이름·카카오계정 전화번호)을 켜 두었으면 미리 채운다. 이메일은 묻지 않는다.
//
// 환경변수
//   KAKAO_REST_API_KEY    카카오 개발자 콘솔 > 앱 키 > REST API 키
//   KAKAO_CLIENT_SECRET   (선택) 보안 > Client Secret 을 켰을 때만
// 카카오 콘솔의 Redirect URI 에 `${SITE_URL}/api/auth/kakao/callback` 을 등록해야 한다.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { and, eq, gt, isNull, lt } from "drizzle-orm";
import { cookies } from "next/headers";
import { db, schema } from "@/lib/db";
import { AppError } from "../errors";
import { siteUrl } from "../mail/send";
import { createCustomer, NO_PASSWORD, startSession, type Customer } from "./auth";
import { COOKIES } from "@/lib/app-keys";

const { customers, customerSessions, passwordResetTokens, socialSignups } = schema;

const STATE_COOKIE = COOKIES.kakaoState;
const SIGNUP_COOKIE = COOKIES.kakaoSignup;
const STATE_TTL_S = 10 * 60;
const SIGNUP_TTL_MS = 30 * 60_000;

const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");
const cookieOpts = (maxAge: number) => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  // 카카오에서 돌아오는 요청(다른 사이트에서 온 최상위 이동)에도 실려야 하므로 lax
  sameSite: "lax" as const,
  path: "/",
  maxAge,
});

export const kakaoEnabled = () => !!process.env.KAKAO_REST_API_KEY?.trim();
const redirectUri = () => `${siteUrl()}/api/auth/kakao/callback`;

/** 돌아갈 주소. 우리 사이트 안의 경로만 */
export const safeNextPath = (v: string | null | undefined, fallback = "/") =>
  v && v.startsWith("/") && !v.startsWith("//") && !v.startsWith("/\\") ? v.slice(0, 300) : fallback;

/** 1단계: 카카오 동의 화면 주소 (state 쿠키를 함께 심는다) */
export async function kakaoAuthorizeUrl(next: string) {
  const key = process.env.KAKAO_REST_API_KEY?.trim();
  if (!key) throw new AppError(503, "KAKAO_DISABLED", "카카오 로그인을 사용할 수 없습니다.");
  const state = randomBytes(24).toString("base64url");
  (await cookies()).set(STATE_COOKIE, `${state}.${Buffer.from(next).toString("base64url")}`, cookieOpts(STATE_TTL_S));
  const q = new URLSearchParams({ client_id: key, redirect_uri: redirectUri(), response_type: "code", state });
  return `https://kauth.kakao.com/oauth/authorize?${q}`;
}

/** state 쿠키를 확인하고 지운다. 맞으면 돌아갈 주소를 준다 */
async function takeState(state: string | null): Promise<string | null> {
  const jar = await cookies();
  const raw = jar.get(STATE_COOKIE)?.value;
  jar.delete(STATE_COOKIE);
  if (!raw || !state) return null;
  const [saved, nextB64 = ""] = raw.split(".");
  const a = Buffer.from(saved ?? ""), b = Buffer.from(state);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return safeNextPath(Buffer.from(nextB64, "base64url").toString());
}

type KakaoProfile = { id: string; email: string; name: string; phone: string };

async function fetchProfile(code: string): Promise<KakaoProfile> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: process.env.KAKAO_REST_API_KEY!.trim(),
    redirect_uri: redirectUri(),
    code,
  });
  const secret = process.env.KAKAO_CLIENT_SECRET?.trim();
  if (secret) body.set("client_secret", secret);
  const tokenRes = await fetch("https://kauth.kakao.com/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded;charset=utf-8" },
    body,
    signal: AbortSignal.timeout(10_000),
  });
  const token = (await tokenRes.json().catch(() => ({}))) as { access_token?: string; error_code?: string; error_description?: string };
  if (!tokenRes.ok || !token.access_token) {
    console.error(`[kakao] token ${tokenRes.status}: ${token.error_code ?? ""} ${token.error_description ?? ""}`);
    throw new AppError(502, "KAKAO_TOKEN", "카카오 로그인에 실패했습니다.");
  }
  const meRes = await fetch("https://kapi.kakao.com/v2/user/me", {
    headers: { Authorization: `Bearer ${token.access_token}` },
    signal: AbortSignal.timeout(10_000),
  });
  type Me = {
    id?: number;
    kakao_account?: {
      email?: string;
      is_email_valid?: boolean;
      is_email_verified?: boolean;
      name?: string;
      phone_number?: string;
      profile?: { nickname?: string };
    };
  };
  const me = (await meRes.json().catch(() => ({}))) as Me;
  if (!meRes.ok || !me.id) {
    console.error(`[kakao] user/me ${meRes.status}`);
    throw new AppError(502, "KAKAO_PROFILE", "카카오 로그인에 실패했습니다.");
  }
  const a = me.kakao_account ?? {};
  // 인증된 이메일만 쓴다 (계정 연결의 근거가 되므로)
  const email = a.email && a.is_email_valid !== false && a.is_email_verified ? a.email.trim().toLowerCase() : "";
  // "+82 10-1234-5678" → "01012345678"
  const digits = (a.phone_number ?? "").replace(/\D/g, "");
  const phone = digits.startsWith("82") ? `0${digits.slice(2)}` : digits;
  return {
    id: String(me.id),
    email: email.length <= 100 ? email : "",
    // 실명은 카카오 동의항목 "이름"을 받을 때만 온다. 프로필 닉네임은 실명이 아니므로 쓰지 않는다
    name: (a.name ?? "").trim().slice(0, 30),
    phone: /^01\d{8,9}$/.test(phone) ? phone : "",
  };
}

export type KakaoResult = { kind: "login"; next: string } | { kind: "signup" } | { kind: "error"; reason: "state" | "failed" };

/** 2단계: 카카오에서 돌아왔을 때 */
export async function handleKakaoCallback(params: URLSearchParams): Promise<KakaoResult> {
  const next = await takeState(params.get("state"));
  if (!next) return { kind: "error", reason: "state" };
  const code = params.get("code");
  if (!code) return { kind: "error", reason: "failed" }; // 사용자가 동의 화면에서 취소

  let p: KakaoProfile;
  try {
    p = await fetchProfile(code);
  } catch {
    return { kind: "error", reason: "failed" };
  }

  // 이 카카오 계정으로 가입한 회원
  const [linked] = await db
    .select({ id: customers.id })
    .from(customers)
    .where(and(eq(customers.kakaoId, p.id), isNull(customers.withdrawnAt)));
  if (linked) {
    await loggedIn(linked.id);
    return { kind: "login", next };
  }

  // 카카오가 인증한 이메일과 같은 이메일로 가입한 회원 → 연결
  if (p.email) {
    const email = p.email;
    // 이메일 가입은 그 메일 주소의 주인인지 확인하지 않는다. 남이 이 이메일로 먼저 가입해 둔 계정일 수 있으므로,
    // 연결하는 순간 예전 비밀번호·로그인·재설정 링크를 모두 없앤다 (그대로 두면 먼저 가입한 사람이 계속 들어올 수 있다).
    // 비밀번호가 필요하면 마이페이지에서 새로 정하거나 비밀번호 찾기를 쓰면 된다.
    const byEmail = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(customers)
        .set({ kakaoId: p.id, passwordHash: NO_PASSWORD, failedLogins: 0, lockedUntil: null })
        .where(and(eq(customers.email, email), isNull(customers.kakaoId), isNull(customers.withdrawnAt)))
        .returning({ id: customers.id });
      if (!row) return null;
      await tx.delete(customerSessions).where(eq(customerSessions.customerId, row.id));
      await tx.delete(passwordResetTokens).where(eq(passwordResetTokens.customerId, row.id));
      return row;
    });
    if (byEmail) {
      await loggedIn(byEmail.id);
      return { kind: "login", next };
    }
  }

  // 새 회원: 가입 마무리 화면으로
  const token = randomBytes(32).toString("base64url");
  await db.transaction(async (tx) => {
    await tx.delete(socialSignups).where(lt(socialSignups.expiresAt, new Date()));
    await tx.insert(socialSignups).values({
      tokenHash: sha256(token),
      provider: "kakao",
      providerId: p.id,
      email: p.email,
      name: p.name,
      phone: p.phone,
      next,
      expiresAt: new Date(Date.now() + SIGNUP_TTL_MS),
    });
  });
  (await cookies()).set(SIGNUP_COOKIE, token, cookieOpts(SIGNUP_TTL_MS / 1000));
  return { kind: "signup" };
}

async function loggedIn(id: number) {
  await db.update(customers).set({ lastLoginAt: new Date(), failedLogins: 0, lockedUntil: null }).where(eq(customers.id, id));
  await startSession(id);
}

async function pendingRow() {
  const token = (await cookies()).get(SIGNUP_COOKIE)?.value;
  if (!token) return null;
  const [row] = await db
    .select()
    .from(socialSignups)
    .where(and(eq(socialSignups.tokenHash, sha256(token)), gt(socialSignups.expiresAt, new Date())));
  return row ?? null;
}

/** 가입 마무리 화면에 미리 채울 값. 없거나 시간이 지났으면 null */
export async function pendingKakaoSignup() {
  const row = await pendingRow();
  return row ? { name: row.name, phone: row.phone } : null;
}

/** 3단계: 약관 동의·이름·연락처(·닉네임)를 받아 가입하고 로그인 */
export async function completeKakaoSignup(input: {
  name: string;
  phone: string;
  nickname: string;
  marketing: { email: boolean; sms: boolean };
}): Promise<{ customer: Customer; next: string }> {
  const row = await pendingRow();
  if (!row)
    throw new AppError(410, "KAKAO_SIGNUP_EXPIRED", "가입 시간이 지났습니다. 카카오 로그인을 다시 해 주세요.");
  const [taken] = await db.select({ id: customers.id }).from(customers).where(eq(customers.kakaoId, row.providerId));
  if (taken) throw new AppError(409, "KAKAO_TAKEN", "이미 가입된 카카오 계정입니다. 카카오로 로그인해 주세요.");
  // 카카오가 인증된 이메일을 줬고 아직 아무도 쓰지 않으면 저장한다 (주문 안내 메일용). 아니면 이메일 없이 가입
  let email: string | null = row.email || null;
  if (email) {
    const [used] = await db.select({ id: customers.id }).from(customers).where(eq(customers.email, email));
    if (used) email = null;
  }
  const customer = await createCustomer({ ...input, email, passwordHash: NO_PASSWORD, kakaoId: row.providerId });
  await db.delete(socialSignups).where(eq(socialSignups.tokenHash, row.tokenHash));
  (await cookies()).delete(SIGNUP_COOKIE);
  return { customer, next: row.next };
}
