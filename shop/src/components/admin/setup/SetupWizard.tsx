"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { LaunchChecklist } from "@/components/admin/LaunchChecklist";
import { ColorField, ImageField } from "@/components/admin/settings-fields";
import { adminBtn, adminInput } from "@/components/admin/ui";
import { api, ApiError } from "@/lib/client/api";
import { brandTones, contrastRatio, READABLE_CONTRAST } from "@/lib/color-contrast";
import { won } from "@/lib/format";
import type { LaunchCheck } from "@/lib/server/admin/launch-check";
import type { SettingsSection, ShopSettings } from "@/lib/server/settings";
import type { SetupStep } from "@/lib/setup-steps";
import { DEFAULT_THEME, normalizeHex } from "@/lib/theme";

/** 단계. account 는 관리자 계정이 없을 때만, 나머지는 대표로 로그인한 뒤 */
const STEPS = [
  { key: "account", label: "대표 계정", title: "대표 관리자 계정 만들기", desc: "쇼핑몰을 관리할 첫 계정입니다. 이 계정으로 직원 계정을 만들고 권한을 줄 수 있습니다." },
  { key: "shop", label: "쇼핑몰", title: "쇼핑몰 이름과 모습", desc: "이름과 대표 색만 정해도 쇼핑몰이 우리 가게답게 바뀝니다. 언제든 다시 바꿀 수 있습니다." },
  { key: "company", label: "사업자 정보", title: "사업자 정보", desc: "전자상거래법에 따라 쇼핑몰 하단에 표시하는 정보입니다. 고객에게 열기 전에는 모두 채워야 합니다." },
  { key: "shipping", label: "배송", title: "배송비", desc: "가장 많이 쓰는 방식 가운데 하나를 고르세요. 저장 이후 들어오는 주문부터 적용됩니다." },
  { key: "pay", label: "결제", title: "결제수단", desc: "입금 받을 계좌를 넣으면 바로 무통장입금 주문을 받을 수 있습니다." },
  { key: "catalog", label: "첫 상품", title: "분류를 만들고 첫 상품 올리기", desc: "상품은 분류 안에 담깁니다. 분류를 하나 만든 뒤 첫 상품을 등록해 보세요." },
] as const satisfies readonly { key: SetupStep; label: string; title: string; desc: string }[];
export type { SetupStep };
const SHOP_STEPS = STEPS.filter((s) => s.key !== "account").map((s) => s.key);

const BRAND_SWATCHES = [
  { hex: "#1a1a1a", name: "블랙" },
  { hex: "#1f5c43", name: "포레스트" },
  { hex: "#1d4ed8", name: "블루" },
  { hex: "#6d28d9", name: "바이올렛" },
  { hex: "#be185d", name: "로즈" },
  { hex: "#c2410c", name: "테라코타" },
  { hex: "#92400e", name: "브라운" },
  { hex: "#0f766e", name: "틸" },
];

const BANKS = ["국민은행", "신한은행", "우리은행", "하나은행", "농협은행", "기업은행", "카카오뱅크", "토스뱅크", "케이뱅크", "새마을금고", "우체국", "수협은행", "부산은행", "대구은행", "경남은행", "광주은행", "전북은행", "제주은행", "SC제일은행", "신협"];

const label = "mb-1.5 block text-[13px] font-semibold text-ink";
const hint = "mt-1 block text-[12px] leading-5 text-sub";
const input = `${adminInput} h-11 text-[14px]`;
const digits = (v: string) => Math.max(0, Number(v.replace(/\D/g, "")) || 0);

type Account = { bank: string; number: string; holder: string };
/** 저장된 계좌 한 줄("은행 계좌번호 예금주")을 세 칸으로 나눈다. 나눌 수 없으면 계좌번호 칸에 통째로 */
const parseAccount = (line: string): Account => {
  const parts = line.trim().split(/\s+/);
  if (parts.length >= 3) return { bank: parts[0], number: parts.slice(1, -1).join(" "), holder: parts[parts.length - 1] };
  return { bank: "", number: line.trim(), holder: "" };
};
const accountLine = (a: Account) => [a.bank, a.number, a.holder].map((v) => v.trim()).filter(Boolean).join(" ");

type Category = { id: string; name: string };

type Props =
  | { mode: "account"; tokenMode: "required" | "missing" | "open"; minPassword: number }
  | {
      mode: "shop";
      adminName: string;
      initial: ShopSettings;
      defaultShopName: string;
      carriers: string[];
      categories: Category[];
      productCount: number;
      initialStep: SetupStep;
    };

