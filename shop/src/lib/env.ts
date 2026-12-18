// 서버 환경변수 검증 (zod). 오타·형식 오류를 요청 처리 중의 503 이 아니라 시작·점검 때 알 수 있게 한다.
// 서버 전용: 클라이언트 번들에서 가져오지 않는다 (공개 값은 NEXT_PUBLIC_* 로 직접 읽는다).
// checkEnv() 결과는 관리자 홈의 '오픈 전 점검'에 보인다 (lib/server/admin/launch-check.ts).
import { z } from "zod";

/** 빈 문자열은 없는 값으로 본다 (.env 에 `KEY=` 만 적어 둔 경우) */
const opt = <T extends z.ZodType>(inner: T) => z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), inner.optional());
const str = (max = 2000) => z.string().trim().max(max);
const httpsUrl = z.url().regex(/^https?:\/\//, "http(s):// 로 시작하는 주소여야 합니다.");

export const envSchema = z.object({
  NODE_ENV: opt(z.enum(["development", "production", "test"])),

  // ---- 핵심
  /** 비우면 내장 PGlite */
  DATABASE_URL: opt(str().regex(/^postgres(ql)?:\/\//, "postgres:// 로 시작하는 주소여야 합니다.")),
  DATABASE_SSL_CA: opt(str(20_000)),
  DB_POOL_MAX: opt(z.coerce.number().int().min(1).max(200)),
  PGLITE_DIR: opt(str(500)),
  /** 메일 링크·소셜 로그인 콜백·검색 노출 주소의 기준 */
  SITE_URL: opt(httpsUrl),
  /** 자동 처리(/api/cron/*) 인증 값 */
  CRON_SECRET: opt(str(200).min(16, "16자 이상이어야 합니다.")),
  /** shop_secrets 암호화 키 */
  APP_SECRET: opt(str(200).min(32, "32자 이상이어야 합니다.")),
  /** 관리자 0명일 때 여는 설치 화면 보호 값 */
  SETUP_TOKEN: opt(str(200).min(16, "16자 이상이어야 합니다.")),
  COOKIE_PREFIX: opt(str(20).regex(/^[A-Za-z0-9_-]+$/, "영문·숫자·_·- 만 쓸 수 있습니다.")),
  NEXT_PUBLIC_STORAGE_PREFIX: opt(str(20).regex(/^[A-Za-z0-9_-]+$/, "영문·숫자·_·- 만 쓸 수 있습니다.")),
  COMMERCE_PROVIDER: opt(z.enum(["db", "mock"])),
  /** 브라우저 테스트 전용: 1 이면 가입 이메일 도메인의 DNS 확인을 건너뛴다 (customer/join-guard.ts). 운영에서는 넣지 않는다 */
  E2E_SKIP_MAIL_DNS: opt(z.enum(["0", "1"])),

  // ---- 결제 (키는 관리자 > 외부 서비스 연결에 넣는 것이 먼저다. 여기 값은 그 칸이 비었을 때만 쓴다)
  TOSS_CLIENT_KEY: opt(str(200).regex(/^[A-Za-z0-9_-]+$/, "영문·숫자·_·- 만 들어갑니다.")),
  TOSS_SECRET_KEY: opt(str(200)),
  /** 웹훅 서명을 확인하는 보안 키 */
  TOSS_WEBHOOK_SECRET: opt(str(500)),
  /** 선택 결제 어댑터(lib/server/payments/paygate.ts). 1 일 때만 켜진다 */
  PAYGATE_ENABLED: opt(z.enum(["0", "1"])),
  CARD_GATE_BASE: opt(httpsUrl),
  CARD_KSNET_USER_ID: opt(str(100)),
  CARD_MANUAL_USER_ID: opt(str(100)),
  CARD_MANUAL_PREFIX: opt(str(40)),

  // ---- 이미지 저장소
  SUPABASE_URL: opt(httpsUrl),
  SUPABASE_SERVICE_ROLE_KEY: opt(str()),
  STORAGE_BUCKET: opt(str(100)),
  UPLOAD_DIR: opt(str(500)),

  // ---- 메일
  RESEND_API_KEY: opt(str()),
  MAIL_FROM: opt(str(200)),
  MAIL_DEV_DIR: opt(str(500)),

  // ---- 로그인
  KAKAO_REST_API_KEY: opt(str(200)),
  KAKAO_CLIENT_SECRET: opt(str(200)),

  // ---- 광고 (픽셀 ID 는 관리자 > 외부 서비스 연결에 넣는 것이 먼저다. 여기 값은 그 칸이 비었을 때만 쓴다. 전환 API 토큰은 비밀값이라 환경변수에만 둔다)
  NEXT_PUBLIC_META_PIXEL_ID: opt(str(30).regex(/^\d+$/, "숫자만 넣습니다.")),
  META_CAPI_TOKEN: opt(str()),
  META_CAPI_TEST_EVENT_CODE: opt(str(40)),

  // ---- 관리자 계정 만들기 (scripts/create-admin.ts)
  ADMIN_EMAIL: opt(z.email()),
  ADMIN_PASSWORD: opt(str(200).min(10, "10자 이상이어야 합니다.")),
  ADMIN_NAME: opt(str(60)),
  ADMIN_ROLE: opt(z.enum(["owner", "staff"])),
});

export type Env = z.infer<typeof envSchema>;
export type EnvIssue = { key: string; message: string; level: "error" | "warn" };

/** 형식이 틀린 값과, 함께 있어야 하는 값이 빠진 경우를 모은다. 던지지 않는다 */
export function checkEnv(source: Record<string, string | undefined> = process.env): EnvIssue[] {
  const issues: EnvIssue[] = [];
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    for (const i of parsed.error.issues) issues.push({ key: i.path.join("."), message: i.message, level: "error" });
  }
  const has = (k: keyof Env) => !!source[k]?.trim();
  const prod = source.NODE_ENV === "production";
  if (has("SUPABASE_URL") !== has("SUPABASE_SERVICE_ROLE_KEY")) {
    issues.push({ key: "SUPABASE_URL", message: "SUPABASE_URL 과 SUPABASE_SERVICE_ROLE_KEY 는 둘 다 넣어야 저장소를 씁니다.", level: "error" });
  }
  if (has("META_CAPI_TOKEN") && !has("NEXT_PUBLIC_META_PIXEL_ID")) {
    issues.push({ key: "META_CAPI_TOKEN", message: "전환 API 는 픽셀 ID 도 있어야 동작합니다. 관리자 > 외부 서비스 연결에 픽셀 ID 를 넣었다면 이 안내는 넘어가도 됩니다.", level: "warn" });
  }
  if (has("RESEND_API_KEY") && !has("MAIL_FROM")) issues.push({ key: "MAIL_FROM", message: "메일을 보내려면 보내는 주소(MAIL_FROM)가 필요합니다.", level: "warn" });
  if (has("TOSS_SECRET_KEY") !== has("TOSS_CLIENT_KEY")) {
    issues.push({ key: "TOSS_SECRET_KEY", message: "토스페이먼츠 키를 환경변수로 넣을 때는 TOSS_CLIENT_KEY 와 TOSS_SECRET_KEY 를 둘 다 넣습니다.", level: "warn" });
  }
  if (source.PAYGATE_ENABLED === "1" && !has("CARD_GATE_BASE")) {
    issues.push({ key: "PAYGATE_ENABLED", message: "선택 결제 어댑터를 켜려면 CARD_GATE_BASE 와 가맹점 아이디가 필요합니다.", level: "error" });
  }
  if (prod) {
    if (!has("DATABASE_URL")) issues.push({ key: "DATABASE_URL", message: "운영에서는 Postgres 주소가 필요합니다 (PGlite 는 개발용).", level: "error" });
    if (!has("SITE_URL")) issues.push({ key: "SITE_URL", message: "비어 있으면 메일 링크·소셜 로그인 주소가 어긋납니다.", level: "warn" });
    if (!has("CRON_SECRET")) issues.push({ key: "CRON_SECRET", message: "비어 있으면 자동 취소·자동 배송완료가 돌지 않습니다.", level: "warn" });
  }
  return issues;
}

let cached: Env | null = null;

/** 검증한 환경변수. 형식이 틀린 값이 있으면 어떤 값인지 적어 던진다 */
export function getEnv(): Env {
  if (cached) return cached;
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`환경변수를 확인하세요.\n${lines}`);
  }
  cached = parsed.data;
  return cached;
}
