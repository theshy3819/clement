"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { api, ApiError } from "@/lib/client/api";
import { brandTones } from "@/lib/color-contrast";
import { won } from "@/lib/format";
import type { SettingsRevs, SettingsSection as SettingsKey, ShopSettings } from "@/lib/server/settings";
import { DEFAULT_SHOP_NOW_LABEL, DEFAULT_VIEW_ALL_LABEL, parseTrustPoints, trustPointsText, viewAllLabelOf } from "@/lib/shop-copy";
import { DEFAULT_THEME, normalizeHex, PRESET_DEFAULTS, radiusPx, THEME_FONTS, THEME_PRESETS, THEME_RADII, themeWarnings, type ThemeSettings } from "@/lib/theme";
import { BadgeListSection, ProductKindsSection } from "./CatalogSettings";
import { ColorField, Field, ImageField, linesOf, Section, Toggle } from "./settings-fields";
import { ThemePreview } from "./ThemePreview";
import { adminBtn, adminInput } from "./ui";

/** 화면에 보이는 묶음. 하나가 설정 구역(DB 의 최상위 키) 하나 또는 여러 개에 걸친다 */
export type SettingsSection =
  | "basic"
  | "shipping"
  | "signupPoints"
  | "reviewPoints"
  | "pointLimit"
  | "reviews"
  | "pay"
  | "checkout"
  | "media"
  | "sns"
  | "company"
  | "lookbook"
  | "badges"
  | "productKinds"
  | "branding"
  | "theme"
  | "seo"
  | "integrations"
  | "legacy";

/** 화면 묶음 → 저장할 설정 구역 */
const KEYS: Record<SettingsSection, SettingsKey[]> = {
  basic: ["shopName", "announcement", "marquee", "display"],
  shipping: ["shipping"],
  signupPoints: ["points"],
  reviewPoints: ["points"],
  pointLimit: ["points"],
  reviews: ["reviews"],
  pay: ["pay"],
  checkout: ["checkout", "claims"],
  media: ["media"],
  sns: ["sns"],
  company: ["company"],
  lookbook: ["lookbook"],
  badges: ["badges"],
  productKinds: ["productKinds"],
  branding: ["branding"],
  theme: ["theme"],
  seo: ["seo"],
  integrations: ["integrations"],
  legacy: ["legacy"],
};
const ALL = Object.keys(KEYS) as SettingsSection[];

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const digits = (v: string) => Math.max(0, Number(v.replace(/\D/g, "")) || 0);

const THEME_COLORS: { key: keyof ThemeSettings & ("brand" | "brandSoft" | "brandBright" | "logo" | "ink" | "sub" | "line" | "sale"); label: string; hint: string }[] = [
  { key: "brand", label: "대표 색", hint: "버튼·강조 글자·링크" },
  { key: "brandSoft", label: "연한 대표 색", hint: "강조 상자 바탕" },
  { key: "brandBright", label: "밝은 대표 색", hint: "어두운 바탕 위 강조" },
  { key: "logo", label: "로고 글자 색", hint: "글자 로고일 때" },
  { key: "ink", label: "본문 글자 색", hint: "제목·본문" },
  { key: "sub", label: "보조 글자 색", hint: "설명·날짜" },
  { key: "line", label: "구분선 색", hint: "테두리·칸 사이 선" },
  { key: "sale", label: "할인 색", hint: "할인율·할인가" },
];
const PRESETS: Record<(typeof THEME_PRESETS)[number], { label: string; desc: string }> = {
  editorial: { label: "에디토리얼", desc: "각진 모서리와 굵은 대문자 제목. 사진이 돋보이는 잡지 같은 느낌" },
  soft: { label: "소프트", desc: "둥근 모서리와 차분한 제목. 편안하고 친근한 느낌" },
};
const FONT_LABEL: Record<(typeof THEME_FONTS)[number], string> = { suit: "SUIT", pretendard: "Pretendard", "noto-sans-kr": "Noto Sans KR", system: "기기 기본 글꼴 (가장 빠름)" };
const RADIUS_LABEL: Record<(typeof THEME_RADII)[number], string> = { none: "각지게", sm: "살짝 둥글게", md: "둥글게", lg: "많이 둥글게" };

type Props = {
  initial: ShopSettings;
  /** 구역별 마지막 저장 시각 (다른 창과 겹쳤는지 확인용) */
  revs: SettingsRevs;
  /** 저장된 값이 맞지 않아 기본값으로 보여 주고 있는 구역 */
  broken?: SettingsKey[];
  canEdit: boolean;
  carriers?: string[];
  /** 주면 그 묶음만 보여 준다 (메뉴별 화면) */
  only?: SettingsSection[];
  /** 결제 연동 상태 (결제수단 묶음의 안내에 쓴다) */
  payInfo?: PayInfo;
};

export type PayInfo = {
  /** 선택 결제 어댑터가 서버 환경변수로 켜져 있는지 (꺼져 있으면 그 항목을 보이지 않는다) */
  gate: boolean;
  /** 토스페이먼츠 시크릿 키가 있는지 (값은 화면으로 내려오지 않는다) */
  tossSecret: boolean;
  /** 클라이언트 키가 서버 환경변수에 있는지 (설정 칸이 비어도 된다) */
  tossEnvClientKey: boolean;
};
const NO_PAY_INFO: PayInfo = { gate: false, tossSecret: false, tossEnvClientKey: false };