export function SetupWizard(props: Props) {
  const [step, setStep] = useState<SetupStep>(props.mode === "account" ? "account" : props.initialStep === "account" ? "shop" : props.initialStep);
  const heading = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);

  // 단계를 옮기면 주소에 남기고(새로 고쳐도 그 단계), 제목으로 초점을 옮긴다 (화면낭독기·키보드 사용자가 바뀐 화면을 알게)
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (props.mode === "shop") window.history.replaceState(null, "", `/admin/setup?step=${step}`);
    window.scrollTo({ top: 0 });
    heading.current?.focus();
  }, [step, props.mode]);

  const index = STEPS.findIndex((s) => s.key === step);
  const meta = STEPS[index];
  const go = (dir: 1 | -1) => {
    const i = SHOP_STEPS.indexOf(step as (typeof SHOP_STEPS)[number]);
    const next = SHOP_STEPS[i + dir];
    if (next) setStep(next);
  };

  return (
    <div className="mx-auto w-full max-w-[680px] px-4 pt-6 pb-10 sm:pt-10">
      <header className="mb-5">
        <p className="text-[12px] font-bold tracking-widest text-sub">쇼핑몰 시작하기</p>
        {/* 좁은 화면: '2 / 6 쇼핑몰' 한 줄 + 진행 막대. 넓은 화면: 단계 이름을 모두 보여 준다 */}
        <ol className="mt-3 hidden gap-1.5 sm:flex" aria-label="설치 단계">
          {STEPS.map((s, i) => {
            const state = i < index ? "done" : i === index ? "now" : "todo";
            const reachable = props.mode === "shop" && s.key !== "account" && state !== "now";
            const body = (
              <>
                <span
                  aria-hidden
                  className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-[11px] font-bold ${
                    state === "done" ? "bg-ink text-white" : state === "now" ? "bg-brand text-on-brand" : "bg-[#e9e9ec] text-sub"
                  }`}
                >
                  {state === "done" ? "✓" : i + 1}
                </span>
                <span className={`truncate text-[12px] ${state === "now" ? "font-bold text-ink" : "text-sub"}`}>{s.label}</span>
              </>
            );
            return (
              <li key={s.key} aria-current={state === "now" ? "step" : undefined} className="min-w-0 flex-1">
                {reachable ? (
                  <button type="button" onClick={() => setStep(s.key)} className="flex w-full min-w-0 items-center gap-1.5 rounded-lg py-1 text-left hover:bg-white">
                    {body}
                    <span className="sr-only">{state === "done" ? " (지나온 단계로 가기)" : " (이 단계로 건너뛰기)"}</span>
                  </button>
                ) : (
                  <span className="flex min-w-0 items-center gap-1.5 py-1">{body}</span>
                )}
              </li>
            );
          })}
        </ol>
        <div className="mt-3 sm:hidden">
          <p className="text-[12px] text-sub">
            <b className="text-ink">{index + 1}</b> / {STEPS.length} 단계 · {meta.label}
          </p>
        </div>
        <div role="progressbar" aria-label="설치 진행" aria-valuemin={1} aria-valuemax={STEPS.length} aria-valuenow={index + 1} className="mt-2 h-1 overflow-hidden rounded-full bg-[#e9e9ec]">
          <div className="h-full rounded-full bg-brand transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${((index + 1) / STEPS.length) * 100}%` }} />
        </div>
      </header>

      <div className="rounded-2xl border border-line bg-white shadow-[0_8px_30px_rgba(0,0,0,0.04)]">
        <div className="border-b border-line px-5 py-5 sm:px-7">
          <h1 ref={heading} tabIndex={-1} className="text-[19px] font-bold tracking-tight text-ink outline-none">
            {meta.title}
          </h1>
          <p className="mt-1 text-[13px] leading-5 text-sub">{meta.desc}</p>
        </div>
        {props.mode === "account" ? (
          <AccountStep tokenMode={props.tokenMode} minPassword={props.minPassword} />
        ) : (
          <ShopSteps {...props} step={step} onNext={() => go(1)} onPrev={() => go(-1)} />
        )}
      </div>

      {props.mode === "shop" && step !== "catalog" && (
        <p className="mt-4 text-center text-[12px] text-sub">
          지금 다 채우지 않아도 됩니다.{" "}
          <Link href="/admin" className="font-semibold text-ink underline underline-offset-2">
            관리자 홈으로 가기
          </Link>
        </p>
      )}
    </div>
  );
}

const Alert = ({ children }: { children: ReactNode }) => (
  <p role="alert" className="rounded-lg bg-[#fff0f0] px-3 py-2.5 text-[13px] leading-5 text-[#d93036]">
    {children}
  </p>
);
const Note = ({ children }: { children: ReactNode }) => <p className="rounded-lg bg-[#f4f4f6] px-3 py-2.5 text-[12px] leading-5 text-sub">{children}</p>;
const Warn = ({ children }: { children: ReactNode }) => (
  <p role="status" className="rounded-lg bg-[#fff9e9] px-3 py-2.5 text-[12px] leading-5 text-[#8a5a00]">
    {children}
  </p>
);

/** 단계 아래 버튼 줄. 좁은 화면에서는 화면 아래에 붙는다 */
function Actions({ busy, onPrev, onSkip, submitLabel = "저장하고 다음" }: { busy: boolean; onPrev?: () => void; onSkip?: () => void; submitLabel?: string }) {
  return (
    <div className="sticky bottom-0 z-10 flex items-center gap-2 rounded-b-2xl border-t border-line bg-white/95 px-5 py-3.5 backdrop-blur sm:px-7">
      {onPrev && (
        <button type="button" onClick={onPrev} disabled={busy} className={`${adminBtn.outline} h-11`}>
          이전
        </button>
      )}
      <span className="flex-1" />
      {onSkip && (
        <button type="button" onClick={onSkip} disabled={busy} className="h-11 rounded-lg px-3 text-[13px] font-semibold text-sub hover:text-ink disabled:text-[#c8c8c8]">
          나중에 하기
        </button>
      )}
      <button type="submit" disabled={busy} className={`${adminBtn.brand} h-11 min-w-[120px] text-[14px]`}>
        {busy ? "저장 중…" : submitLabel}
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- 1. 대표 계정

function AccountStep({ tokenMode, minPassword }: { tokenMode: "required" | "missing" | "open"; minPassword: number }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  const router = useRouter();

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const password = String(f.get("password") ?? "");
    if (password !== f.get("password2")) return setError("비밀번호가 서로 다릅니다. 다시 확인해 주세요.");
    setBusy(true);
    setError(null);
    try {
      await api("/api/admin/setup", {
        body: { email: String(f.get("email") ?? "").trim(), name: String(f.get("name") ?? "").trim(), password, token: String(f.get("token") ?? "").trim() || undefined },
      });
      // 로그인 쿠키가 생겼으니 화면을 새로 받아 다음 단계(쇼핑몰 정보)로 간다
      router.replace("/admin/setup?step=shop");
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError && err.code === "SETUP_DONE") {
        router.replace("/admin/login");
        return;
      }
      setError(err instanceof ApiError ? err.message : "계정을 만들지 못했습니다. 잠시 뒤 다시 시도해 주세요.");
      setBusy(false);
    }
  }

  if (tokenMode === "missing") {
    return (
      <div className="space-y-3 px-5 py-6 sm:px-7">
        <Alert>서버에 설치 확인 값(SETUP_TOKEN)이 없어 설치를 시작할 수 없습니다.</Alert>
        <div className="text-[13px] leading-6 text-ink">
          <p>새로 연 쇼핑몰에 다른 사람이 먼저 들어와 대표 계정을 만들지 못하도록, 설치 확인 값을 아는 사람만 계정을 만들 수 있습니다.</p>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-sub">
            <li>
              호스팅 서비스의 환경변수 설정에 <code className="rounded bg-[#f4f4f5] px-1 font-mono text-[12px] text-ink">SETUP_TOKEN</code> 을 추가합니다 (16자 이상 아무 글자).
            </li>
            <li>다시 배포한 뒤 이 화면을 새로 고칩니다.</li>
            <li>같은 값을 이 화면에 입력해 대표 계정을 만듭니다.</li>
          </ol>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={submit}>
      <div className="space-y-4 px-5 py-6 sm:px-7">
        {tokenMode === "required" && (
          <div>
            <label htmlFor="setup-token" className={label}>
              설치 확인 값
            </label>
            <input id="setup-token" name="token" type="password" autoComplete="off" required maxLength={200} aria-describedby="setup-token-hint" className={`${input} font-mono`} />
            <span id="setup-token-hint" className={hint}>
              서버 환경변수 SETUP_TOKEN 에 넣어 둔 값입니다. 쇼핑몰을 설치한 사람만 계정을 만들 수 있게 확인합니다.
            </span>
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="setup-name" className={label}>
              이름
            </label>
            <input id="setup-name" name="name" autoComplete="name" required maxLength={40} className={input} />
          </div>
          <div>
            <label htmlFor="setup-email" className={label}>
              이메일 (로그인 아이디)
            </label>
            <input id="setup-email" name="email" type="email" autoComplete="username" required maxLength={200} aria-describedby="setup-email-hint" className={input} />
          </div>
        </div>
        <span id="setup-email-hint" className="-mt-2 block text-[12px] leading-5 text-sub">
          비밀번호를 잊었을 때 이 주소로 재설정 링크를 보냅니다. 실제로 받는 주소를 넣어 주세요.
        </span>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="setup-password" className={label}>
              비밀번호 ({minPassword}자 이상)
            </label>
            <input id="setup-password" name="password" type={show ? "text" : "password"} autoComplete="new-password" required minLength={minPassword} maxLength={200} className={input} />
          </div>
          <div>
            <label htmlFor="setup-password2" className={label}>
              비밀번호 확인
            </label>
            <input id="setup-password2" name="password2" type={show ? "text" : "password"} autoComplete="new-password" required maxLength={200} className={input} />
          </div>
        </div>
        <label className="flex items-center gap-2 text-[13px] text-sub">
          <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} className="h-4 w-4 accent-brand" /> 비밀번호 보기
        </label>
        {error && <Alert>{error}</Alert>}
      </div>
      <Actions busy={busy} submitLabel="계정 만들고 시작" />
    </form>
  );
}

// ---------------------------------------------------------------- 2~6. 쇼핑몰 설정

type ShopProps = Extract<Props, { mode: "shop" }> & { step: SetupStep; onNext: () => void; onPrev: () => void };

function ShopSteps({ initial, defaultShopName, carriers, categories: initialCategories, productCount, adminName, step, onNext, onPrev }: ShopProps) {
  const [s, setS] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** 이 단계의 구역만 저장한다. 설치 중에는 다른 창과 겹칠 일이 드물어 내 값으로 덮어쓴다 */
  async function save(keys: SettingsSection[], next: ShopSettings) {
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ settings: ShopSettings }>("/api/admin/settings", { method: "PATCH", body: { sections: Object.fromEntries(keys.map((k) => [k, next[k]])), force: true } });
      setS(res.settings);
      onNext();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "저장하지 못했습니다. 잠시 뒤 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  }
  const skip = () => {
    setError(null);
    onNext();
  };
  const common = { s, busy, error, save, skip, onPrev };

  if (step === "shop") return <ShopStep {...common} defaultShopName={defaultShopName} adminName={adminName} />;
  if (step === "company") return <CompanyStep {...common} />;
  if (step === "shipping") return <ShippingStep {...common} carriers={carriers} />;
  if (step === "pay") return <PayStep {...common} />;
  return <CatalogStep initialCategories={initialCategories} productCount={productCount} onPrev={onPrev} />;
}

type StepProps = {
  s: ShopSettings;
  busy: boolean;
  error: string | null;
  save: (keys: SettingsSection[], next: ShopSettings) => Promise<void>;
  skip: () => void;
  onPrev: () => void;
};

function ShopStep({ s, busy, error, save, skip, defaultShopName, adminName }: StepProps & { defaultShopName: string; adminName: string }) {
  // 처음 값("내 쇼핑몰" 같은 자리표시 이름)은 빈칸으로 보여 직접 적게 한다
  const [name, setName] = useState(s.shopName === defaultShopName ? "" : s.shopName);
  const [logoUrl, setLogoUrl] = useState(s.branding.logoUrl);
  const [brand, setBrand] = useState(s.theme.brand);
  const [tagline, setTagline] = useState(s.branding.tagline);
  const hex = normalizeHex(brand);
  const contrast = hex ? contrastRatio(hex, "#ffffff") : null;
  const shown = name.trim() || "쇼핑몰 이름";

  function submit(e: FormEvent) {
    e.preventDefault();
    const color = hex ?? s.theme.brand;
    const colorChanged = color !== s.theme.brand;
    const next: ShopSettings = {
      ...s,
      shopName: name.trim(),
      branding: { ...s.branding, logoUrl, tagline: tagline.trim() },
      // 대표 색을 바꾸면 연한 색·밝은 색도 거기에 맞춰 만든다 (디자인 화면에서 따로 고칠 수 있다)
      theme: colorChanged ? { ...s.theme, brand: color, ...brandTones(color) } : s.theme,
    };
    void save(["shopName", "branding", "theme"], next);
  }

  return (
    <form onSubmit={submit}>
      <div className="space-y-5 px-5 py-6 sm:px-7">
        <p className="text-[13px] text-sub">{adminName}님, 환영합니다. 몇 가지만 정하면 쇼핑몰을 열 준비가 됩니다.</p>
        <div>
          <label htmlFor="setup-shop-name" className={label}>
            쇼핑몰 이름
          </label>
          <input id="setup-shop-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={40} placeholder="예: 오늘의 옷장" className={input} />
          <span className={hint}>브라우저 탭 제목, 메일, 쇼핑몰 하단에 쓰입니다.</span>
        </div>
        <ImageField label="로고 이미지 (선택)" value={logoUrl} onChange={setLogoUrl} hint="배경이 투명한 PNG 를 권합니다. 올리지 않으면 쇼핑몰 이름이 글자 로고로 보입니다." disabled={busy} />
        <fieldset>
          <legend className={label}>대표 색</legend>
          <div className="flex flex-wrap gap-2">
            {BRAND_SWATCHES.map((c) => {
              const on = hex === c.hex;
              return (
                <button
                  key={c.hex}
                  type="button"
                  onClick={() => setBrand(c.hex)}
                  aria-pressed={on}
                  aria-label={`${c.name} ${c.hex}`}
                  title={c.name}
                  className={`grid h-10 w-10 place-items-center rounded-full border-2 transition-transform hover:scale-105 motion-reduce:transition-none ${on ? "border-ink" : "border-transparent"}`}
                >
                  <span className="h-7 w-7 rounded-full border border-black/10" style={{ background: c.hex }} />
                </button>
              );
            })}
          </div>
          <div className="mt-3">
            <ColorField label="대표 색" text="직접 고르기" value={brand} onChange={setBrand} />
          </div>
          <span className={hint}>버튼, 강조 글자, 메일의 버튼 색으로 쓰입니다.</span>
        </fieldset>
        <div>
          <p className="mb-2 text-[12px] font-semibold text-sub">미리 보기</p>
          <div className="overflow-hidden rounded-xl border border-line" aria-hidden>
            <div className="flex items-center justify-between border-b border-line bg-white px-4 py-3">
              {logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={logoUrl} alt="" className="max-h-7 w-auto max-w-[140px] object-contain" />
              ) : (
                <span className="truncate text-[16px] font-extrabold" style={{ color: s.theme.logo }}>
                  {shown}
                </span>
              )}
              <span className="shrink-0 text-[11px] text-sub">장바구니 · 로그인</span>
            </div>
            <div className="flex flex-wrap items-center gap-3 bg-[#fafafa] px-4 py-4">
              <span className="rounded-lg px-4 py-2.5 text-[13px] font-bold text-white" style={{ background: hex ?? DEFAULT_THEME.brand }}>
                구매하기
              </span>
              <span className="rounded-lg px-3 py-2 text-[12px] font-semibold" style={{ background: brandTones(hex ?? DEFAULT_THEME.brand).brandSoft, color: hex ?? DEFAULT_THEME.brand }}>
                신규 회원 혜택
              </span>
              <span className="text-[13px] font-bold" style={{ color: hex ?? DEFAULT_THEME.brand }}>
                더 보기 →
              </span>
            </div>
          </div>
          {contrast !== null && contrast < READABLE_CONTRAST && (
            <div className="mt-2">
              <Warn>색이 밝아 버튼의 흰 글자가 잘 보이지 않습니다. 조금 더 어두운 색을 권합니다.</Warn>
            </div>
          )}
          {hex === null && (
            <div className="mt-2">
              <Warn>색 코드는 #1a2b3c 처럼 # 뒤에 6자리로 적어 주세요. 이대로 저장하면 지금 색을 그대로 둡니다.</Warn>
            </div>
          )}
        </div>
        <div>
          <label htmlFor="setup-tagline" className={label}>
            한 줄 소개 (선택)
          </label>
          <input id="setup-tagline" value={tagline} onChange={(e) => setTagline(e.target.value)} maxLength={120} placeholder="예: 매일 입기 좋은 옷을 고릅니다" className={input} />
          <span className={hint}>쇼핑몰 하단에 보입니다.</span>
        </div>
        {error && <Alert>{error}</Alert>}
      </div>
      <Actions busy={busy} onSkip={s.shopName !== defaultShopName ? skip : undefined} />
    </form>
  );
}

function CompanyStep({ s, busy, error, save, skip, onPrev }: StepProps) {
  const [c, setC] = useState(s.company);
  const set = (k: keyof ShopSettings["company"], v: string) => setC((p) => ({ ...p, [k]: v }));
  const text = (id: string, k: keyof ShopSettings["company"], lab: string, opts: { max: number; placeholder?: string; type?: string; inputMode?: "numeric" | "tel" | "email"; autoComplete?: string } = { max: 60 }) => (
    <div>
      <label htmlFor={id} className={label}>
        {lab}
      </label>
      <input id={id} type={opts.type} inputMode={opts.inputMode} autoComplete={opts.autoComplete} value={c[k]} onChange={(e) => set(k, e.target.value)} maxLength={opts.max} placeholder={opts.placeholder} className={input} />
    </div>
  );
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void save(["company"], { ...s, company: { ...c, email: c.email.trim() } });
      }}
    >
      <div className="space-y-4 px-5 py-6 sm:px-7">
        <div className="grid gap-4 sm:grid-cols-2">
          {text("setup-co-name", "name", "상호", { max: 60, autoComplete: "organization" })}
          {text("setup-co-ceo", "ceo", "대표자", { max: 30 })}
          {text("setup-co-biz", "bizNo", "사업자등록번호", { max: 20, placeholder: "000-00-00000", inputMode: "numeric" })}
          {text("setup-co-mail-order", "mailOrderNo", "통신판매업 신고번호", { max: 40, placeholder: "제0000-지역-0000호" })}
        </div>
        {text("setup-co-address", "address", "사업장 주소", { max: 120, autoComplete: "street-address" })}
        <div className="grid gap-4 sm:grid-cols-2">
          {text("setup-co-tel", "tel", "고객센터 전화", { max: 30, type: "tel", inputMode: "tel" })}
          {text("setup-co-email", "email", "고객센터 이메일", { max: 100, type: "email", inputMode: "email" })}
        </div>
        <div>
          <label htmlFor="setup-co-hours" className={label}>
            운영 시간
          </label>
          <textarea id="setup-co-hours" value={c.hours} onChange={(e) => set("hours", e.target.value)} maxLength={120} rows={2} placeholder={"평일 10:00–17:00 (점심 12:00–13:00)\n주말·공휴일 휴무"} className={`${adminInput} h-auto py-2.5 text-[14px] leading-5`} />
        </div>
        {text("setup-co-privacy", "privacyOfficer", "개인정보 보호책임자", { max: 60, placeholder: "예: 홍길동 (privacy@example.com)" })}
        <Note>통신판매업 신고번호가 아직 없다면 비워 두고 넘어가세요. 빠진 항목은 관리자 홈의 [오픈 전 점검]에 계속 보입니다.</Note>
        {error && <Alert>{error}</Alert>}
      </div>
      <Actions busy={busy} onPrev={onPrev} onSkip={skip} />
    </form>
  );
}

