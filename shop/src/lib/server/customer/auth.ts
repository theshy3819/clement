import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull, lt } from "drizzle-orm";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { db, schema } from "@/lib/db";
import { AppError, conflict } from "../errors";
import { normalizePhone } from "../orders";
import { issueJoinCoupons } from "../coupons";
import { grantSignupBonus } from "../points";
import { adoptCartOnLogin, forgetCartCookie } from "../cart";
import { burnPasswordCheck, hashPassword, verifyPassword } from "../password";
import { limitFailures } from "../rate-limit";
import { pickNickname } from "./nickname";
import { recentlyWithdrawn, rememberWithdrawn } from "./rejoin-guard";
import { COOKIES } from "@/lib/app-keys";
import { marketingColumns, marketingConsent, type MarketingConsent } from "@/lib/marketing-consent";

const { customers, customerSessions } = schema;

export const CUSTOMER_COOKIE = COOKIES.session;
const SESSION_TTL_MS = 30 * 24 * 3600_000; // 30일
const MAX_FAILED = 10;
const LOCK_MS = 15 * 60_000;

export type Customer = {
  id: number;
  /** 이메일이 없는 계정(카카오 가입)이면 "" */
  email: string;
  name: string;
  nickname: string;
  phone: string;
  /** 이메일·문자 중 하나라도 수신에 동의했는지 */
  marketingAgreed: boolean;
  /** 이메일·문자 수신 동의 시각 (동의하지 않았으면 null) */
  marketing: MarketingConsent;
  createdAt: Date;
  /** 카카오로만 가입해 비밀번호가 없는 계정이면 false */
  hasPassword: boolean;
  kakao: boolean;
};

/** 비밀번호가 없는 계정(카카오 가입)의 password_hash 값. 어떤 비밀번호로도 맞지 않는다 */
export const NO_PASSWORD = "!";

const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");

const toCustomer = (c: typeof customers.$inferSelect, marketing: MarketingConsent = marketingConsent(c)): Customer => ({
  id: c.id,
  email: c.email ?? "",
  name: c.name,
  nickname: c.nickname ?? "",
  phone: c.phone,
  marketingAgreed: !!(marketing.email || marketing.sms),
  marketing,
  createdAt: c.createdAt,
  hasPassword: c.passwordHash !== NO_PASSWORD,
  kakao: c.kakaoId != null,
});

export async function startSession(customerId: number) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await db.transaction(async (tx) => {
    await tx
      .delete(customerSessions)
      .where(lt(customerSessions.expiresAt, new Date()));
    await tx
      .insert(customerSessions)
      .values({ tokenHash: sha256(token), customerId, expiresAt });
  });
  (await cookies()).set(CUSTOMER_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    // 카카오톡·인스타 등 외부 링크로 들어와도 로그인이 유지되도록 Lax (변경 요청은 Origin 검사로 막는다)
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
  await adoptCartOnLogin(customerId);
}

export async function signup(input: {
  email: string;
  password: string;
  name: string;
  phone: string;
  nickname: string;
  marketing: { email: boolean; sms: boolean };
}): Promise<Customer> {
  return createCustomer({ ...input, passwordHash: await hashPassword(input.password), kakaoId: null });
}

/** 가입 공통: 이메일·닉네임 중복 확인, 회원 생성, 가입 혜택, 로그인 */
export async function createCustomer(input: {
  /** 카카오 가입은 null 일 수 있다 */
  email: string | null;
  passwordHash: string;
  kakaoId: string | null;
  name: string;
  phone: string;
  /** 비우면 아무 말 + 영문·숫자로 만든다 */
  nickname: string;
  /** 선택 동의: 할인·이벤트 소식을 이메일·문자로 받을지 */
  marketing: { email: boolean; sms: boolean };
}): Promise<Customer> {
  const email = input.email?.trim().toLowerCase() || null;
  if (email) {
    const [exists] = await db
      .select({ id: customers.id })
      .from(customers)
      .where(eq(customers.email, email));
    if (exists)
      throw conflict("EMAIL_TAKEN", "이미 가입된 이메일입니다. 로그인해 주세요.");
  }
  const nickname = await pickNickname(input.nickname);
  // 얼마 전에 탈퇴한 사람이 다시 가입하면 가입 혜택은 또 주지 않는다 (가입은 그대로 된다)
  const rejoined = await recentlyWithdrawn({ email, phone: input.phone, kakaoId: input.kakaoId });

  const now = new Date();
  const row = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(customers)
      .values({
        email,
        passwordHash: input.passwordHash,
        kakaoId: input.kakaoId,
        nickname,
        name: input.name.trim(),
        phone: normalizePhone(input.phone),
        termsAgreedAt: now,
        privacyAgreedAt: now,
        ...marketingColumns(input.marketing, now),
      })
      .onConflictDoNothing({ target: customers.email })
      .returning();
    if (created && !rejoined) {
      // 가입 혜택: 적립금(설정 금액)과 가입 쿠폰
      await grantSignupBonus(tx, created.id);
      await issueJoinCoupons(tx, created.id);
    }
    return created;
  });
  if (!row)
    throw conflict("EMAIL_TAKEN", "이미 가입된 이메일입니다. 로그인해 주세요.");
  await startSession(row.id);
  return toCustomer(row);
}