/** 쇼핑몰 설정 폼. 저장은 바꾼 구역만 보낸다 (다른 화면이 저장한 구역을 덮어쓰지 않는다) */
export function SettingsForm({ initial, revs: initialRevs, broken: initialBroken = [], canEdit, carriers = [], only, payInfo = NO_PAY_INFO }: Props) {
  const shown = only ?? ALL;
  const show = (k: SettingsSection) => shown.includes(k);
  const router = useRouter();
  const [s, setS] = useState(initial);
  /** 마지막으로 저장된(서버와 같은) 값 */
  const [saved, setSaved] = useState(initial);
  const [revs, setRevs] = useState(initialRevs);
  const [broken, setBroken] = useState<SettingsKey[]>(initialBroken);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [conflict, setConflict] = useState<SettingsKey[] | null>(null);
  const [accountsText, setAccountsText] = useState(initial.pay.bankAccounts.join("\n"));
  const [marqueeText, setMarqueeText] = useState(initial.marquee.join("\n"));
  const [trustText, setTrustText] = useState(trustPointsText(initial.branding.trustPoints));

  const keys = useMemo(() => [...new Set(shown.flatMap((k) => KEYS[k]))], [shown]);
  // 바꾼 구역 + 저장된 값이 깨져 있는 구역 (깨진 구역은 지금 보이는 값으로 다시 저장해 고친다)
  const pending = keys.filter((k) => !same(s[k], saved[k]) || broken.includes(k));
  const dirty = keys.some((k) => !same(s[k], saved[k]));

  // 저장하지 않고 창을 닫거나 새로 고칠 때 한 번 묻는다
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const put = <K extends SettingsKey>(k: K, v: ShopSettings[K]) => setS((p) => ({ ...p, [k]: v }));
  const merge = <K extends "shipping" | "points" | "pay" | "sns" | "company" | "lookbook" | "branding" | "theme" | "seo" | "integrations" | "checkout" | "claims" | "media" | "legacy" | "display">(k: K, v: Partial<ShopSettings[K]>) =>
    setS((p) => ({ ...p, [k]: { ...p[k], ...v } }));

  const brokenNote = (section: SettingsSection) =>
    KEYS[section].some((k) => broken.includes(k)) ? (
      <p role="status" className="border-b border-[#f1dfb5] bg-[#fff9e9] px-5 py-2.5 text-[12px] leading-5 text-[#8a5a00]">
        저장돼 있던 값을 읽을 수 없어 기본값으로 보여 드리고 있습니다. 내용을 확인하고 <b>저장</b>을 누르면 이 값으로 다시 저장됩니다.
      </p>
    ) : undefined;

  async function send(force: boolean) {
    setBusy(true);
    setMsg(null);
    try {
      const sections = Object.fromEntries(pending.map((k) => [k, s[k]]));
      const base = Object.fromEntries(pending.map((k) => [k, revs[k] ?? ""]));
      const res = await api<{ settings: ShopSettings; revs: SettingsRevs; changed: SettingsKey[] }>("/api/admin/settings", { method: "PATCH", body: { sections, base, force } });
      // 내가 보낸 구역만 기준 값으로 삼는다 (다른 묶음에서 고치던 값은 그대로 둔다)
      setSaved((p) => ({ ...p, ...Object.fromEntries(res.changed.map((k) => [k, res.settings[k]])) }));
      setS((p) => ({ ...p, ...Object.fromEntries(res.changed.map((k) => [k, res.settings[k]])) }));
      setRevs(res.revs);
      setBroken((b) => b.filter((k) => !res.changed.includes(k)));
      setConflict(null);
      if (res.changed.includes("pay")) setAccountsText(res.settings.pay.bankAccounts.join("\n"));
      if (res.changed.includes("marquee")) setMarqueeText(res.settings.marquee.join("\n"));
      if (res.changed.includes("branding")) setTrustText(trustPointsText(res.settings.branding.trustPoints));
      setMsg({ ok: true, text: "저장했습니다. 쇼핑몰 화면에 바로 반영됩니다." });
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError && err.code === "SETTINGS_CONFLICT") {
        const list = (err.details as { sections?: SettingsKey[] } | undefined)?.sections;
        setConflict(Array.isArray(list) && list.length ? list : pending);
      } else {
        setMsg({ ok: false, text: err instanceof ApiError ? err.message : "저장하지 못했습니다. 잠시 뒤 다시 시도해 주세요." });
      }
    } finally {
      setBusy(false);
    }
  }

  function save(e: FormEvent) {
    e.preventDefault();
    if (!pending.length) {
      setMsg({ ok: true, text: "바뀐 내용이 없습니다." });
      return;
    }
    void send(false);
  }

  /** 겹친 구역을 서버의 최신 값으로 바꾼다 (그 구역에서 내가 고친 내용은 버린다) */
  async function reload() {
    setBusy(true);
    setMsg(null);
    try {
      const res = await api<{ settings: ShopSettings; revs: SettingsRevs; broken: SettingsKey[] }>("/api/admin/settings");
      const mine = conflict ?? [];
      const fresh = Object.fromEntries(mine.map((k) => [k, res.settings[k]]));
      setS((p) => ({ ...p, ...fresh }));
      setSaved((p) => ({ ...p, ...fresh }));
      setRevs(res.revs);
      setBroken(res.broken);
      if (mine.includes("pay")) setAccountsText(res.settings.pay.bankAccounts.join("\n"));
      if (mine.includes("marquee")) setMarqueeText(res.settings.marquee.join("\n"));
      if (mine.includes("branding")) setTrustText(trustPointsText(res.settings.branding.trustPoints));
      setConflict(null);
      setMsg({ ok: true, text: "최신 값을 불러왔습니다. 확인하고 다시 저장해 주세요." });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof ApiError ? err.message : "불러오지 못했습니다." });
    } finally {
      setBusy(false);
    }
  }

  const ship = s.shipping;
  const pt = s.points;
  const pay = s.pay;
  const theme = s.theme;
  // 선택 결제 어댑터 항목은 서버에서 켠 상점에만 보인다
  const showGate = payInfo.gate;
  const tossKeyTyped = pay.tossClientKey.trim();
  const tossReady = (!!tossKeyTyped || payInfo.tossEnvClientKey) && payInfo.tossSecret;
  const noPay = !pay.bank && !pay.card && !pay.demoMode && !(showGate && (pay.cardSimple || pay.cardManual));
  const warnings = themeWarnings(theme);
  const brandHex = normalizeHex(theme.brand);
  const tones = brandHex ? brandTones(brandHex) : null;

  return (
    <form onSubmit={save} className="space-y-5 pb-20">
      <fieldset disabled={!canEdit || busy} className="min-w-0 space-y-5">
        {show("basic") && (
          <Section title="기본 정보" notice={brokenNote("basic")}>
            <Field label="쇼핑몰 이름" hint="브라우저 탭 제목, 메일, 하단 저작권 표시에 쓰입니다." required>
              <input value={s.shopName} onChange={(e) => put("shopName", e.target.value)} maxLength={40} required className={adminInput} />
            </Field>
            <Field label="상단 공지 문구" hint="비워 두면 상단 공지 띠를 숨깁니다.">
              <input value={s.announcement} onChange={(e) => put("announcement", e.target.value)} maxLength={120} className={adminInput} />
            </Field>
            <Field
              wide
              label="메인 배너 아래 흐르는 문구"
              hint="한 줄에 하나씩 적으면 적은 순서대로 옆으로 흐릅니다 (최대 12개, 하나에 40자). 모두 지우면 띠를 숨깁니다."
            >
              <textarea
                value={marqueeText}
                onChange={(e) => {
                  setMarqueeText(e.target.value);
                  put("marquee", linesOf(e.target.value));
                }}
                rows={4}
                placeholder={"NEW ARRIVALS\n5만원 이상 무료배송\n오늘 출발"}
                className={`${adminInput} h-auto py-2 leading-5`}
              />
            </Field>
            <div className="md:col-span-2">
              <Toggle
                checked={s.display.listPriceStrike}
                onChange={(v) => merge("display", { listPriceStrike: v })}
                label="정가 취소선 표시"
                hint="켜 두면 할인 상품에 정가(취소선)와 할인율을 함께 보여 줍니다. 끄면 고객 화면에는 판매가만 보입니다."
              />
            </div>
          </Section>
        )}

        {show("company") && (
          <Section title="사업자 정보" desc="전자상거래법에 따라 쇼핑몰 하단과 메일 아래에 표시해야 하는 정보입니다." notice={brokenNote("company")}>
            <Field label="상호">
              <input value={s.company.name} onChange={(e) => merge("company", { name: e.target.value })} maxLength={60} autoComplete="organization" className={adminInput} />
            </Field>
            <Field label="대표자">
              <input value={s.company.ceo} onChange={(e) => merge("company", { ceo: e.target.value })} maxLength={30} className={adminInput} />
            </Field>
            <Field label="사업자등록번호">
              <input value={s.company.bizNo} onChange={(e) => merge("company", { bizNo: e.target.value })} maxLength={20} inputMode="numeric" placeholder="000-00-00000" className={adminInput} />
            </Field>
            <Field label="통신판매업 신고번호">
              <input value={s.company.mailOrderNo} onChange={(e) => merge("company", { mailOrderNo: e.target.value })} maxLength={40} placeholder="제0000-지역-0000호" className={adminInput} />
            </Field>
            <Field label="사업장 주소" wide>
              <input value={s.company.address} onChange={(e) => merge("company", { address: e.target.value })} maxLength={120} className={adminInput} />
            </Field>
            <Field label="고객센터 전화">
              <input type="tel" value={s.company.tel} onChange={(e) => merge("company", { tel: e.target.value })} maxLength={30} className={adminInput} />
            </Field>
            <Field label="고객센터 이메일">
              <input type="email" value={s.company.email} onChange={(e) => merge("company", { email: e.target.value.trim() })} maxLength={100} className={adminInput} />
            </Field>
            <Field label="운영 시간" wide>
              <textarea
                value={s.company.hours}
                onChange={(e) => merge("company", { hours: e.target.value })}
                maxLength={120}
                rows={2}
                placeholder={"평일 10:00–17:00 (점심 12:00–13:00)\n주말·공휴일 휴무"}
                className={`${adminInput} h-auto py-2 leading-5`}
              />
            </Field>
            <Field label="개인정보 보호책임자" hint="예: 홍길동 (privacy@example.com)" wide>
              <input value={s.company.privacyOfficer} onChange={(e) => merge("company", { privacyOfficer: e.target.value })} maxLength={60} className={adminInput} />
            </Field>
            <Field label="구매안전서비스 안내 문구" hint="가입한 구매안전서비스(에스크로)의 안내 문구를 그대로 적으세요. 비워 두면 하단에 나오지 않습니다." wide>
              <input value={s.company.escrowText} onChange={(e) => merge("company", { escrowText: e.target.value })} maxLength={120} className={adminInput} />
            </Field>
            <Field label="구매안전서비스 확인 주소" hint="가입 사실을 확인할 수 있는 주소가 있으면 넣으세요 (https:// 로 시작). 문구 옆에 '가입 사실 확인' 링크로 보입니다." wide>
              <input type="url" value={s.company.escrowUrl} onChange={(e) => merge("company", { escrowUrl: e.target.value.trim() })} maxLength={200} placeholder="https://" spellCheck={false} className={adminInput} />
            </Field>
          </Section>
        )}

        {show("lookbook") && (
          <Section title="메인 갤러리 제목" desc="메인 화면 갤러리(룩북) 구역의 제목과 설명입니다. 사진과 카드 문구는 [배너 관리]에서 등록합니다." notice={brokenNote("lookbook")}>
            <Field label="제목" required>
              <input value={s.lookbook.title} onChange={(e) => merge("lookbook", { title: e.target.value })} maxLength={40} required className={adminInput} />
            </Field>
            <Field label="설명" hint="비우면 제목만 보입니다.">
              <input value={s.lookbook.subtitle} onChange={(e) => merge("lookbook", { subtitle: e.target.value })} maxLength={80} className={adminInput} />
            </Field>
          </Section>
        )}

        {show("shipping") && (
          <Section title="배송비" desc="바꾼 금액은 저장 이후 주문부터 적용됩니다. 이미 받은 주문의 환불 계산은 주문 당시 기준을 따릅니다." notice={brokenNote("shipping")}>
            <Field label="기본 배송비 (원)">
              <input inputMode="numeric" value={ship.baseFee} onChange={(e) => merge("shipping", { baseFee: digits(e.target.value) })} className={adminInput} />
            </Field>
            <Field label="무료배송 기준 (원 이상)" hint="0 이면 모든 주문 무료배송">
              <input inputMode="numeric" value={ship.freeThreshold} onChange={(e) => merge("shipping", { freeThreshold: digits(e.target.value) })} className={adminInput} />
            </Field>
            <Field label="반품 배송비 (원, 편도)" hint="고객 사유로 반품할 때 받는 금액입니다. 교환·환불 안내에 표시됩니다.">
              <input inputMode="numeric" value={ship.returnFee} onChange={(e) => merge("shipping", { returnFee: digits(e.target.value) })} className={adminInput} />
            </Field>
            <Field label="기본 택배사" hint="주문 관리에서 송장을 입력할 때 미리 골라 둡니다.">
              <select value={ship.defaultCarrier} onChange={(e) => merge("shipping", { defaultCarrier: e.target.value })} className={adminInput}>
                {!carriers.includes(ship.defaultCarrier) && <option>{ship.defaultCarrier}</option>}
                {carriers.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </Field>
            <Field label="자동 배송완료 (일)" hint="송장을 넣고 이 날수가 지나면 배송중 → 배송완료로 바뀝니다.">
              <input inputMode="numeric" value={ship.autoCompleteDays} onChange={(e) => merge("shipping", { autoCompleteDays: digits(e.target.value) })} className={adminInput} />
            </Field>
            <p className="self-end rounded-lg bg-[#f8f8fa] px-3 py-2.5 text-[12px] leading-5 text-sub">
              {ship.baseFee === 0 || ship.freeThreshold === 0 ? "모든 주문이 무료배송입니다." : `${won(ship.freeThreshold)} 미만 주문에 배송비 ${won(ship.baseFee)}이 붙습니다.`}
            </p>
          </Section>
        )}

        {show("signupPoints") && (
          <Section
            title="적립금"
            desc="적립금은 회원만 받고 쓸 수 있습니다 (1원 = 1포인트). 후기 적립금은 [후기 적립금], 사용 조건은 [적립금 사용 한도]에서 정합니다."
            notice={brokenNote("signupPoints")}
          >
            <Field label="회원가입 적립금 (원)" hint="0 이면 주지 않습니다.">
              <input inputMode="numeric" value={pt.signupBonus} onChange={(e) => merge("points", { signupBonus: digits(e.target.value) })} className={adminInput} />
            </Field>
          </Section>
        )}

        {show("reviewPoints") && (
          <Section title="후기 적립금" desc="고객이 구매 후기를 썼을 때 주는 적립금입니다. 이전 쇼핑몰에서 가져온 후기에는 주지 않습니다." notice={brokenNote("reviewPoints")}>
            <Field label="글 후기 적립금 (원)" hint="후기를 승인(노출)할 때 줍니다. 같은 회원·같은 상품은 한 번. 0 이면 주지 않습니다.">
              <input inputMode="numeric" value={pt.reviewBonus} onChange={(e) => merge("points", { reviewBonus: digits(e.target.value) })} className={adminInput} />
            </Field>
            <Field label="사진 후기 적립금 (원)" hint="사진이 한 장 이상 있는 후기.">
              <input inputMode="numeric" value={pt.reviewPhotoBonus} onChange={(e) => merge("points", { reviewPhotoBonus: digits(e.target.value) })} className={adminInput} />
            </Field>
          </Section>
        )}

        {show("pointLimit") && (
          <Section title="적립금 사용 한도" desc="주문서에서 적립금을 얼마까지 쓸 수 있는지 정합니다. 모든 상품에 같은 한도가 적용됩니다." notice={brokenNote("pointLimit")}>
            <Field label="사용 가능 최소 보유 적립금 (원)" hint="모은 적립금이 이 금액 이상일 때부터 주문에 쓸 수 있습니다.">
              <input inputMode="numeric" value={pt.minUse} onChange={(e) => merge("points", { minUse: digits(e.target.value) })} className={adminInput} />
            </Field>
            <Field label="사용 가능 최소 상품 금액 (원)" hint="쿠폰 적용 후 상품 금액이 이 이상인 주문에만 쓸 수 있습니다. 0 이면 제한 없음.">
              <input inputMode="numeric" value={pt.minOrder} onChange={(e) => merge("points", { minOrder: digits(e.target.value) })} className={adminInput} />
            </Field>
            <Field label="한 주문 최대 사용 (원)" hint="0 이면 제한 없음.">
              <input inputMode="numeric" value={pt.maxUse} onChange={(e) => merge("points", { maxUse: digits(e.target.value) })} className={adminInput} />
            </Field>
            <Field label="사용 단위">
              <select value={pt.unit} onChange={(e) => merge("points", { unit: Number(e.target.value) as ShopSettings["points"]["unit"] })} className={adminInput}>
                {[1, 10, 100, 1000].map((u) => (
                  <option key={u} value={u}>
                    {u.toLocaleString()}원 단위
                  </option>
                ))}
              </select>
            </Field>
            <Field label="적립금 유효기간 (일)" hint="0이면 소멸하지 않습니다. 바꾼 뒤에 쌓이는 적립금부터 적용됩니다.">
              <input inputMode="numeric" value={pt.expireDays} onChange={(e) => merge("points", { expireDays: Math.min(3650, digits(e.target.value)) })} className={adminInput} />
            </Field>
          </Section>
        )}

        {show("reviews") && (
          <Section title="후기" desc="고객은 배송 완료된 주문 상품마다 후기를 하나 쓸 수 있습니다." notice={brokenNote("reviews")}>
            <div className="md:col-span-2">
              <Toggle
                checked={s.reviews.approval}
                onChange={(v) => put("reviews", { approval: v })}
                label="승인 후 공개"
                hint="켜면 [구매 후기]에서 승인해야 후기가 보이고 적립금이 나갑니다. 끄면 쓰는 즉시 보이고 적립됩니다."
              />
            </div>
          </Section>
        )}

        {show("pay") && (
          <Section title="결제수단" desc="주문서에 나오는 결제수단입니다." notice={brokenNote("pay")}>
            <div className="space-y-4 md:col-span-2">
              <Toggle
                checked={pay.bank}
                onChange={(v) => merge("pay", { bank: v })}
                label="무통장입금"
                hint="고객이 아래 계좌로 직접 입금하고, 관리자가 [입금 전] 주문에서 입금을 확인합니다."
              />
              <Toggle
                checked={pay.card}
                onChange={(v) => merge("pay", { card: v })}
                label="카드결제 (토스페이먼츠)"
                hint="토스페이먼츠 결제창으로 카드·간편결제를 받습니다. 클라이언트 키와 시크릿 키가 모두 있어야 주문서에 나옵니다."
              />
              {pay.card && !pay.demoMode && !tossReady && (
                <p role="status" className="rounded-lg bg-[#fff9e9] px-3 py-2.5 text-[12px] leading-5 text-[#8a5a00]">
                  {payInfo.tossSecret ? "클라이언트 키가 없어" : "시크릿 키가 없어"} 아직 주문서에 카드결제가 나오지 않습니다.{" "}
                  {payInfo.tossSecret ? "아래 칸에 클라이언트 키를 넣고 저장해 주세요." : (
                    <>
                      시크릿 키는{" "}
                      <a href="/admin/settings/integrations#pay-keys" className="font-semibold underline underline-offset-2">
                        외부 서비스 연결
                      </a>
                      에서 넣습니다.
                    </>
                  )}
                </p>
              )}
              {pay.card && !pay.demoMode && tossReady && tossKeyTyped.startsWith("test_") && (
                <p role="status" className="rounded-lg bg-[#fff9e9] px-3 py-2.5 text-[12px] leading-5 text-[#8a5a00]">
                  테스트 키로 연결돼 있습니다. 결제창은 열리지만 실제 결제는 이루어지지 않습니다. 고객에게 열기 전에 라이브 키로 바꿔 주세요.
                </p>
              )}
              {showGate && (
                <>
                  <Toggle checked={pay.cardSimple} onChange={(v) => merge("pay", { cardSimple: v })} label="카드결제 (간편 인증)" hint="서버에 결제대행 정보가 설정돼 있을 때만 실제로 결제를 받습니다." />
                  <Toggle checked={pay.cardManual} onChange={(v) => merge("pay", { cardManual: v })} label="카드결제 (결제 링크)" />
                </>
              )}
              <Toggle
                checked={pay.demoMode}
                onChange={(v) => merge("pay", { demoMode: v })}
                label="데모 결제 (연습용)"
                hint="카드결제를 실제 승인 없이 연습용 결제창으로 처리합니다. 키 없이도 주문 → 결제 → 환불 흐름을 끝까지 해 볼 수 있습니다. 고객에게 열기 전에 반드시 꺼 주세요."
              />
              {pay.demoMode && (
                <p role="status" className="rounded-lg bg-[#fff9e9] px-3 py-2.5 text-[12px] leading-5 text-[#8a5a00]">
                  데모 결제가 켜져 있습니다. 켜져 있는 동안 카드결제는 모두 연습용으로 처리되며, 이 상태로 들어온 주문은 돈을 받지 않은 주문입니다.
                </p>
              )}
              {noPay && (
                <p role="status" className="rounded-lg bg-[#fff0f0] px-3 py-2.5 text-[12px] leading-5 text-[#b4232a]">
                  켜진 결제수단이 없어 고객이 주문을 마칠 수 없습니다. 카드결제를 연결하거나, 입금 계좌를 적고 무통장입금을 켜 주세요.
                </p>
              )}
            </div>
            <Field
              label="토스페이먼츠 클라이언트 키"
              hint="토스페이먼츠 개발자센터의 'API 개별 연동 키' 가운데 클라이언트 키입니다 (test_ck_ 또는 live_ck_ 로 시작). 브라우저에 공개되는 값이라 여기에 넣고, 시크릿 키는 외부 서비스 연결 화면에 따로 넣습니다."
              wide
            >
              <input
                value={pay.tossClientKey}
                onChange={(e) => merge("pay", { tossClientKey: e.target.value.trim() })}
                maxLength={200}
                spellCheck={false}
                autoComplete="off"
                placeholder={payInfo.tossEnvClientKey ? "서버 환경변수의 키를 쓰는 중 (여기에 넣으면 이 값이 먼저입니다)" : "test_ck_…"}
                className={`${adminInput} font-mono`}
              />
            </Field>
            <Field label="입금 계좌 (한 줄에 하나)" hint="예: 국민은행 123-45-678901 홍길동. 여러 개면 고객이 주문서에서 고릅니다. 무통장입금을 켜려면 하나 이상 필요합니다." wide>
              <textarea
                value={accountsText}
                onChange={(e) => {
                  setAccountsText(e.target.value);
                  merge("pay", { bankAccounts: linesOf(e.target.value) });
                }}
                rows={3}
                placeholder="은행 계좌번호 예금주"
                className={`${adminInput} h-auto py-2 leading-5`}
              />
            </Field>
            <Field label="입금 기한 (시간)" hint="주문 뒤 이 시간 안에 입금하지 않으면 자동으로 취소되고 재고가 풀립니다. 1~168시간.">
              <input inputMode="numeric" value={pay.bankDeadlineHours} onChange={(e) => merge("pay", { bankDeadlineHours: digits(e.target.value) })} className={adminInput} />
            </Field>
            {(pay.card || showGate || pay.demoMode) && (
              <Field label="카드 결제 대기 (분)" hint="결제창을 열고 이 시간 안에 결제하지 않으면 주문을 자동으로 취소합니다. 5분 이상.">
                <input inputMode="numeric" value={pay.cardHoldMinutes} onChange={(e) => merge("pay", { cardHoldMinutes: digits(e.target.value) })} className={adminInput} />
              </Field>
            )}
          </Section>
        )}

        {show("checkout") && (
          <Section title="주문서" notice={brokenNote("checkout")}>
            <Field label="비회원 주문" hint="회원만 받으면 적립금·쿠폰 관리가 쉽지만 처음 온 고객의 주문이 줄 수 있습니다.">
              <select value={s.checkout.guestOrder} onChange={(e) => merge("checkout", { guestOrder: e.target.value as ShopSettings["checkout"]["guestOrder"] })} className={adminInput}>
                <option value="login_first">로그인 화면을 먼저 보여 주고, 비회원 주문도 받기</option>
                <option value="allow">바로 주문서로 (비회원 주문 받기)</option>
                <option value="members_only">회원만 주문</option>
              </select>
            </Field>
            <Field label="개인통관고유부호 칸" hint="해외에서 직접 배송하는 상품을 팔 때만 켭니다.">
              <select value={s.checkout.customsCode} onChange={(e) => merge("checkout", { customsCode: e.target.value as ShopSettings["checkout"]["customsCode"] })} className={adminInput}>
                <option value="off">받지 않음</option>
                <option value="optional">선택 입력</option>
                <option value="required">필수 입력</option>
              </select>
            </Field>
            <div className="md:col-span-2">
              <Toggle
                checked={s.checkout.customerOptionChange}
                onChange={(v) => merge("checkout", { customerOptionChange: v })}
                label="고객이 직접 옵션 변경"
                hint="켜면 고객이 주문 상세에서 배송 전(주문·입금) 상품을 같은 가격의 다른 옵션으로 직접 바꿀 수 있습니다. 꺼 두면 옵션·상품 교환은 고객센터로 문의받아 관리자가 처리합니다."
              />
            </div>
            <div className="md:col-span-2">
              <Toggle
                checked={s.claims.enabled}
                onChange={(v) => merge("claims", { enabled: v })}
                label="고객 취소·반품·교환 신청 받기"
                hint="켜면 고객이 주문 상세에서 결제한 상품의 취소, 받은 상품의 반품·교환을 신청할 수 있습니다. 신청은 주문 메뉴의 '취소·반품 신청'에서 승인·거절합니다. 끄면 고객센터 문의 안내만 보입니다."
              />
            </div>
            <Field label="반품·교환 신청 기간 (일)" hint="배송 완료 뒤 이 기간 안에만 반품·교환을 신청할 수 있습니다. 1~60일.">
              <input inputMode="numeric" value={s.claims.returnDays} onChange={(e) => merge("claims", { returnDays: digits(e.target.value) })} className={adminInput} />
            </Field>
          </Section>
        )}

        {show("media") && (
          <Section title="이미지 변환" desc="관리자 화면에서 올리는 사진에 적용됩니다. 이미 올린 사진은 바뀌지 않습니다." notice={brokenNote("media")}>
            <Field label="움직이는 사진 (GIF)" hint="WebP 로 바꾸면 용량이 크게 줄어 화면이 빨리 뜹니다. 색이나 움직임이 달라 보일 때만 원본 그대로를 고르세요.">
              <select value={s.media.animatedMode} onChange={(e) => merge("media", { animatedMode: e.target.value as ShopSettings["media"]["animatedMode"] })} className={adminInput}>
                <option value="webp">움직이는 WebP 로 변환 (권장)</option>
                <option value="original">올린 파일 그대로</option>
              </select>
            </Field>
            <Field label="사진 품질" hint="60~100. 높을수록 선명하지만 용량이 커집니다. 처음 값은 90입니다.">
              <input
                inputMode="numeric"
                value={s.media.stillQuality}
                onChange={(e) => merge("media", { stillQuality: digits(e.target.value) })}
                // 범위를 벗어난 값은 칸을 떠날 때 맞춘다 (서버도 60~100 만 받는다)
                onBlur={() => merge("media", { stillQuality: Math.min(100, Math.max(60, s.media.stillQuality || 90)) })}
                maxLength={3}
                className={adminInput}
              />
            </Field>
          </Section>
        )}

        {show("sns") && (
          <Section title="상담·SNS 버튼" desc="쇼핑몰 화면 오른쪽 아래에 떠 있는 버튼입니다. 비워 두면 그 버튼을 숨깁니다." notice={brokenNote("sns")}>
            <Field label="카카오톡 채널 주소" hint="예: https://pf.kakao.com/_xxxxx/chat" wide>
              <input type="url" value={s.sns.kakaoUrl} onChange={(e) => merge("sns", { kakaoUrl: e.target.value.trim() })} maxLength={200} placeholder="https://pf.kakao.com/..." className={adminInput} />
            </Field>
            <Field label="인스타그램 주소" hint="예: https://www.instagram.com/내계정" wide>
              <input type="url" value={s.sns.instagramUrl} onChange={(e) => merge("sns", { instagramUrl: e.target.value.trim() })} maxLength={200} placeholder="https://www.instagram.com/..." className={adminInput} />
            </Field>
          </Section>
        )}

        {show("branding") && (
          <Section title="로고·소개" desc="로고 이미지를 올리지 않으면 쇼핑몰 이름을 글자 로고로 보여 줍니다." notice={brokenNote("branding")}>
            <ImageField label="로고 (밝은 배경용)" value={s.branding.logoUrl} onChange={(v) => merge("branding", { logoUrl: v })} hint="배경이 투명한 PNG 를 권합니다. 가로로 긴 모양이 잘 어울립니다." disabled={!canEdit} />
            <ImageField label="로고 (어두운 배경용)" value={s.branding.logoDarkUrl} onChange={(v) => merge("branding", { logoDarkUrl: v })} hint="상단·하단 바탕이 어두울 때 씁니다. 없으면 흰 글자 로고가 나옵니다." dark disabled={!canEdit} />
            <Field label="글자 로고 문구" hint="비우면 쇼핑몰 이름을 씁니다.">
              <input value={s.branding.logoText} onChange={(e) => merge("branding", { logoText: e.target.value })} maxLength={40} placeholder={s.shopName} className={adminInput} />
            </Field>
            <Field label="글자 로고 모양">
              <select value={s.branding.logoFont} onChange={(e) => merge("branding", { logoFont: e.target.value as ShopSettings["branding"]["logoFont"] })} className={adminInput}>
                <option value="sans">고딕 (굵고 또렷하게)</option>
                <option value="serif">명조 (우아하게)</option>
              </select>
            </Field>
            <Field label="한 줄 소개" hint="하단(푸터)에 보이는 쇼핑몰 소개입니다." wide>
              <input value={s.branding.tagline} onChange={(e) => merge("branding", { tagline: e.target.value })} maxLength={120} className={adminInput} />
            </Field>
            <Field label="답변 머리말" hint="후기·문의 답변 앞에 붙는 이름입니다. 비우면 '판매자 답변'.">
              <input value={s.branding.replyLabel} onChange={(e) => merge("branding", { replyLabel: e.target.value })} maxLength={20} placeholder="판매자 답변" className={adminInput} />
            </Field>
            <Field label="메인 배너 이동 문구" hint="메인 큰 배너의 글자 아래에 붙는 문구입니다.">
              <input value={s.branding.shopNowLabel} onChange={(e) => merge("branding", { shopNowLabel: e.target.value })} maxLength={20} placeholder={DEFAULT_SHOP_NOW_LABEL} className={adminInput} />
            </Field>
            <Field label="전체 보기 문구" hint="메인 구역 제목 아래의 이동 문구입니다.">
              <input value={s.branding.viewAllLabel} onChange={(e) => merge("branding", { viewAllLabel: e.target.value })} maxLength={20} placeholder={DEFAULT_VIEW_ALL_LABEL} className={adminInput} />
            </Field>
            <Field
              wide
              label="상품 상세 구매 안내"
              hint="상품 상세의 구매 버튼 근처에 보이는 안내입니다. 한 줄에 하나씩, '제목 | 설명' 으로 적습니다 (최대 4줄, 설명은 생략 가능). 실제로 지킬 수 있는 내용만 적어 주세요. 비우면 보이지 않습니다."
            >
              <textarea
                value={trustText}
                onChange={(e) => {
                  setTrustText(e.target.value);
                  merge("branding", { trustPoints: parseTrustPoints(e.target.value) });
                }}
                rows={4}
                placeholder={"오후 2시 전 주문 당일 출고 | 주말·공휴일 제외\n5만원 이상 무료배송\n수령 후 7일 이내 교환·반품"}
                className={`${adminInput} h-auto py-2 leading-5`}
              />
            </Field>
            <ImageField label="파비콘 (브라우저 탭 아이콘)" value={s.branding.faviconUrl} onChange={(v) => merge("branding", { faviconUrl: v })} hint="정사각형 이미지 (권장 512×512). 올리지 않으면 대표 색 바탕에 쇼핑몰 이름 첫 글자로 만듭니다." disabled={!canEdit} />
            <ImageField label="공유 이미지" value={s.branding.ogImageUrl} onChange={(v) => merge("branding", { ogImageUrl: v })} hint="카카오톡·SNS 에 주소를 붙였을 때 보이는 이미지 (권장 1200×630). 올리지 않으면 로고(또는 쇼핑몰 이름)와 한 줄 소개로 만듭니다." disabled={!canEdit} />
          </Section>
        )}

        {show("theme") && (
          <Section title="색·글꼴·모양" desc="쇼핑몰 화면의 색과 모양입니다. 미리 보기로 확인한 뒤 저장하면 다시 배포하지 않아도 바로 바뀝니다." notice={brokenNote("theme")}>
            <div className="md:col-span-2">
              <ThemePreview
                theme={theme}
                logoText={s.branding.logoText.trim() || s.shopName}
                logoFont={s.branding.logoFont}
                logoUrl={s.branding.logoUrl}
                logoDarkUrl={s.branding.logoDarkUrl}
                tagline={s.branding.tagline}
                viewAllLabel={viewAllLabelOf(s.branding)}
              />
              {warnings.length > 0 && (
                <ul role="status" className="mt-3 space-y-1 rounded-lg bg-[#fff9e9] px-3 py-2.5 text-[12px] leading-5 text-[#8a5a00]">
                  {warnings.map((w) => (
                    <li key={w.key}>{w.message}</li>
                  ))}
                </ul>
              )}
            </div>

            <fieldset className="min-w-0 md:col-span-2">
              <legend className="mb-1.5 text-[13px] font-semibold text-ink">화면 모양</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                {THEME_PRESETS.map((p) => {
                  const on = theme.preset === p;
                  return (
                    <label
                      key={p}
                      className={`flex cursor-pointer items-start gap-3 rounded-lg border px-3.5 py-3 transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink has-[:disabled]:cursor-not-allowed ${on ? "border-ink bg-[#f8f8fa]" : "border-line bg-white hover:border-[#bbb]"}`}
                    >
                      <input
                        type="radio"
                        name="theme-preset"
                        value={p}
                        checked={on}
                        onChange={() => merge("theme", { preset: p, ...PRESET_DEFAULTS[p] })}
                        className="mt-1 h-4 w-4 shrink-0 accent-ink"
                      />
                      <span aria-hidden className="mt-0.5 grid h-10 w-10 shrink-0 place-items-center border border-line bg-white" style={{ borderRadius: p === "soft" ? 10 : 0 }}>
                        <span className={`text-[13px] text-ink ${p === "soft" ? "font-bold" : "font-extrabold uppercase tracking-[0.08em]"}`}>Aa</span>
                      </span>
                      <span className="min-w-0">
                        <span className="block text-[13px] font-bold text-ink">{PRESETS[p].label}</span>
                        <span className="mt-0.5 block text-[12px] leading-5 text-sub">{PRESETS[p].desc}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
              <p className="mt-1.5 text-[12px] leading-5 text-sub">모양을 고르면 어울리는 모서리·글꼴·상단·하단 바탕이 함께 맞춰집니다. 색은 그대로 두며, 아래에서 하나씩 다시 바꿀 수 있습니다.</p>
            </fieldset>

            <div className="grid gap-3 sm:grid-cols-2 md:col-span-2">
              {THEME_COLORS.map((c) => (
                <div key={c.key} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-lg border border-line px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-semibold text-ink">{c.label}</p>
                    <p className="truncate text-[12px] text-sub">{c.hint}</p>
                  </div>
                  <ColorField label={c.label} value={theme[c.key]} onChange={(v) => merge("theme", { [c.key]: v })} />
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 md:col-span-2">
              <button
                type="button"
                disabled={!tones || (tones.brandSoft === normalizeHex(theme.brandSoft) && tones.brandBright === normalizeHex(theme.brandBright))}
                onClick={() => tones && merge("theme", tones)}
                className={adminBtn.small}
              >
                대표 색에 맞춰 연한 색·밝은 색 만들기
              </button>
              <span className="text-[12px] text-sub">대표 색만 고르고 누르면 어울리는 두 색을 계산해 넣습니다.</span>
            </div>

            <Field label="글꼴" hint="미리 보기에 바로 적용됩니다. 기기 기본 글꼴은 따로 내려받지 않아 가장 빨리 뜹니다.">
              <select value={theme.font} onChange={(e) => merge("theme", { font: e.target.value as ThemeSettings["font"] })} className={adminInput}>
                {THEME_FONTS.map((f) => (
                  <option key={f} value={f}>
                    {FONT_LABEL[f]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="모서리" hint="버튼·입력칸·상자의 모서리입니다. 동그란 아이콘은 그대로 둡니다.">
              <select value={theme.radius} onChange={(e) => merge("theme", { radius: e.target.value as ThemeSettings["radius"] })} className={adminInput}>
                {THEME_RADII.map((r) => (
                  <option key={r} value={r}>
                    {RADIUS_LABEL[r]} ({radiusPx(r)}px)
                  </option>
                ))}
              </select>
            </Field>
            <Field label="상단(헤더) 바탕" hint="어둡게 하면 어두운 배경용 로고를 씁니다. 없으면 흰 글자 로고가 나옵니다.">
              <select value={theme.headerStyle} onChange={(e) => merge("theme", { headerStyle: e.target.value as ThemeSettings["headerStyle"] })} className={adminInput}>
                <option value="light">밝게</option>
                <option value="dark">어둡게</option>
              </select>
            </Field>
            <Field label="하단(푸터) 바탕" hint="밝게 하면 밝은 배경용 로고를 씁니다.">
              <select value={theme.footerStyle} onChange={(e) => merge("theme", { footerStyle: e.target.value as ThemeSettings["footerStyle"] })} className={adminInput}>
                <option value="light">밝게</option>
                <option value="dark">어둡게</option>
              </select>
            </Field>
            <div className="md:col-span-2">
              <button type="button" disabled={same(theme, DEFAULT_THEME)} onClick={() => put("theme", DEFAULT_THEME)} className={adminBtn.small}>
                색·글꼴·모양을 처음 값으로
              </button>
            </div>
          </Section>
        )}

        {/* 상품 배지 · 상품 종류 목록 (칸은 CatalogSettings.tsx) */}
        {show("badges") && (
          <BadgeListSection
            value={s.badges}
            onChange={(v) => put("badges", v)}
            lockedIds={saved.badges.map((b) => b.id)}
            brand={normalizeHex(theme.brand) ?? DEFAULT_THEME.brand}
            notice={brokenNote("badges")}
          />
        )}
        {show("productKinds") && (
          <ProductKindsSection value={s.productKinds} onChange={(v) => put("productKinds", v)} lockedIds={saved.productKinds.map((k) => k.id)} notice={brokenNote("productKinds")} />
        )}

        {show("seo") && (
          <Section title="검색 노출" desc="네이버·구글 검색 결과와 브라우저 탭에 보이는 정보입니다." notice={brokenNote("seo")}>
            <Field label="사이트 제목" hint="비우면 쇼핑몰 이름을 씁니다." wide>
              <input value={s.seo.title} onChange={(e) => merge("seo", { title: e.target.value })} maxLength={60} placeholder={s.shopName} className={adminInput} />
            </Field>
            <Field label="사이트 설명" hint={`검색 결과 제목 아래에 보이는 한두 문장입니다. ${s.seo.description.length}/160자`} wide>
              <textarea value={s.seo.description} onChange={(e) => merge("seo", { description: e.target.value })} maxLength={160} rows={2} className={`${adminInput} h-auto py-2 leading-5`} />
            </Field>
            <div className="md:col-span-2">
              <Toggle
                checked={s.seo.noindex}
                onChange={(v) => merge("seo", { noindex: v })}
                label="검색엔진에 노출하지 않기"
                hint="오픈 준비 중일 때 켜 두세요. 오픈한 뒤에는 꺼야 검색 결과에 나옵니다."
              />
            </div>
            <Field label="네이버 서치어드바이저 소유 확인 값" hint="소유 확인 메타 태그의 content 값만 붙여 넣으세요.">
              <input value={s.seo.naverVerify} onChange={(e) => merge("seo", { naverVerify: e.target.value.trim() })} maxLength={80} spellCheck={false} className={`${adminInput} font-mono`} />
            </Field>
            <Field label="구글 서치 콘솔 소유 확인 값" hint="HTML 태그 방식의 content 값만 붙여 넣으세요.">
              <input value={s.seo.googleVerify} onChange={(e) => merge("seo", { googleVerify: e.target.value.trim() })} maxLength={80} spellCheck={false} className={`${adminInput} font-mono`} />
            </Field>
          </Section>
        )}

        {show("integrations") && (
          <Section title="방문 분석·광고" desc="각 서비스에서 받은 ID 만 넣으면 쇼핑몰 화면에 자동으로 연결됩니다. 관리자로 로그인한 브라우저의 방문은 세지 않습니다." notice={brokenNote("integrations")}>
            <Field label="메타(페이스북·인스타그램) 픽셀 ID" hint="숫자로 된 ID 입니다. 이벤트 관리자 > 데이터 소스에서 확인합니다.">
              <input value={s.integrations.metaPixelId} onChange={(e) => merge("integrations", { metaPixelId: e.target.value.trim() })} maxLength={20} inputMode="numeric" spellCheck={false} className={`${adminInput} font-mono`} />
            </Field>
            <Field label="구글 애널리틱스 측정 ID" hint="G- 로 시작합니다. 관리 > 데이터 스트림에서 확인합니다.">
              <input value={s.integrations.gaId} onChange={(e) => merge("integrations", { gaId: e.target.value.trim() })} maxLength={20} placeholder="G-XXXXXXXXXX" spellCheck={false} className={`${adminInput} font-mono`} />
            </Field>
            <Field label="네이버 애널리틱스 ID" hint="사이트 등록 뒤 받는 발급 ID 입니다.">
              <input value={s.integrations.naverAnalyticsId} onChange={(e) => merge("integrations", { naverAnalyticsId: e.target.value.trim() })} maxLength={40} spellCheck={false} className={`${adminInput} font-mono`} />
            </Field>
            <div className="md:col-span-2">
              <Toggle
                checked={s.integrations.consentFirst}
                onChange={(v) => merge("integrations", { consentFirst: v })}
                label="방문자 동의 뒤에만 추적 스크립트 실행"
                hint="켜면 쇼핑몰 화면 아래에 동의 띠가 나오고, 방문자가 동의하기 전에는 위 측정 도구를 불러오지 않습니다. 거절한 방문자는 세지 않습니다."
              />
            </div>
          </Section>
        )}

        {show("legacy") && (
          <Section
            title="이전 쇼핑몰 주소 연결"
            desc="다른 쇼핑몰에서 상품을 옮겨 왔을 때, 예전 상품 주소로 들어온 고객을 새 상품 화면으로 보냅니다. 옮겨 온 적이 없으면 비워 두세요."
            notice={brokenNote("legacy")}
          >
            <Field label="이전 쇼핑몰 구분 값" hint="상품을 가져올 때 붙인 출처 이름입니다 (영문 소문자·숫자). 예전 주소를 /legacy/product?no=상품번호 로 연결하면 새 상품으로 이동합니다.">
              <input value={s.legacy.platform} onChange={(e) => merge("legacy", { platform: e.target.value.trim().toLowerCase() })} maxLength={20} spellCheck={false} autoCapitalize="off" className={`${adminInput} font-mono`} />
            </Field>
          </Section>
        )}
      </fieldset>

      {conflict && (
        <div role="alertdialog" aria-labelledby="settings-conflict-title" className="rounded-xl border border-[#f1dfb5] bg-[#fff9e9] px-5 py-4">
          <p id="settings-conflict-title" className="text-[13px] font-bold text-[#8a5a00]">
            다른 창(또는 다른 관리자)이 같은 설정을 먼저 저장했습니다.
          </p>
          <p className="mt-1 text-[12px] leading-5 text-[#8a5a00]">최신 값을 불러오면 이 화면에서 고친 내용 중 겹친 부분은 사라집니다. 내 값으로 저장하면 먼저 저장된 내용을 덮어씁니다.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => void reload()} className={adminBtn.outline}>
              최신 값 불러오기
            </button>
            <button type="button" disabled={busy} onClick={() => void send(true)} className={adminBtn.primary}>
              내 값으로 저장
            </button>
          </div>
        </div>
      )}

      {/* 긴 화면에서도 저장 버튼이 늘 보이게 아래에 붙여 둔다 */}
      <div className="sticky bottom-0 z-10 -mx-4 flex items-center justify-end gap-3 border-t border-line bg-white/95 px-4 py-3 backdrop-blur lg:-mx-10 lg:px-10">
        <p aria-live="polite" className={`min-w-0 flex-1 text-right text-[13px] ${msg ? (msg.ok ? "text-[#18794e]" : "text-[#d93036]") : "text-sub"}`}>
          {msg ? msg.text : dirty ? "저장하지 않은 변경이 있습니다." : ""}
        </p>
        {canEdit ? (
          <button disabled={busy} className={`${adminBtn.brand} shrink-0`}>
            {busy ? "저장 중…" : "저장"}
          </button>
        ) : (
          <span className="shrink-0 text-[13px] text-sub">설정은 대표 관리자만 바꿀 수 있습니다.</span>
        )}
      </div>
    </form>
  );
}