type ShipMode = "free" | "conditional";

function ShippingStep({ s, busy, error, save, skip, onPrev, carriers }: StepProps & { carriers: string[] }) {
  const init = s.shipping;
  // 한 번도 저장하지 않은 처음 상태(0원)는 가장 흔한 '조건부 무료배송'을 먼저 보여 준다
  const untouched = init.baseFee === 0 && init.freeThreshold === 0 && init.returnFee === 0;
  const [mode, setMode] = useState<ShipMode>(!untouched && (init.baseFee === 0 || init.freeThreshold === 0) ? "free" : "conditional");
  const [baseFee, setBaseFee] = useState(init.baseFee || 3000);
  const [freeThreshold, setFreeThreshold] = useState(init.freeThreshold || 50_000);
  const [returnFee, setReturnFee] = useState(init.returnFee || 3000);
  const [carrier, setCarrier] = useState(init.defaultCarrier);
  const options: { key: ShipMode; title: string; desc: string }[] = [
    { key: "conditional", title: "조건부 무료배송", desc: "일정 금액 이상 사면 무료, 아니면 배송비를 받습니다." },
    { key: "free", title: "무료배송", desc: "모든 주문에 배송비를 받지 않습니다." },
  ];
  const summary = mode === "free" ? "모든 주문이 무료배송입니다." : `${won(freeThreshold)} 미만 주문에 배송비 ${won(baseFee)}이 붙고, 그 이상은 무료배송입니다.`;

  function submit(e: FormEvent) {
    e.preventDefault();
    const shipping = mode === "free" ? { ...init, baseFee: 0, freeThreshold: 0, returnFee, defaultCarrier: carrier } : { ...init, baseFee, freeThreshold, returnFee, defaultCarrier: carrier };
    void save(["shipping"], { ...s, shipping });
  }

  return (
    <form onSubmit={submit}>
      <div className="space-y-5 px-5 py-6 sm:px-7">
        <fieldset>
          <legend className={label}>배송비 방식</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {options.map((o) => (
              <label
                key={o.key}
                className={`flex cursor-pointer flex-col rounded-xl border p-3.5 transition-colors focus-within:ring-2 focus-within:ring-ink/20 ${mode === o.key ? "border-ink bg-[#fafafa]" : "border-line hover:border-[#bbb]"}`}
              >
                <span className="flex items-center gap-2 text-[13px] font-bold text-ink">
                  <input type="radio" name="ship-mode" value={o.key} checked={mode === o.key} onChange={() => setMode(o.key)} className="h-4 w-4 accent-brand" />
                  {o.title}
                </span>
                <span className="mt-1 text-[12px] leading-5 text-sub">{o.desc}</span>
              </label>
            ))}
          </div>
        </fieldset>
        {mode !== "free" && (
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="setup-ship-fee" className={label}>
                배송비 (원)
              </label>
              <input id="setup-ship-fee" inputMode="numeric" value={baseFee} onChange={(e) => setBaseFee(Math.min(100_000, digits(e.target.value)))} className={input} />
            </div>
            <div>
              <label htmlFor="setup-ship-free" className={label}>
                무료배송 기준 (원 이상)
              </label>
              <input id="setup-ship-free" inputMode="numeric" value={freeThreshold} onChange={(e) => setFreeThreshold(Math.min(10_000_000, digits(e.target.value)))} className={input} />
            </div>
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="setup-ship-return" className={label}>
              반품 배송비 (원, 편도)
            </label>
            <input id="setup-ship-return" inputMode="numeric" value={returnFee} onChange={(e) => setReturnFee(Math.min(100_000, digits(e.target.value)))} aria-describedby="setup-ship-return-hint" className={input} />
            <span id="setup-ship-return-hint" className={hint}>
              고객 사유로 반품할 때 받는 금액입니다.
            </span>
          </div>
          <div>
            <label htmlFor="setup-ship-carrier" className={label}>
              주로 쓰는 택배사
            </label>
            <select id="setup-ship-carrier" value={carrier} onChange={(e) => setCarrier(e.target.value)} className={input}>
              {!carriers.includes(carrier) && <option>{carrier}</option>}
              {carriers.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </div>
        </div>
        <p role="status" className="rounded-lg bg-[#f4f4f6] px-3 py-2.5 text-[13px] leading-5 text-ink">
          {summary}
        </p>
        {mode !== "free" && (baseFee === 0 || freeThreshold === 0) && <Warn>배송비나 무료배송 기준이 0원이면 모든 주문이 무료배송으로 처리됩니다.</Warn>}
        <Note>제주·도서산간 추가 배송비는 나중에 [쇼핑몰 설정 &gt; 도서산간 배송비]에서 정할 수 있습니다.</Note>
        {error && <Alert>{error}</Alert>}
      </div>
      <Actions busy={busy} onPrev={onPrev} onSkip={skip} />
    </form>
  );
}

function PayStep({ s, busy, error, save, skip, onPrev }: StepProps) {
  const [accounts, setAccounts] = useState<Account[]>(() => (s.pay.bankAccounts.length ? s.pay.bankAccounts.map(parseAccount) : [{ bank: "", number: "", holder: "" }]));
  const [hours, setHours] = useState(s.pay.bankDeadlineHours);
  const [demo, setDemo] = useState(s.pay.demoMode);
  const [local, setLocal] = useState<string | null>(null);
  const setAcc = (i: number, k: keyof Account, v: string) => setAccounts((list) => list.map((a, j) => (j === i ? { ...a, [k]: v } : a)));
  const filled = accounts.filter((a) => a.number.trim());
  const cardOn = s.pay.card || s.pay.cardSimple || s.pay.cardManual;

  function submit(e: FormEvent) {
    e.preventDefault();
    const half = filled.find((a) => !a.bank.trim() || !a.holder.trim());
    if (half) return setLocal("계좌마다 은행과 예금주도 적어 주세요. 고객이 주문서에서 이 내용을 보고 입금합니다.");
    setLocal(null);
    const lines = filled.map(accountLine).filter((l) => l.length <= 80);
    void save(["pay"], { ...s, pay: { ...s.pay, bank: lines.length > 0, bankAccounts: lines, bankDeadlineHours: Math.min(168, Math.max(1, hours)), demoMode: demo } });
  }

  return (
    <form onSubmit={submit}>
      <div className="space-y-5 px-5 py-6 sm:px-7">
        <fieldset>
          <legend className={label}>무통장입금 계좌</legend>
          <ul className="space-y-2">
            {accounts.map((a, i) => (
              <li key={i} className="grid grid-cols-2 gap-2 rounded-xl border border-line p-3 sm:grid-cols-[150px_1fr_120px_auto] sm:items-center sm:border-0 sm:p-0">
                <div>
                  <label htmlFor={`setup-acc-bank-${i}`} className="sr-only">
                    {i + 1}번 계좌 은행
                  </label>
                  <input id={`setup-acc-bank-${i}`} list="setup-banks" value={a.bank} onChange={(e) => setAcc(i, "bank", e.target.value)} maxLength={20} placeholder="은행" className={input} />
                </div>
                <div className="order-3 col-span-2 sm:order-none sm:col-span-1">
                  <label htmlFor={`setup-acc-number-${i}`} className="sr-only">
                    {i + 1}번 계좌번호
                  </label>
                  <input id={`setup-acc-number-${i}`} value={a.number} onChange={(e) => setAcc(i, "number", e.target.value)} maxLength={40} inputMode="numeric" placeholder="계좌번호" className={`${input} font-mono`} />
                </div>
                <div>
                  <label htmlFor={`setup-acc-holder-${i}`} className="sr-only">
                    {i + 1}번 계좌 예금주
                  </label>
                  <input id={`setup-acc-holder-${i}`} value={a.holder} onChange={(e) => setAcc(i, "holder", e.target.value)} maxLength={20} placeholder="예금주" className={input} />
                </div>
                {accounts.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setAccounts((list) => list.filter((_, j) => j !== i))}
                    aria-label={`${i + 1}번 계좌 지우기`}
                    className="order-4 col-span-2 h-9 justify-self-end rounded-lg px-2 text-[12px] font-semibold text-sub hover:text-[#d93036] sm:order-none sm:col-span-1 sm:h-11"
                  >
                    지우기
                  </button>
                )}
              </li>
            ))}
          </ul>
          <datalist id="setup-banks">
            {BANKS.map((b) => (
              <option key={b} value={b} />
            ))}
          </datalist>
          {accounts.length < 5 && (
            <button type="button" onClick={() => setAccounts((list) => [...list, { bank: "", number: "", holder: "" }])} className={`${adminBtn.small} mt-2`}>
              + 계좌 추가
            </button>
          )}
          <span className={hint}>계좌를 넣으면 무통장입금이 켜집니다. 고객이 입금하면 관리자 화면의 [입금 전] 주문에서 입금을 확인해 주면 됩니다.</span>
        </fieldset>
        <div className="max-w-[240px]">
          <label htmlFor="setup-pay-hours" className={label}>
            입금 기한 (시간)
          </label>
          <input id="setup-pay-hours" inputMode="numeric" value={hours} onChange={(e) => setHours(Math.min(168, digits(e.target.value)))} aria-describedby="setup-pay-hours-hint" className={input} />
          <span id="setup-pay-hours-hint" className={hint}>
            이 시간 안에 입금하지 않으면 주문이 자동으로 취소됩니다.
          </span>
        </div>
        <div className={`rounded-xl border p-4 ${demo ? "border-[#f1dfb5] bg-[#fffdf5]" : "border-line"}`}>
          <label className="flex cursor-pointer items-start gap-2.5">
            <input type="checkbox" checked={demo} onChange={(e) => setDemo(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-brand" />
            <span>
              <span className="block text-[13px] font-bold text-ink">데모 결제 켜기 (연습용)</span>
              <span className="mt-0.5 block text-[12px] leading-5 text-sub">실제 결제 없이 결제된 것으로 처리해, 주문부터 배송까지 흐름을 미리 따라가 볼 수 있습니다.</span>
            </span>
          </label>
          {demo && <p className="mt-2 text-[12px] leading-5 font-semibold text-[#8a5a00]">고객에게 열기 전에 반드시 꺼야 합니다. 켜져 있는 동안 관리자 홈에 경고가 보입니다.</p>}
        </div>
        {filled.length === 0 && !demo && !cardOn && <Warn>결제수단 없이 넘어가면 고객이 주문을 마칠 수 없습니다. 계좌를 넣거나, 먼저 둘러보려면 데모 결제를 켜 주세요.</Warn>}
        <Note>카드결제는 토스페이먼츠와 계약한 뒤 [쇼핑몰 설정]에서 키를 넣어 연결합니다.</Note>
        {(local || error) && <Alert>{local ?? error}</Alert>}
      </div>
      <Actions busy={busy} onPrev={onPrev} onSkip={skip} />
    </form>
  );
}

/** 분류 이름에서 주소용 영문 이름을 만든다. 영문·숫자가 없으면 빈 문자열 (서버로 보내기 전에 임의 값을 붙인다) */
const slugOf = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 30)
    .replace(/-+$/, "");

function CatalogStep({ initialCategories, productCount, onPrev }: { initialCategories: Category[]; productCount: number; onPrev: () => void }) {
  const [categories, setCategories] = useState(initialCategories);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checks, setChecks] = useState<LaunchCheck[] | null>(null);
  const [checkError, setCheckError] = useState(false);
  const autoSlug = slugOf(name);

  // 마지막 단계에 오면 지금까지 채운 것과 남은 것을 보여 준다. 분류를 만들 때마다 다시 읽는다
  useEffect(() => {
    let alive = true;
    api<{ checks: LaunchCheck[] }>("/api/admin/launch-check")
      .then((r) => alive && (setChecks(r.checks), setCheckError(false)))
      .catch(() => alive && setCheckError(true));
    return () => {
      alive = false;
    };
  }, [categories.length]);

  async function add(e: FormEvent) {
    e.preventDefault();
    const n = name.trim();
    if (!n) return;
    setBusy(true);
    setError(null);
    try {
      // 한글 이름처럼 영문 주소를 만들 수 없으면 임의 값을 붙인다 (주소는 /category/<이 값>)
      const s = slugOf(slug) || autoSlug || `c-${Math.random().toString(36).slice(2, 8)}`;
      const res = await api<{ category: Category }>("/api/admin/categories", { body: { parentId: null, name: n, slug: s } });
      setCategories((list) => [...list, { id: res.category.id, name: res.category.name }]);
      setName("");
      setSlug("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "분류를 만들지 못했습니다. 잠시 뒤 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="space-y-6 px-5 py-6 sm:px-7">
        <section aria-labelledby="setup-cat-title">
          <h2 id="setup-cat-title" className="text-[14px] font-bold text-ink">
            1. 분류 만들기
          </h2>
          {categories.length > 0 ? (
            <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="만든 분류">
              {categories.map((c) => (
                <li key={c.id} className="rounded-full border border-line bg-[#fafafa] px-3 py-1 text-[13px] text-ink">
                  {c.name}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-[13px] text-sub">아직 분류가 없습니다. 예: 상의, 하의, 신발 / 원두, 드립백 / 스킨케어, 바디</p>
          )}
          <form onSubmit={add} className="mt-3 grid gap-2 sm:grid-cols-[1fr_180px_auto] sm:items-start">
            <div>
              <label htmlFor="setup-cat-name" className="sr-only">
                분류 이름
              </label>
              <input id="setup-cat-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={30} placeholder="분류 이름" className={input} />
            </div>
            <div>
              <label htmlFor="setup-cat-slug" className="sr-only">
                주소용 영문 이름 (선택)
              </label>
              <input
                id="setup-cat-slug"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                maxLength={30}
                placeholder={autoSlug || "영문 주소 (선택)"}
                autoCapitalize="off"
                spellCheck={false}
                aria-describedby="setup-cat-slug-hint"
                className={`${input} font-mono`}
              />
            </div>
            <button type="submit" disabled={busy || !name.trim()} className={`${adminBtn.primary} h-11`}>
              {busy ? "만드는 중…" : "분류 추가"}
            </button>
            <span id="setup-cat-slug-hint" className="text-[12px] leading-5 text-sub sm:col-span-3">
              영문 주소는 분류 화면 주소(/category/영문주소)에 쓰이고 만든 뒤에는 바꿀 수 없습니다. 비워 두면 자동으로 정합니다.
            </span>
          </form>
          {error && (
            <div className="mt-2">
              <Alert>{error}</Alert>
            </div>
          )}
        </section>

        <section aria-labelledby="setup-product-title">
          <h2 id="setup-product-title" className="text-[14px] font-bold text-ink">
            2. 첫 상품 올리기
          </h2>
          <p className="mt-1 text-[13px] text-sub">{productCount > 0 ? `판매 중인 상품이 ${productCount.toLocaleString()}개 있습니다.` : "상품 이름, 가격, 사진, 옵션(색상·사이즈 등)과 재고를 넣습니다."}</p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <Link href="/admin/products/new" className="rounded-xl border border-ink bg-ink px-4 py-3.5 text-white transition-colors hover:bg-black">
              <span className="block text-[14px] font-bold">상품 하나 등록하기 →</span>
              <span className="mt-0.5 block text-[12px] text-white/70">화면에서 직접 입력합니다</span>
            </Link>
            <Link href="/admin/products/import" className="rounded-xl border border-line px-4 py-3.5 text-ink transition-colors hover:border-ink">
              <span className="block text-[14px] font-bold">엑셀로 한 번에 올리기 →</span>
              <span className="mt-0.5 block text-[12px] text-sub">상품이 많을 때 양식에 맞춰 올립니다</span>
            </Link>
          </div>
          {categories.length === 0 && <p className="mt-2 text-[12px] text-[#8a5a00]">분류를 먼저 하나 만들어야 상품을 담을 수 있습니다.</p>}
        </section>

        <section aria-label="오픈 전 점검">
          {checks ? (
            <LaunchChecklist checks={checks} defaultOpen />
          ) : checkError ? (
            <Note>점검 목록을 불러오지 못했습니다. 관리자 홈에서 다시 확인할 수 있습니다.</Note>
          ) : (
            <div role="status" aria-label="점검 목록을 불러오는 중" className="space-y-2">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-12 animate-pulse rounded-lg bg-[#f2f2f4]" />
              ))}
            </div>
          )}
        </section>
      </div>
      <div className="sticky bottom-0 z-10 flex items-center gap-2 rounded-b-2xl border-t border-line bg-white/95 px-5 py-3.5 backdrop-blur sm:px-7">
        <button type="button" onClick={onPrev} className={`${adminBtn.outline} h-11`}>
          이전
        </button>
        <span className="flex-1" />
        <Link href="/" target="_blank" className="hidden h-11 items-center rounded-lg px-3 text-[13px] font-semibold text-sub hover:text-ink sm:inline-flex">
          내 쇼핑몰 보기 ↗
        </Link>
        <Link href="/admin" className={`${adminBtn.brand} h-11 min-w-[120px] text-[14px]`}>
          관리자 홈으로
        </Link>
      </div>
    </div>
  );
}