/** 10회 연속 실패하면 15분 잠긴다. 없는 계정도 같은 시간·같은 메시지로 응답한다. */
export async function login(
  emailRaw: string,
  password: string,
): Promise<Customer> {
  const email = emailRaw.trim().toLowerCase();
  const [user] = await db
    .select()
    .from(customers)
    .where(and(eq(customers.email, email), isNull(customers.withdrawnAt)));
  const invalid = new AppError(
    401,
    "INVALID_CREDENTIALS",
    "이메일 또는 비밀번호가 올바르지 않습니다.",
  );

  if (!user) {
    await burnPasswordCheck(password);
    throw invalid;
  }
  if (user.lockedUntil && user.lockedUntil > new Date()) {
    throw new AppError(
      423,
      "LOCKED",
      "로그인 시도가 너무 많아 잠시 잠겼습니다. 15분 뒤 다시 시도해 주세요.",
    );
  }
  if (!(await verifyPassword(password, user.passwordHash))) {
    const failed = user.failedLogins + 1;
    await db
      .update(customers)
      .set(
        failed >= MAX_FAILED
          ? { failedLogins: 0, lockedUntil: new Date(Date.now() + LOCK_MS) }
          : { failedLogins: failed },
      )
      .where(eq(customers.id, user.id));
    throw invalid;
  }

  await db
    .update(customers)
    .set({ failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() })
    .where(eq(customers.id, user.id));
  await startSession(user.id);
  return toCustomer(user);
}

export async function logout() {
  const jar = await cookies();
  const token = jar.get(CUSTOMER_COOKIE)?.value;
  if (token)
    await db
      .delete(customerSessions)
      .where(eq(customerSessions.tokenHash, sha256(token)));
  jar.delete(CUSTOMER_COOKIE);
  await forgetCartCookie();
}

/** 현재 로그인한 회원. 없으면 null */
export async function getCustomer(): Promise<Customer | null> {
  await connection();
  const token = (await cookies()).get(CUSTOMER_COOKIE)?.value;
  if (!token) return null;
  const [row] = await db
    .select({ c: customers })
    .from(customerSessions)
    .innerJoin(customers, eq(customers.id, customerSessions.customerId))
    .where(
      and(
        eq(customerSessions.tokenHash, sha256(token)),
        gt(customerSessions.expiresAt, new Date()),
        isNull(customers.withdrawnAt),
      ),
    );
  return row ? toCustomer(row.c) : null;
}

export async function requireCustomerApi(): Promise<Customer> {
  const c = await getCustomer();
  if (!c) throw new AppError(401, "UNAUTHORIZED", "로그인이 필요합니다.");
  return c;
}

export async function updateProfile(
  id: number,
  input: { name: string; phone: string; nickname: string; marketing: { email: boolean; sms: boolean } },
) {
  // 비우면 새 닉네임을 만든다
  const nickname = await pickNickname(input.nickname, id);
  const [cur] = await db
    .select({ marketingAgreedAt: customers.marketingAgreedAt, marketingEmailAgreedAt: customers.marketingEmailAgreedAt, marketingSmsAgreedAt: customers.marketingSmsAgreedAt })
    .from(customers)
    .where(eq(customers.id, id));
  await db
    .update(customers)
    .set({
      name: input.name.trim(),
      phone: normalizePhone(input.phone),
      nickname,
      // 이미 동의해 둔 쪽은 처음 동의한 시각을 유지한다
      ...marketingColumns(input.marketing, new Date(), cur),
    })
    .where(eq(customers.id, id));
}

