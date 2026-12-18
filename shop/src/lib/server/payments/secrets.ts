// 결제 비밀 키 보관 (shop_secrets)
//
// - 값은 환경변수 APP_SECRET 에서 만든 키로 AES-256-GCM 암호화해 넣는다. 원문은 DB 에 남지 않는다.
// - 화면에는 '설정됨' 여부와 끝 4글자만 보여 준다. 저장된 값을 다시 내려보내지 않는다.
// - 관리자 화면에 넣은 값이 먼저고, 없으면 환경변수 값을 쓴다 (서버 한 대에 상점 하나만 올리는 설치용).
// - APP_SECRET 을 바꾸면 저장된 값은 풀리지 않는다. 그때는 '다시 넣어야 함'으로 표시된다.
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { AppError } from "../errors";

const { shopSecrets } = schema;

/** 보관하는 비밀 값과, 비었을 때 대신 읽는 환경변수 */
export const SECRET_ENV = {
  "pay.toss.secretKey": "TOSS_SECRET_KEY",
  "pay.toss.webhookSecret": "TOSS_WEBHOOK_SECRET",
} as const;
export type SecretKey = keyof typeof SECRET_ENV;
export const SECRET_KEYS = Object.keys(SECRET_ENV) as SecretKey[];

const VERSION = "v1";

function cipherKey(appSecret: string) {
  return Buffer.from(hkdfSync("sha256", Buffer.from(appSecret, "utf8"), Buffer.alloc(0), "shop-secrets-v1", 32));
}

const b64 = (b: Buffer) => b.toString("base64url");

/** 암호화한 문자열: v1.<iv>.<tag>.<암호문> */
export function encryptSecret(plain: string, appSecret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", cipherKey(appSecret), iv);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [VERSION, b64(iv), b64(cipher.getAuthTag()), b64(body)].join(".");
}

/** 풀지 못하면 null (APP_SECRET 이 바뀌었거나 값이 손상됨) */
export function decryptSecret(stored: string, appSecret: string): string | null {
  const [version, iv, tag, body] = stored.split(".");
  if (version !== VERSION || !iv || !tag || body === undefined) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", cipherKey(appSecret), Buffer.from(iv, "base64url"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

const appSecret = () => {
  const v = process.env.APP_SECRET?.trim() ?? "";
  return v.length >= 32 ? v : null;
};

/** 비밀 값을 저장할 수 있는 서버인지 (APP_SECRET 이 있는지) */
export const canStoreSecrets = () => appSecret() !== null;

const envValue = (key: SecretKey) => process.env[SECRET_ENV[key]]?.trim() || null;

/** 비밀 값 원문. 서버 안에서만 쓴다 (응답·로그에 넣지 않는다) */
export async function getSecret(key: SecretKey): Promise<string | null> {
  const [row] = await db.select({ value: shopSecrets.value }).from(shopSecrets).where(eq(shopSecrets.key, key));
  if (row) {
    const secret = appSecret();
    const plain = secret ? decryptSecret(row.value, secret) : null;
    if (plain) return plain;
  }
  return envValue(key);
}

export type SecretStatus = {
  key: SecretKey;
  /** saved 관리자 화면에서 저장 · env 환경변수 · broken 저장돼 있지만 풀 수 없음(다시 넣어야 함) · none 없음 */
  source: "saved" | "env" | "broken" | "none";
  /** 끝 4글자 (어느 키인지 알아보는 용도) */
  tail: string;
  updatedAt: string | null;
};

const tailOf = (v: string) => (v.length >= 12 ? v.slice(-4) : "");

/** 화면용 상태 (원문은 내려보내지 않는다) */
export async function secretStatuses(): Promise<SecretStatus[]> {
  const rows = await db.select().from(shopSecrets);
  const secret = appSecret();
  return SECRET_KEYS.map((key) => {
    const row = rows.find((r) => r.key === key);
    const plain = row && secret ? decryptSecret(row.value, secret) : null;
    if (plain) return { key, source: "saved", tail: tailOf(plain), updatedAt: row!.updatedAt.toISOString() };
    const env = envValue(key);
    if (env) return { key, source: "env", tail: tailOf(env), updatedAt: null };
    return { key, source: row ? "broken" : "none", tail: "", updatedAt: row ? row.updatedAt.toISOString() : null };
  });
}

/** 저장 (빈 값이면 지운다) */
export async function setSecret(key: SecretKey, value: string, adminId: number | null) {
  const plain = value.trim();
  if (!plain) {
    await db.delete(shopSecrets).where(eq(shopSecrets.key, key));
    return;
  }
  const secret = appSecret();
  if (!secret) {
    throw new AppError(409, "APP_SECRET_MISSING", "서버에 APP_SECRET 이 설정되지 않아 비밀 키를 저장할 수 없습니다. 서버 환경변수에 32자 이상의 APP_SECRET 을 넣은 뒤 다시 시도해 주세요.");
  }
  const stored = encryptSecret(plain, secret);
  await db
    .insert(shopSecrets)
    .values({ key, value: stored, updatedBy: adminId })
    .onConflictDoUpdate({ target: shopSecrets.key, set: { value: stored, updatedBy: adminId, updatedAt: new Date() } });
}
