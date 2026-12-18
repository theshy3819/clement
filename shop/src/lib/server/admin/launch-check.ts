// 오픈 전 점검: 고객에게 열기 전에 채워야 하는 것들을 한 목록으로 만든다 (관리자 홈과 설치 마법사가 같이 쓴다).
// 판정(buildLaunchChecks)은 DB·환경변수를 읽지 않는 순수 함수로 두고, 값 모으기(getLaunchChecks)를 따로 둔다.
import { and, count, eq, inArray, isNull } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { checkEnv, type EnvIssue } from "@/lib/env";
import { CRON_STALE_MS, lastCronSuccess } from "../cron";
import { mailConfigured } from "../mail/send";
import { availableMethods } from "../payments/config";
import { DEFAULT_SETTINGS, getSettingsState, type SettingsRevs, type SettingsSection, type ShopSettings } from "../settings";
import { usesLocalStore } from "../uploads";

export type LaunchCheck = {
  id: string;
  /** must: 오픈 전에 꼭 · should: 하면 좋은 것 */
  level: "must" | "should";
  done: boolean;
  title: string;
  /** 왜 필요한지, 또는 지금 무엇이 빠졌는지 */
  desc: string;
  /** 고치러 가는 화면 */
  href: string | null;
  action: string | null;
};

export type LaunchInput = {
  settings: ShopSettings;
  broken: SettingsSection[];
  revs: SettingsRevs;
  /** 글 틀(약관 등): key → 본문 */
  pages: Record<string, string>;
  categoryCount: number;
  /** 판매 중(active) 상품 수 */
  productCount: number;
  orderCount: number;
  /** 자동 처리가 마지막으로 성공한 시각 */
  lastCronAt: Date | null;
  now: Date;
  env: {
    production: boolean;
    cronSecret: boolean;
    mail: boolean;
    siteUrl: boolean;
    localUploads: boolean;
    issues: EnvIssue[];
    /** 지금 실제로 받을 수 있는 카드결제가 있는지 (켜져 있고 결제 키까지 있는 상태) */
    cardReady?: boolean;
  };
};

/** 설정 구역 → 고치는 화면 */
export const SECTION_SCREEN: Record<SettingsSection, { href: string; label: string }> = {
  shopName: { href: "/admin/settings/basic", label: "기본 설정" },
  announcement: { href: "/admin/settings/basic", label: "기본 설정" },
  marquee: { href: "/admin/settings/basic", label: "기본 설정" },
  display: { href: "/admin/settings/basic", label: "기본 설정" },
  company: { href: "/admin/settings/basic", label: "기본 설정" },
  lookbook: { href: "/admin/settings/basic", label: "기본 설정" },
  shipping: { href: "/admin/settings", label: "쇼핑몰 설정" },
  pay: { href: "/admin/settings", label: "쇼핑몰 설정" },
  checkout: { href: "/admin/settings", label: "쇼핑몰 설정" },
  claims: { href: "/admin/settings", label: "쇼핑몰 설정" },
  reviews: { href: "/admin/settings", label: "쇼핑몰 설정" },
  points: { href: "/admin/settings/point-limit", label: "적립금 사용 한도" },
  sns: { href: "/admin/settings/sns", label: "SNS 링크" },
  badges: { href: "/admin/settings/badges", label: "상품 배지 · 종류" },
  branding: { href: "/admin/settings/design", label: "디자인" },
  theme: { href: "/admin/settings/design", label: "디자인" },
  seo: { href: "/admin/settings/seo", label: "검색 노출" },
  integrations: { href: "/admin/settings/integrations", label: "외부 서비스 연결" },
  legacy: { href: "/admin/settings/integrations", label: "외부 서비스 연결" },
  // 아래 구역은 전용 화면이 아직 없다. 기본값으로 동작한다
  productPhrases: { href: "/admin/products", label: "상품 관리" },
  media: { href: "/admin/settings", label: "쇼핑몰 설정" },
  popup: { href: "/admin/popups", label: "팝업 관리" },
  home: { href: "/admin/home-sections", label: "메인 진열" },
  inquiryTypes: { href: "/admin/inquiries", label: "1:1 문의" },
  productKinds: { href: "/admin/settings/badges", label: "상품 배지 · 종류" },
};