/**
 * 비밀번호가 없는 계정(카카오 가입)은 이미 로그인해 있으므로 확인을 건너뛴다.
 * 로그인된 화면에서 하는 확인이라 로그인 잠금이 걸리지 않으므로 따로 센다: 15분에 5번 틀리면 잠깐 막는다
 * (로그인 쿠키만 훔친 사람이 여기서 비밀번호를 계속 맞혀 보지 못하게).
 */
async function checkPassword(id: number, password: string) {
  await limitFailures(
    `pw-check:customer:${id}`,
    5,
    15 * 60_000,
    "비밀번호를 여러 번 틀렸습니다. 15분 뒤에 다시 시도해 주세요.",
    (e) => e instanceof AppError && e.code === "WRONG_PASSWORD",
    async () => {
      const [row] = await db
        .select({ hash: customers.passwordHash })
        .from(customers)
        .where(eq(customers.id, id));
      if (row?.hash === NO_PASSWORD) return;
      if (!row || !(await verifyPassword(password, row.hash))) {
        throw new AppError(
          400,
          "WRONG_PASSWORD",
          "현재 비밀번호가 올바르지 않습니다.",
        );
      }
    },
  );
}

/** 비밀번호 변경. 다른 기기의 로그인은 모두 끊고 지금 기기는 새 세션으로 유지한다. */
export async function changePassword(
  id: number,
  current: string,
  next: string,
) {
  await checkPassword(id, current);
  await db.transaction(async (tx) => {
    await tx
      .update(customers)
      .set({ passwordHash: await hashPassword(next) })
      .where(eq(customers.id, id));
    await tx
      .delete(customerSessions)
      .where(eq(customerSessions.customerId, id));
  });
  await startSession(id);
}

/**
 * 회원 탈퇴.
 * 전자상거래법상 주문·결제 기록은 5년 보관해야 하므로 주문은 그대로 두고(비회원 주문처럼 남음),
 * 회원 정보(이메일·이름·닉네임·연락처·비밀번호·관리자 메모)는 바로 지운다.
 * 재가입으로 가입 혜택을 되풀이해 받지 못하게 식별값의 해시만 일정 기간 남긴다 (rejoin-guard.ts).
 */
export async function withdraw(id: number, password: string) {
  await checkPassword(id, password);
  await db.transaction(async (tx) => {
    const [me] = await tx
      .select({ email: customers.email, phone: customers.phone, kakaoId: customers.kakaoId })
      .from(customers)
      .where(and(eq(customers.id, id), isNull(customers.withdrawnAt)))
      .for("update");
    if (!me) return;
    await rememberWithdrawn(tx, me);
    await tx
      .update(customers)
      .set({
        email: `withdrawn-${id}-${randomBytes(6).toString("hex")}@invalid`,
        name: "탈퇴회원",
        // 닉네임은 겹칠 수 없는 값이라 지워야 다른 사람이 쓸 수 있다. 메모에는 이전 쇼핑몰 아이디 같은 식별값이 들어 있을 수 있다
        nickname: null,
        adminMemo: "",
        birthday: null,
        phone: "",
        passwordHash: NO_PASSWORD,
        kakaoId: null,
        externalId: null,
        marketingAgreedAt: null,
        marketingEmailAgreedAt: null,
        marketingSmsAgreedAt: null,
        withdrawnAt: new Date(),
      })
      .where(eq(customers.id, id));
    await tx
      .delete(customerSessions)
      .where(eq(customerSessions.customerId, id));
    await tx.delete(schema.passwordResetTokens).where(eq(schema.passwordResetTokens.customerId, id));
    // 배송지 주소록·보관함도 개인 기록이라 같이 지운다 (주문에 적힌 배송지는 주문 기록으로 남는다)
    await tx.delete(schema.customerAddresses).where(eq(schema.customerAddresses.customerId, id));
    await tx.delete(schema.wishlists).where(eq(schema.wishlists.customerId, id));
    await tx.delete(schema.carts).where(eq(schema.carts.customerId, id));
  });
  (await cookies()).delete(CUSTOMER_COOKIE);
  await forgetCartCookie();
}
