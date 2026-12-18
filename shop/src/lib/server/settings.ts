// 쇼핑몰 설정 (관리자 > 쇼핑몰 설정). DB 에 한 줄(jsonb)로 두고, 없거나 일부만 있으면 기본값으로 채운다.
// 구역(최상위 키)마다 따로 검사한다: 한 구역이 스키마에 맞지 않아도 그 구역만 기본값으로 돌아가고 나머지는 저장된 값을 쓴다.
import { eq } from "drizzle-orm";
import { cacheLife, cacheTag, revalidateTag } from "next/cache";
import { z } from "zod";
import { BADGE_ID, BADGE_TEXT_MAX, BADGES_MAX, badgeListOf, defaultBadges } from "@/lib/badges";
import { SIZE_GUIDE_IDS } from "@/lib/detail-templates";
import { NOTICE_TEMPLATE_IDS } from "@/lib/product-notice";
import { currentTx, db, schema, type Db, type Tx } from "@/lib/db";
import { DEFAULT_THEME, normalizeHex, THEME_FONTS, THEME_PRESETS, THEME_RADII } from "@/lib/theme";
import { AppError } from "./errors";

const { shopSettings } = schema;
export const SETTINGS_TAG = "settings";

const won = (max: number) => z.coerce.number().int().min(0).max(max);
const text = (max: number) => z.string().trim().max(max);
/** #rrggbb 색. "#fff" 는 "#ffffff" 로 늘린다 */
const hex = z
  .string()
  .transform((v) => normalizeHex(v) ?? v)
  .pipe(z.string().regex(/^#[0-9a-f]{6}$/, "색은 #000000 형식(# 뒤에 0~9·a~f 6자리)으로 입력하세요."));
/** 올린 이미지 주소 또는 https 주소. 비우면 안 씀 */
const assetUrl = z
  .string()
  .trim()
  .max(500)
  .refine((v) => v === "" || /^\/[\w./-]+$/.test(v) || /^https:\/\/[^\s"'<>]+$/.test(v), "이미지 주소가 올바르지 않습니다.");
const httpsOrEmpty = (label: string) =>
  z.union([z.literal(""), z.url(`${label} 주소는 https:// 로 시작하는 주소로 입력하세요.`).regex(/^https:\/\//, "https:// 로 시작하는 주소로 입력하세요.").max(200)]);

/** 상품 문구 목록: 개수와 하나의 글자 수 한도 */
export const PRODUCT_PHRASES_MAX = 50;
export const PRODUCT_PHRASE_MAX = 500;

/** 흐르는 띠 문구: 개수와 하나의 글자 수 한도 */
export const MARQUEE_MAX = 12;
export const MARQUEE_ITEM_MAX = 40;

/** 상품 상세 구매 안내: 줄 수와 글자 수 한도 */
export const TRUST_POINTS_MAX = 4;
export const TRUST_POINT_TITLE_MAX = 40;
export const TRUST_POINT_DESC_MAX = 80;

export const GUEST_ORDER_MODES = ["allow", "login_first", "members_only"] as const;
export const CUSTOMS_CODE_MODES = ["off", "optional", "required"] as const;

/** 카드결제를 맡길 결제 공급자 (lib/server/payments). 늘릴 때 payments/index.ts 에 어댑터를 같이 넣는다 */
export const PAY_PROVIDERS = ["toss"] as const;

/** 결제 구역 (구역 안 항목끼리의 조건은 저장할 때만 본다: payRules) */
const paySection = z.object({
  /** 카드결제 (결제 공급자의 결제창). 공급자 키가 없으면 주문서에 나오지 않는다 */
  card: z.boolean(),
  /** 카드결제를 맡길 결제 공급자 */
  provider: z.enum(PAY_PROVIDERS),
  /** 토스페이먼츠 클라이언트 키 (브라우저에 공개되는 키). 시크릿 키는 여기 두지 않고 shop_secrets 에 암호화해 둔다 */
  tossClientKey: z
    .string()
    .trim()
    .max(200)
    .regex(/^[A-Za-z0-9_-]*$/, "클라이언트 키는 영문·숫자·_·- 만 들어갑니다."),
  /** 선택 어댑터(payments/paygate)의 간편 카드결제. 서버 환경변수로 어댑터를 켠 상점에서만 쓰인다 */
  cardSimple: z.boolean(),
  /** 선택 어댑터의 일반 카드결제 */
  cardManual: z.boolean(),
  /** 무통장입금 */
  bank: z.boolean(),
  /** 입금 계좌 (한 줄에 하나: '은행 계좌번호 예금주'). 고객이 주문서에서 고른다 */
  bankAccounts: z.array(z.string().trim().min(1).max(80)).max(10),
  /** 무통장 입금기한 (시간). 지나면 자동 취소된다 */
  bankDeadlineHours: z.coerce.number().int().min(1).max(168),
  /** 카드 결제 대기 시간 (분). 지나면 결제 전 주문을 자동 취소하고 상품을 장바구니로 되돌린다 (orders.ts 의 cardDeadline) */
  cardHoldMinutes: z.coerce.number().int().min(5).max(10_080),
  /** 데모 결제: 카드결제를 실제 승인 없이 연습용 결제창(payments/mock)으로 처리한다. 화면에 '데모 결제' 띠가 보인다 */
  demoMode: z.boolean(),
});

/**
 * 구역별 스키마. 최상위 키 하나가 한 구역이다.
 * 구역을 늘릴 때: 여기와 DEFAULT_SETTINGS 에 같이 넣는다 (타입이 맞지 않으면 컴파일이 막는다).
 */
const sections = {
  shopName: z.string().trim().min(1, "쇼핑몰 이름을 입력하세요.").max(40),
  announcement: text(120),
  /** 메인 큰 배너 바로 아래 흐르는 띠의 문구 (순서대로). 비우면 띠를 숨긴다 */
  marquee: z
    .array(z.string().trim().min(1).max(MARQUEE_ITEM_MAX, `흐르는 띠 문구는 하나에 ${MARQUEE_ITEM_MAX}자까지입니다.`))
    .max(MARQUEE_MAX, `흐르는 띠 문구는 ${MARQUEE_MAX}개까지 넣을 수 있습니다.`),
  shipping: z.object({
    /** 기본 배송비 */
    baseFee: won(100_000),
    /** 이 금액 이상이면 무료배송. 0 이면 모든 주문 무료배송 */
    freeThreshold: won(10_000_000),
    /** 고객 사유 반품 배송비 (편도) */
    returnFee: won(100_000),
    /** 기본 택배사 */
    defaultCarrier: text(30),
    /** 송장 입력 뒤 며칠 지나면 '배송완료'로 자동 전환 */
    autoCompleteDays: z.coerce.number().int().min(1).max(60),
  }),
  points: z.object({
    /** 회원가입 적립금 */
    signupBonus: won(100_000),
    /** 글 후기 적립금 (승인할 때, 같은 회원·같은 상품은 한 번). 0 이면 안 줌 */
    reviewBonus: won(100_000),
    /** 사진 후기 적립금 (사진이 한 장 이상) */
    reviewPhotoBonus: won(100_000),
    /** 이 금액 이상 모여야 쓸 수 있다 */
    minUse: won(1_000_000),
    /** 상품 금액(쿠폰 적용 후)이 이 이상인 주문에만 쓸 수 있다. 0 이면 제한 없음 */
    minOrder: won(100_000_000),
    /** 한 주문에 쓸 수 있는 최대 적립금. 0 이면 제한 없음 */
    maxUse: won(100_000_000),
    /** 사용 단위 */
    unit: z.coerce.number().pipe(z.union([z.literal(1), z.literal(10), z.literal(100), z.literal(1000)])),
    /** 적립금 유효기간 (일). 0 이면 소멸하지 않는다. 바꾼 뒤에 쌓이는 적립금부터 적용된다 */
    expireDays: z.coerce.number().int().min(0).max(3650),
  }),
  reviews: z.object({
    /** 승인제: 관리자가 승인해야 후기가 보이고 적립금이 나간다 */
    approval: z.boolean(),
  }),
  pay: paySection,
  /** 쇼핑몰 화면 오른쪽 아래 떠 있는 버튼. 비우면 그 버튼을 숨긴다 */
  sns: z.object({
    kakaoUrl: httpsOrEmpty("카카오톡 채널"),
    instagramUrl: httpsOrEmpty("인스타그램"),
  }),
  /** 사업자 정보 (푸터·메일 하단에 표시). 비어 있으면 관리자 홈에 경고가 뜬다 */
  company: z.object({
    name: text(60),
    ceo: text(30),
    bizNo: text(20),
    mailOrderNo: text(40),
    address: text(120),
    tel: text(30),
    email: z.union([z.literal(""), z.email("이메일 형식을 확인하세요.").max(100)]),
    hours: text(120),
    privacyOfficer: text(60),
    /** 구매안전서비스(에스크로) 안내 문구와 확인 주소. 상점이 가입한 서비스에 맞게 직접 적는다. 문구를 비우면 푸터에 나오지 않는다 */
    escrowText: text(120),
    escrowUrl: httpsOrEmpty("구매안전서비스 확인"),
  }),
  /** 상품 문구 목록 (상품 등록·수정에서 골라 쓰는 상세 설명 글). 고치는 곳은 lib/server/product-phrases.ts */
  productPhrases: z.array(z.string().trim().min(1).max(PRODUCT_PHRASE_MAX)).max(PRODUCT_PHRASES_MAX),
  /** 메인 갤러리(룩북) 구역의 제목·설명 (카드는 관리자 > 배너 관리) */
  lookbook: z.object({
    title: z.string().trim().min(1, "갤러리 제목을 입력하세요.").max(40),
    subtitle: text(80),
  }),
  /**
   * 상품 배지(상품유형) 목록. id 는 products.badges 에 저장되는 값, label 은 관리자 화면 이름, text 는 상품 사진 위에 찍히는 글자,
   * bg·fg 는 배경색·글자색 (관리자 > 상품 배지). 상품 폼·목록 필터·메인 진열·고객 화면 필터가 이 목록을 읽는다
   */
  badges: z
    .array(
      z.object({
        id: z.string().trim().regex(BADGE_ID, "배지 id 는 영문·숫자·-·_ 20자까지로 입력하세요."),
        label: z.string().trim().min(1, "배지 이름을 입력하세요.").max(BADGE_TEXT_MAX),
        text: z.string().trim().min(1, "배지에 찍힐 글자를 입력하세요.").max(BADGE_TEXT_MAX),
        bg: hex,
        fg: hex,
      }),
    )
    .max(BADGES_MAX, `배지는 ${BADGES_MAX}개까지 둘 수 있습니다.`)
    .refine((list) => new Set(list.map((b) => b.id)).size === list.length, "배지 id 가 겹칩니다."),
  /** 로고·파비콘·공유 이미지·한 줄 소개·화면 문구. 헤더·푸터 로고(Logo), 아이콘·공유 이미지(app/icon 등), 메인·상품 상세가 읽는다 */
  branding: z.object({
    /** 올린 로고 이미지 (밝은 배경용). "" 이면 글자 로고 */
    logoUrl: assetUrl,
    /** 어두운 배경(푸터)용 로고 */
    logoDarkUrl: assetUrl,
    /** 글자 로고 문구. "" 이면 shopName */
    logoText: text(40),
    logoFont: z.enum(["sans", "serif"]),
    faviconUrl: assetUrl,
    ogImageUrl: assetUrl,
    /** 푸터 한 줄 소개 */
    tagline: text(120),
    /** 후기·문의 답변 머리말. "" 이면 '판매자 답변' */
    replyLabel: text(20),
    /** 메인 큰 배너의 이동 문구. "" 이면 기본 문구 (lib/shop-copy.ts) */
    shopNowLabel: text(20),
    /** 메인 구역 제목 아래 '전체 보기' 문구. "" 이면 기본 문구 */
    viewAllLabel: text(20),
    /** 상품 상세의 구매 안내 (제목 + 설명). 상점이 직접 적는다. 비우면 안 그린다 */
    trustPoints: z
      .array(
        z.object({
          title: z.string().trim().min(1).max(TRUST_POINT_TITLE_MAX, `구매 안내 제목은 ${TRUST_POINT_TITLE_MAX}자까지입니다.`),
          desc: z.string().trim().max(TRUST_POINT_DESC_MAX, `구매 안내 설명은 ${TRUST_POINT_DESC_MAX}자까지입니다.`),
        }),
      )
      .max(TRUST_POINTS_MAX, `구매 안내는 ${TRUST_POINTS_MAX}줄까지 넣을 수 있습니다.`),
  }),
  /** 색·서체·모양. 레이아웃이 lib/theme.ts 의 themeCss · shopThemeCss 로 :root 변수에 깐다 */
  theme: z.object({
    preset: z.enum(THEME_PRESETS),
    brand: hex,
    brandSoft: hex,
    brandBright: hex,
    logo: hex,
    ink: hex,
    sub: hex,
    line: hex,
    sale: hex,
    font: z.enum(THEME_FONTS),
    radius: z.enum(THEME_RADII),
    headerStyle: z.enum(["light", "dark"]),
    footerStyle: z.enum(["light", "dark"]),
  }),
  /** 검색 노출. 제목·설명·소유 확인 메타는 app/layout.tsx, 사이트맵·robots 는 app/sitemap.ts · app/robots.ts 가 읽는다 */
  seo: z.object({
    /** 브라우저 제목·검색 결과 제목. "" 이면 shopName */
    title: text(60),
    description: text(160),
    /** 검색엔진에 노출하지 않기 (오픈 전) */
    noindex: z.boolean(),
    naverVerify: text(80),
    googleVerify: text(80),
  }),
  /** 외부 서비스 연결 (공개 값만. 비밀 키는 shop_secrets). 관리자 > 외부 서비스 연결. 값이 있으면 환경변수보다 먼저 쓴다 */
  integrations: z.object({
    metaPixelId: z.union([z.literal(""), z.string().trim().regex(/^\d{5,20}$/, "픽셀 ID 는 숫자만 입력하세요.")]),
    gaId: z.union([z.literal(""), z.string().trim().regex(/^[A-Za-z0-9-]{4,20}$/, "측정 ID 형식을 확인하세요.")]),
    naverAnalyticsId: text(40),
    channelTalkKey: text(60),
    /** 방문자가 동의한 뒤에만 측정 스크립트(픽셀·애널리틱스)를 싣는다. 켜면 쇼핑몰 화면 아래에 동의 띠가 나온다 */
    consentFirst: z.boolean(),
  }),
  /** 가격 표시. listPriceStrike 를 끄면 고객 화면에서 정가 취소선과 할인율을 숨기고 판매가만 보여 준다 (lib/commerce/index.ts) */
  display: z.object({ listPriceStrike: z.boolean() }),
  /** 주문서. 판정 규칙은 lib/checkout.ts (주문서 화면과 주문 API 가 같이 쓴다) */
  checkout: z.object({
    /** 비회원 주문: allow 바로 주문서 · login_first 로그인 화면을 먼저 보여 주고 '비회원으로 주문하기' · members_only 회원만 */
    guestOrder: z.enum(GUEST_ORDER_MODES),
    /** 개인통관고유부호 칸: off 숨김 · optional 선택 입력 · required 필수 */
    customsCode: z.enum(CUSTOMS_CODE_MODES),
    /**
     * 고객이 주문 상세에서 배송 전 상품의 옵션을 직접 바꿀 수 있는지 (같은 가격의 옵션만. lib/server/order-option.ts).
     * 꺼 두면(기본) 버튼이 나오지 않고 API 도 막힌다 — 옵션·상품 교환은 고객센터 문의 → 관리자가 처리한다
     */
    customerOptionChange: z.boolean(),
  }),
  /** 고객 취소·반품·교환 신청 (lib/claims.ts, lib/server/claims.ts) */
  claims: z.object({
    /** 고객이 주문 상세에서 취소·반품·교환을 신청할 수 있는지. 끄면 고객센터 문의 안내만 보인다 */
    enabled: z.boolean(),
    /** 배송 완료 뒤 며칠까지 반품·교환 신청을 받는지 */
    returnDays: z.coerce.number().int().min(1, "반품·교환 신청 기간은 1일 이상으로 입력하세요.").max(60, "반품·교환 신청 기간은 60일까지 입력할 수 있습니다."),
  }),
  /** 이미지 변환 (관리자 업로드에 적용: lib/server/media.ts → image-encode.ts) */
  media: z.object({
    /** 움직이는 사진(GIF): webp 움직이는 WebP 로 변환 · original 올린 파일 그대로 */
    animatedMode: z.enum(["webp", "original"]),
    /** 정지 사진 변환 품질 */
    stillQuality: z.coerce.number().int().min(60).max(100),
  }),
  /** 메인 팝업 모양: floating 화면 위에 떠 있음(뒤 화면 조작 가능) · modal 어두운 배경막 */
  popup: z.object({ mode: z.enum(["floating", "modal"]) }),
  /** 메인 화면. reviewLayout: 후기 구역을 격자 또는 가로 넘김으로 */
  home: z.object({ reviewLayout: z.enum(["grid", "carousel"]) }),
  /** 1:1 문의 유형 (고객이 고르는 목록). 문의 작성 화면·검증(lib/server/inquiries.ts)·관리자 필터가 읽는다 */
  inquiryTypes: z.array(z.string().trim().min(1).max(30)).min(1, "문의 유형을 하나 이상 두세요.").max(20),
  /**
   * 상품 종류. id 는 products.kind 에 저장되는 값(영문 소문자·숫자·-·_), label 은 관리자 화면 이름,
   * sizeGuide 는 그 종류에 붙는 사이즈 안내 틀 id (lib/detail-templates.ts, "" 이면 사이즈 안내 없음),
   * notice 는 상품정보제공고시 틀 id (lib/product-notice.ts, 없으면 '기타 재화').
   * 상품 폼·관리자 목록 필터·엑셀 등록·상세 빌더·상품 상세의 고시 표가 읽는다
   */
  productKinds: z
    .array(
      z.object({
        id: z.string().trim().regex(/^[a-z0-9_-]{1,30}$/, "종류 id 는 영문 소문자·숫자·-·_ 로 입력하세요."),
        label: z.string().trim().min(1).max(30),
        sizeGuide: z
          .string()
          .trim()
          .refine((v) => v === "" || SIZE_GUIDE_IDS.includes(v), "사이즈 안내 틀을 다시 골라 주세요.")
          .optional(),
        notice: z
          .string()
          .trim()
          .refine((v) => NOTICE_TEMPLATE_IDS.includes(v), "상품정보제공고시 틀을 다시 골라 주세요.")
          .optional(),
      }),
    )
    .min(1, "상품 종류를 하나 이상 두세요.")
    .max(50)
    .refine((list) => new Set(list.map((k) => k.id)).size === list.length, "상품 종류 id 가 겹칩니다."),
  /**
   * 이전 쇼핑몰 주소 연결. platform 이 있으면 /legacy/product?no= 가 products.external_id = "{platform}:{no}" 로 찾아 보낸다.
   * (app/legacy/product/route.ts)
   */
  legacy: z.object({ platform: z.union([z.literal(""), z.string().trim().regex(/^[a-z0-9_-]{1,20}$/, "영문 소문자·숫자로 입력하세요.")]) }),
} as const;

export type SettingsSection = keyof typeof sections;
export const SETTINGS_SECTIONS = Object.keys(sections) as SettingsSection[];

/**
 * 구역 안 항목끼리의 조건 (저장할 때만 본다. 읽을 때 이 조건으로 구역을 버리지 않는다).
 * 결제수단을 하나도 켜지 않은 상태로도 저장할 수 있다 (새 상점의 처음 상태가 그렇다). 그 상태는 관리자 '오픈 전 점검'이 알린다
 */
const payRules = paySection.refine((p) => !p.bank || p.bankAccounts.length > 0, { message: "무통장입금을 켜려면 입금 계좌를 하나 이상 입력하세요." });

/** 저장할 때 쓰는 구역 스키마 */
const inputSections = { ...sections, pay: payRules };

/** 설정 전체를 한 번에 검사한다 (전체 저장). 구역만 저장할 때는 parseSettingsPatch */
export const settingsSchema = z.object(inputSections);

export type ShopSettings = { [K in SettingsSection]: z.infer<(typeof sections)[K]> };
export type ShippingPolicy = ShopSettings["shipping"];
export type PointPolicy = ShopSettings["points"];
export type PaySettings = ShopSettings["pay"];
export type SnsSettings = ShopSettings["sns"];
export type ProductKindSetting = ShopSettings["productKinds"][number];
export type BadgeSetting = ShopSettings["badges"][number];

/** 처음 값. 상호·연락처·문구는 비워 둔다 (상점이 직접 채운다) */
export const DEFAULT_SETTINGS: ShopSettings = {
  shopName: "내 쇼핑몰",
  announcement: "",
  marquee: [],
  shipping: { baseFee: 0, freeThreshold: 0, returnFee: 0, defaultCarrier: "CJ대한통운", autoCompleteDays: 10 },
  points: { signupBonus: 0, reviewBonus: 500, reviewPhotoBonus: 1000, minUse: 1000, minOrder: 100_000, maxUse: 30_000, unit: 100, expireDays: 0 },
  reviews: { approval: true },
  // 무통장입금은 계좌를 넣은 뒤에 켠다 (계좌 없이 켜진 채로 시작하면 다른 설정까지 저장이 막힌다)
  pay: { card: false, provider: "toss", tossClientKey: "", cardSimple: false, cardManual: false, bank: false, bankAccounts: [], bankDeadlineHours: 24, cardHoldMinutes: 30, demoMode: false },
  sns: { kakaoUrl: "", instagramUrl: "" },
  company: { name: "", ceo: "", bizNo: "", mailOrderNo: "", address: "", tel: "", email: "", hours: "", privacyOfficer: "", escrowText: "", escrowUrl: "" },
  productPhrases: [],
  lookbook: { title: "GALLERY", subtitle: "" },
  badges: defaultBadges(),
  branding: { logoUrl: "", logoDarkUrl: "", logoText: "", logoFont: "sans", faviconUrl: "", ogImageUrl: "", tagline: "", replyLabel: "", shopNowLabel: "", viewAllLabel: "", trustPoints: [] },
  theme: DEFAULT_THEME,
  seo: { title: "", description: "", noindex: false, naverVerify: "", googleVerify: "" },
  integrations: { metaPixelId: "", gaId: "", naverAnalyticsId: "", channelTalkKey: "", consentFirst: false },
  display: { listPriceStrike: true },
  checkout: { guestOrder: "login_first", customsCode: "off", customerOptionChange: false },
  claims: { enabled: true, returnDays: 7 },
  media: { animatedMode: "webp", stillQuality: 90 },
  popup: { mode: "floating" },
  home: { reviewLayout: "grid" },
  inquiryTypes: [...schema.INQUIRY_TYPES],
  productKinds: [{ id: "general", label: "일반" }],
  legacy: { platform: "" },
};

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** 저장된 구역 값 위에 기본값을 깐다 (구역에 항목이 새로 생겨도 깨지지 않게). 객체가 아닌 구역은 저장된 값 그대로 */
function underlay(key: SettingsSection, stored: unknown, all: Record<string, unknown>): unknown {
  if (stored === undefined || stored === null) {
    // 배지 색을 한 번도 정하지 않았으면 테마 brand 색에서 만든다
    if (key === "badges") {
      const theme = sections.theme.safeParse({ ...DEFAULT_THEME, ...(isRecord(all.theme) ? all.theme : {}) });
      return theme.success ? defaultBadges(theme.data.brand) : DEFAULT_SETTINGS.badges;
    }
    return DEFAULT_SETTINGS[key];
  }
  // 예전에는 배지마다 색만 저장했다 ({ id: { bg, fg } }). 그 모양이면 목록으로 바꿔 읽는다
  if (key === "badges") return badgeListOf(stored, DEFAULT_SETTINGS.badges);
  const base = DEFAULT_SETTINGS[key];
  return isRecord(base) && isRecord(stored) ? { ...base, ...stored } : stored;
}

/**
 * 저장된 값을 구역별로 검사해 설정을 만든다.
 * 맞지 않는 구역은 그 구역만 기본값으로 돌리고 broken 에 이름을 담는다 (다른 구역의 배송비·결제 설정은 그대로 산다).
 */
export function resolveSettings(data: unknown): { settings: ShopSettings; broken: SettingsSection[] } {
  const d = isRecord(data) ? data : {};
  const out: Record<string, unknown> = {};
  const broken: SettingsSection[] = [];
  for (const key of SETTINGS_SECTIONS) {
    const parsed = sections[key].safeParse(underlay(key, d[key], d));
    if (parsed.success) out[key] = parsed.data;
    else {
      out[key] = DEFAULT_SETTINGS[key];
      broken.push(key);
    }
  }
  return { settings: out as ShopSettings, broken };
}

const withDefaults = (data: unknown): ShopSettings => resolveSettings(data).settings;

async function readSettings(conn: Db | Tx): Promise<ShopSettings> {
  const [row] = await conn.select({ data: shopSettings.data }).from(shopSettings).where(eq(shopSettings.id, 1));
  return withDefaults(row?.data);
}

async function cachedSettings(): Promise<ShopSettings> {
  "use cache";
  cacheTag(SETTINGS_TAG);
  cacheLife("hours");
  return readSettings(db);
}

/**
 * 쇼핑몰 설정. 평소에는 캐시한 값을 준다.
 * 트랜잭션 안(가입 적립금, 주문 금액 계산 등)에서 불리면 캐시를 거치지 않고 그 트랜잭션 연결로 바로 읽는다.
 * 캐시가 비어 있을 때 트랜잭션 밖 연결로 읽으러 가면 연결이 하나뿐인 DB(PGlite)에서는 서로를 기다리며 멈춘다 (lib/db currentTx)
 */
export async function getSettings(): Promise<ShopSettings> {
  const tx = currentTx();
  return tx ? readSettings(tx) : cachedSettings();
}

/** 저장된 값 중 스키마에 맞지 않아 기본값으로 대신 쓰고 있는 구역 (캐시 없이 읽는다). 관리자 '오픈 전 점검'과 설정 화면이 알린다 */
export async function getBrokenSettingsSections(): Promise<SettingsSection[]> {
  const [row] = await db.select({ data: shopSettings.data }).from(shopSettings).where(eq(shopSettings.id, 1));
  return row ? resolveSettings(row.data).broken : [];
}

export const getShippingPolicy = async (): Promise<ShippingPolicy> => (await getSettings()).shipping;

/**
 * 화면이 보낸 값에서 보낸 구역만 검사한다. 안 보낸 구역은 결과에 없다 (저장된 값이 그대로 남는다).
 * 구역 하나가 틀리면 400. 모르는 키는 버린다.
 */
export function parseSettingsPatch(body: unknown): Partial<ShopSettings> {
  if (!isRecord(body)) throw new AppError(400, "INVALID_INPUT", "설정 값을 확인하세요.");
  const out: Record<string, unknown> = {};
  for (const key of SETTINGS_SECTIONS) {
    if (body[key] === undefined) continue;
    const parsed = inputSections[key].safeParse(body[key]);
    // 한국어 안내를 적어 둔 칸이면 그 문구로, 아니면(zod 기본 영문 문구) 공통 문구로 알린다
    if (!parsed.success) throw new AppError(400, "INVALID_INPUT", parsed.error.issues.find((i) => /[가-힣]/.test(i.message))?.message ?? "설정 값을 확인하세요.", { section: key });
    out[key] = parsed.data;
  }
  return out as Partial<ShopSettings>;
}

/** 설정 전체를 덮어쓴다 */
export async function saveSettings(adminId: number, input: ShopSettings) {
  await db
    .insert(shopSettings)
    .values({ id: 1, data: input, updatedBy: adminId, updatedAt: new Date() })
    .onConflictDoUpdate({ target: shopSettings.id, set: { data: input, updatedBy: adminId, updatedAt: new Date() } });
  revalidateTag(SETTINGS_TAG, { expire: 0 });
}

/** 구역마다 마지막으로 저장한 시각 (ISO 문자열). 한 번도 따로 저장하지 않은 구역은 없다 */
export type SettingsRevs = Partial<Record<SettingsSection, string>>;

/** 설정 jsonb 안에서 구역별 저장 시각을 두는 키 (구역 이름과 겹치지 않는다) */
const META_KEY = "_meta";

function revsOf(data: unknown): SettingsRevs {
  const meta = isRecord(data) ? data[META_KEY] : null;
  const rev = isRecord(meta) ? meta.rev : null;
  const out: SettingsRevs = {};
  if (isRecord(rev)) for (const key of SETTINGS_SECTIONS) if (typeof rev[key] === "string") out[key] = rev[key];
  return out;
}

/**
 * 관리자 설정 화면용: 지금 DB 값 그대로 (캐시 없이). 깨진 구역 이름과 구역별 저장 시각을 같이 준다.
 * 화면은 저장할 때 자기가 읽은 저장 시각(base)을 돌려보내고, 서버는 그 사이 다른 창이 같은 구역을 바꿨는지 본다.
 */
export async function getSettingsState(): Promise<{ settings: ShopSettings; broken: SettingsSection[]; revs: SettingsRevs }> {
  const [row] = await db.select({ data: shopSettings.data }).from(shopSettings).where(eq(shopSettings.id, 1));
  return { ...resolveSettings(row?.data), revs: revsOf(row?.data) };
}

export type SettingsSaveResult = { settings: ShopSettings; revs: SettingsRevs; changed: SettingsSection[] };

/**
 * 보낸 구역만 바꾼다 (다른 구역은 DB 값 그대로. 두 화면이 서로 다른 구역을 저장해도 서로 덮어쓰지 않는다).
 * opts.base 를 주면 구역별 저장 시각을 비교한다: 화면이 읽은 뒤 다른 창이 같은 구역을 저장했으면 409 SETTINGS_CONFLICT
 * (details.sections 에 겹친 구역). opts.force 면 비교하지 않고 덮어쓴다.
 */
export async function saveSettingsPatch(
  adminId: number,
  patch: Partial<ShopSettings>,
  opts: { base?: SettingsRevs; force?: boolean } = {},
): Promise<SettingsSaveResult> {
  const keys = SETTINGS_SECTIONS.filter((k) => patch[k] !== undefined);
  const result = await db.transaction(async (tx) => {
    // 설정 줄이 아직 없으면 먼저 만든다 (없는 줄은 잠글 수 없다)
    await tx.insert(shopSettings).values({ id: 1, data: {}, updatedBy: adminId }).onConflictDoNothing();
    const [row] = await tx.select({ data: shopSettings.data }).from(shopSettings).where(eq(shopSettings.id, 1)).for("update");
    const stored = isRecord(row?.data) ? row.data : {};
    const revs = revsOf(stored);
    if (opts.base && !opts.force) {
      const clash = keys.filter((k) => (revs[k] ?? "") !== (opts.base?.[k] ?? ""));
      if (clash.length) {
        throw new AppError(409, "SETTINGS_CONFLICT", "다른 창에서 같은 설정을 먼저 바꿨습니다. 최신 값을 불러온 뒤 다시 저장하세요.", { sections: clash });
      }
    }
    if (!keys.length) return { ...resolveSettings(stored), revs, changed: [] as SettingsSection[] };
    const now = new Date();
    const stamp = now.toISOString();
    const nextRevs = { ...revs, ...Object.fromEntries(keys.map((k) => [k, stamp])) };
    const meta = isRecord(stored[META_KEY]) ? stored[META_KEY] : {};
    const data = { ...stored, ...Object.fromEntries(keys.map((k) => [k, patch[k]])), [META_KEY]: { ...meta, rev: nextRevs } };
    await tx.update(shopSettings).set({ data, updatedBy: adminId, updatedAt: now }).where(eq(shopSettings.id, 1));
    return { ...resolveSettings(data), revs: nextRevs as SettingsRevs, changed: keys };
  });
  if (result.changed.length) revalidateTag(SETTINGS_TAG, { expire: 0 });
  return { settings: result.settings, revs: result.revs, changed: result.changed };
}

/** 주문에 저장된 정책(없으면 지금 정책) */
export async function policyOf(order: { shippingPolicy: unknown }): Promise<ShippingPolicy> {
  const p = order.shippingPolicy as Partial<ShippingPolicy> | null;
  const now = await getShippingPolicy();
  return p && typeof p.baseFee === "number" ? { ...now, ...p } : now;
}

// 택배사 목록·이름 맞추기·배송조회 주소는 브라우저(관리자 주문 목록)도 같이 쓰므로 lib/track-url.ts 에 있다
export { CARRIERS, carrierOf, trackUrlFor } from "@/lib/track-url";