/** 글 틀에 남아 있는 [채울 곳] 표시 (기본 약관 틀은 상점이 채울 곳을 대괄호로 적어 둔다) */
const hasPlaceholder = (text: string) => /\[[^\]\n]{1,40}\]/.test(text);

const COMPANY_FIELDS: { key: keyof ShopSettings["company"]; label: string }[] = [
  { key: "name", label: "상호" },
  { key: "ceo", label: "대표자" },
  { key: "bizNo", label: "사업자등록번호" },
  { key: "mailOrderNo", label: "통신판매업 신고번호" },
  { key: "address", label: "사업장 주소" },
  { key: "tel", label: "고객센터 전화" },
  { key: "email", label: "고객센터 이메일" },
];

export function buildLaunchChecks(input: LaunchInput): LaunchCheck[] {
  const { settings: s, env } = input;
  const out: LaunchCheck[] = [];
  const add = (c: LaunchCheck) => out.push(c);

  // 깨진 설정은 있을 때만 맨 위에 보인다
  if (input.broken.length) {
    const first = SECTION_SCREEN[input.broken[0]];
    const screens = [...new Set(input.broken.map((k) => SECTION_SCREEN[k].label))].join(", ");
    add({
      id: "settings-broken",
      level: "must",
      done: false,
      title: "읽을 수 없는 설정 고치기",
      desc: `저장된 설정 일부를 읽을 수 없어 기본값으로 동작하고 있습니다 (${screens}). 해당 화면을 열어 내용을 확인하고 저장하면 고쳐집니다.`,
      href: first.href,
      action: `${first.label} 열기`,
    });
  }

  add({
    id: "shop-name",
    level: "must",
    done: s.shopName.trim() !== "" && s.shopName !== DEFAULT_SETTINGS.shopName,
    title: "쇼핑몰 이름 정하기",
    desc: "브라우저 탭, 메일, 하단 표시에 쓰입니다.",
    href: "/admin/settings/basic",
    action: "이름 입력",
  });

  const missing = COMPANY_FIELDS.filter((f) => !s.company[f.key].trim()).map((f) => f.label);
  add({
    id: "company",
    level: "must",
    done: missing.length === 0,
    title: "사업자 정보 입력",
    desc: missing.length ? `전자상거래법에 따라 쇼핑몰 하단에 표시해야 합니다. 빠진 항목: ${missing.join(", ")}` : "쇼핑몰 하단과 메일 아래에 표시됩니다.",
    href: "/admin/settings/basic",
    action: "사업자 정보 입력",
  });

  const bankReady = s.pay.bank && s.pay.bankAccounts.length > 0;
  // 실제로 받을 수 있는 카드결제만 센다 (데모 결제로만 열리는 카드결제는 준비된 것이 아니다)
  const cardReady = env.cardReady ?? false;
  add({
    id: "pay",
    level: "must",
    done: bankReady || cardReady,
    title: "결제수단 켜기",
    desc: bankReady || cardReady ? "고객이 주문서에서 결제수단을 고를 수 있습니다." : "받을 수 있는 결제수단이 없어 고객이 주문을 마칠 수 없습니다. 카드결제를 연결(키 입력)하거나, 입금 계좌를 적고 무통장입금을 켜 주세요.",
    href: "/admin/settings",
    action: "결제수단 설정",
  });
  if (s.pay.demoMode) {
    add({
      id: "pay-demo",
      level: "must",
      done: false,
      title: "데모 결제 끄기",
      desc: "데모 결제가 켜져 있어 돈을 받지 않고도 주문이 결제 완료로 처리됩니다. 고객에게 열기 전에 꺼 주세요.",
      href: "/admin/settings",
      action: "결제수단 설정",
    });
  }

  add({
    id: "shipping",
    level: "must",
    done: !!input.revs.shipping,
    title: "배송비 확인",
    desc: input.revs.shipping
      ? s.shipping.baseFee === 0 || s.shipping.freeThreshold === 0
        ? "모든 주문 무료배송으로 설정돼 있습니다."
        : `기본 ${s.shipping.baseFee.toLocaleString("ko-KR")}원, ${s.shipping.freeThreshold.toLocaleString("ko-KR")}원 이상 무료배송으로 설정돼 있습니다.`
      : "배송비를 한 번도 저장하지 않았습니다. 지금은 모든 주문이 무료배송입니다. 확인하고 저장해 주세요.",
    href: "/admin/settings",
    action: "배송비 설정",
  });

  const legal = ["terms", "privacy"] as const;
  const emptyLegal = legal.filter((k) => !(input.pages[k] ?? "").trim());
  const draftLegal = legal.filter((k) => hasPlaceholder(input.pages[k] ?? ""));
  add({
    id: "legal-pages",
    level: "must",
    done: emptyLegal.length === 0 && draftLegal.length === 0,
    title: "이용약관·개인정보처리방침 채우기",
    desc: emptyLegal.length
      ? "약관 또는 개인정보처리방침이 비어 있습니다. 회원가입과 주문 화면에서 고객이 읽을 수 있어야 합니다."
      : draftLegal.length
        ? "기본 틀의 [대괄호] 부분이 아직 남아 있습니다. 우리 쇼핑몰 내용으로 바꿔 주세요."
        : "회원가입과 주문 화면에서 고객이 읽을 수 있습니다.",
    href: "/admin/pages",
    action: "약관·안내문 열기",
  });

  add({
    id: "category",
    level: "must",
    done: input.categoryCount > 0,
    title: "분류 만들기",
    desc: input.categoryCount > 0 ? `분류 ${input.categoryCount}개가 있습니다.` : "상품을 담을 분류가 하나 이상 있어야 합니다.",
    href: "/admin/categories",
    action: "분류 관리",
  });
  add({
    id: "product",
    level: "must",
    done: input.productCount > 0,
    title: "첫 상품 등록",
    desc: input.productCount > 0 ? `판매 중인 상품 ${input.productCount.toLocaleString("ko-KR")}개가 있습니다.` : "판매 중인 상품이 없습니다.",
    href: "/admin/products/new",
    action: "상품 등록",
  });

  const cronFresh = !!input.lastCronAt && input.now.getTime() - input.lastCronAt.getTime() < CRON_STALE_MS;
  add({
    id: "cron",
    level: "must",
    done: cronFresh,
    title: "자동 처리 확인",
    desc: cronFresh
      ? "미입금 주문 자동 취소, 자동 배송완료, 쿠폰 자동 발급이 돌고 있습니다."
      : !env.cronSecret
        ? "서버에 CRON_SECRET 환경변수가 없어 자동 처리가 돌지 않습니다. 미입금 주문이 자동으로 취소되지 않고 재고가 묶입니다."
        : input.lastCronAt
          ? "자동 처리가 30분 넘게 돌지 않았습니다. 호스팅의 예약 실행(크론) 설정을 확인해 주세요."
          : "자동 처리가 아직 한 번도 돌지 않았습니다. 호스팅의 예약 실행(크론)이 /api/cron/orders 를 10분마다 부르는지 확인해 주세요.",
    href: null,
    action: null,
  });

  for (const issue of env.issues.filter((i) => i.level === "error")) {
    add({ id: `env-${issue.key}`, level: "must", done: false, title: `서버 환경변수 확인: ${issue.key}`, desc: issue.message, href: null, action: null });
  }
  if (env.production && env.localUploads) {
    add({
      id: "storage",
      level: "should",
      done: false,
      title: "이미지 저장소 연결",
      desc: "이미지 저장소가 설정되지 않아 올린 사진이 서버 폴더에 저장됩니다. 서버를 새로 만들거나 여러 대로 늘리면 사진이 보이지 않을 수 있으니 저장소 환경변수를 넣어 주세요.",
      href: null,
      action: null,
    });
  }

  add({
    id: "mail",
    level: "should",
    done: env.mail,
    title: "메일 발송 연결",
    desc: env.mail ? "주문 안내·비밀번호 찾기 메일이 발송됩니다." : "메일 발송이 설정되지 않아 주문 안내와 비밀번호 찾기 메일이 나가지 않습니다.",
    href: "/admin/settings/mail",
    action: "메일 발송 설정",
  });
  if (env.production) {
    add({
      id: "site-url",
      level: "should",
      done: env.siteUrl,
      title: "사이트 주소 설정",
      desc: env.siteUrl ? "메일 속 링크와 소셜 로그인이 이 주소를 씁니다." : "서버에 SITE_URL 환경변수가 없으면 메일 속 링크와 소셜 로그인 주소가 어긋날 수 있습니다.",
      href: null,
      action: null,
    });
  }
  add({
    id: "order-test",
    level: "should",
    done: input.orderCount > 0,
    title: "테스트 주문 해 보기",
    desc: input.orderCount > 0 ? "주문이 들어온 적이 있습니다." : "쇼핑몰 화면에서 직접 주문해 보고, 입금 확인부터 배송 처리까지 한 번 따라가 보세요.",
    href: "/",
    action: "쇼핑몰 열기",
  });
  add({
    id: "logo",
    level: "should",
    done: !!s.branding.logoUrl || !!s.branding.logoText || !!input.revs.theme,
    title: "로고와 색 정하기",
    desc: "로고 이미지를 올리고 대표 색을 고르면 쇼핑몰 화면이 우리 가게답게 바뀝니다.",
    href: "/admin/settings/design",
    action: "디자인 설정",
  });
  add({
    id: "seo",
    level: "should",
    done: !!s.seo.description.trim() && !s.seo.noindex,
    title: "검색 노출 준비",
    desc: s.seo.noindex
      ? "지금은 검색엔진에 노출하지 않도록 설정돼 있습니다. 오픈할 때 꺼 주세요."
      : s.seo.description.trim()
        ? "검색 결과에 사이트 설명이 표시됩니다."
        : "검색 결과에 보일 사이트 설명을 적어 주세요.",
    href: "/admin/settings/seo",
    action: "검색 노출 설정",
  });
  return out;
}

export const launchSummary = (checks: LaunchCheck[]) => {
  const must = checks.filter((c) => c.level === "must");
  return { total: checks.length, done: checks.filter((c) => c.done).length, mustLeft: must.filter((c) => !c.done).length, ready: must.every((c) => c.done) };
};

/** 지금 상태로 점검 목록을 만든다 (캐시 없이) */
export async function getLaunchChecks(): Promise<LaunchCheck[]> {
  const { contentPages, categories, products, orders } = schema;
  const [state, pages, [cats], [prods], [ords], lastCronAt] = await Promise.all([
    getSettingsState(),
    db.select({ key: contentPages.key, content: contentPages.content }).from(contentPages).where(inArray(contentPages.key, ["terms", "privacy"])),
    db.select({ n: count() }).from(categories),
    db
      .select({ n: count() })
      .from(products)
      .where(and(eq(products.status, "active"), isNull(products.deletedAt))),
    db.select({ n: count() }).from(orders),
    lastCronSuccess().catch(() => null),
  ]);
  return buildLaunchChecks({
    ...state,
    pages: Object.fromEntries(pages.map((p) => [p.key, p.content])),
    categoryCount: cats.n,
    productCount: prods.n,
    orderCount: ords.n,
    lastCronAt,
    now: new Date(),
    env: {
      production: process.env.NODE_ENV === "production",
      cronSecret: !!process.env.CRON_SECRET?.trim(),
      mail: mailConfigured(),
      siteUrl: !!process.env.SITE_URL?.trim() || !!process.env.VERCEL_PROJECT_PRODUCTION_URL,
      localUploads: usesLocalStore(),
      cardReady: (await availableMethods({ ...state.settings.pay, demoMode: false })).some((m) => m !== "bank"),
      issues: checkEnv(),
    },
  });
}
