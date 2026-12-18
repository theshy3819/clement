"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { btn, Field, inputCls } from "@/components/shop/ui";
import { GUEST_CHECKOUT_HREF, showGuestCheckout, type GuestOrderMode } from "@/lib/checkout";
import { api, ApiError, notifyAuthChanged } from "@/lib/client/api";

/** 로그인 후 돌아갈 주소. 다른 사이트로 보내는 주소(//evil.com 등)는 막는다 */
export function safeNext(v: string | null, fallback = "/mypage") {
  return v && v.startsWith("/") && !v.startsWith("//") && !v.startsWith("/\\") ? v : fallback;
}

/**
 * 로그인·가입을 마치고 다음 화면으로 간다. 화면을 새로 받아서 연다 (router.replace 를 쓰지 않는다).
 * 로그인이 필요해 이리로 돌려보낸 화면(주문서·주문 상세)은 라우터가 '로그인으로 보내기'까지 그대로 기억하고 있어,
 * 로그인한 뒤 router 로 돌아가면 서버가 새로 준 화면 대신 그 기억이 다시 실행돼 로그인 화면으로 되돌아온다 (운영 빌드에서만 난다).
 * 새로 열면 로그인 전에 받아 둔 다른 화면들도 함께 버려진다.
 */
const enterAs = (next: string) => window.location.replace(next);

const errorText = (e: unknown, fallback: string) => {
  if (e instanceof ApiError) {
    if (e.code === "VALIDATION_ERROR" && Array.isArray(e.details) && e.details[0]?.message) return String(e.details[0].message);
    return e.message;
  }
  return fallback;
};

/** 카카오 로그인 버튼 (카카오 디자인 가이드: #FEE500 바탕, 말풍선 심볼) */
export function KakaoButton({ next, label = "카카오로 시작하기" }: { next: string; label?: string }) {
  return (
    <a
      href={`/api/auth/kakao?next=${encodeURIComponent(next)}`}
      className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#FEE500] text-[15px] font-semibold text-black/85 transition-opacity hover:opacity-90"
    >
      <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden>
        <path fill="#000" d="M12 3C6.48 3 2 6.54 2 10.9c0 2.82 1.87 5.29 4.68 6.69-.2.73-.74 2.65-.85 3.06-.13.51.19.5.39.36.16-.1 2.55-1.73 3.58-2.43.72.1 1.45.16 2.2.16 5.52 0 10-3.54 10-7.9S17.52 3 12 3z" />
      </svg>
      {label}
    </a>
  );
}

const Or = () => (
  <div className="flex items-center gap-3 text-[12px] text-sub">
    <span className="h-px flex-1 bg-line" />
    또는
    <span className="h-px flex-1 bg-line" />
  </div>
);

const Alert = ({ children }: { children: ReactNode }) => (
  <p role="alert" className="rounded-lg bg-[#fff0f0] px-3 py-2.5 text-[13px] text-[#d93036]">
    {children}
  </p>
);

/** guestOrder: 비회원 주문 설정 (settings.checkout.guestOrder). 주문하려다 온 비회원에게 보일 안내가 달라진다 */
export function LoginForm({ kakao = false, guestOrder = "login_first" }: { kakao?: boolean; guestOrder?: GuestOrderMode }) {
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const [error, setError] = useState<string | null>(
    params.get("error") === "kakao" ? "카카오 로그인을 마치지 못했습니다. 다시 시도해 주세요." : null,
  );
  const [pending, setPending] = useState(false);
  // 주문하려다 온 경우(바로 구매·장바구니)에만 비회원 주문 버튼을 보여 준다. 회원만 주문받는 상점은 안내만 한다
  const fromCheckout = next === "/checkout";
  const guestCheckout = showGuestCheckout(guestOrder, next);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setPending(true);
    setError(null);
    try {
      await api("/api/auth/login", { body: { email: f.get("email"), password: f.get("password") } });
      notifyAuthChanged();
      enterAs(next);
    } catch (err) {
      setError(errorText(err, "로그인하지 못했습니다."));
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {fromCheckout && !guestCheckout && (
        <p className="rounded-lg bg-[#f8f8fa] px-3 py-2.5 text-[13px] leading-5 text-sub">회원만 주문할 수 있어요. 로그인하거나 회원가입한 뒤 주문을 이어 가세요. 담아 둔 상품은 그대로 있어요.</p>
      )}
      {kakao && (
        <>
          <KakaoButton next={next} />
          <Or />
        </>
      )}
      <Field label="이메일">
        <input name="email" type="email" autoComplete="email" required className={inputCls} />
      </Field>
      <Field label="비밀번호">
        <input name="password" type="password" autoComplete="current-password" required className={inputCls} />
      </Field>
      {error && <Alert>{error}</Alert>}
      <button disabled={pending} className={`${btn.primary} w-full`}>
        {pending ? "로그인 중…" : "로그인"}
      </button>
      {guestCheckout && (
        <>
          <Or />
          {/* <a> 로 새로 연다 (enterAs 와 같은 까닭: 방금 로그인 화면으로 돌려보낸 주문서 화면이 다시 쓰이면 또 돌려보낸다) */}
          <a href={GUEST_CHECKOUT_HREF} className={`${btn.outline} w-full`}>
            비회원으로 주문하기
          </a>
          <p className="text-center text-[12px] text-sub">주문번호와 연락처로 조회할 수 있어요.</p>
        </>
      )}
      <div className="grid grid-cols-2 divide-x divide-line rounded-full border border-line py-3.5 text-center text-[13px] text-sub">
        <Link href="/login/forgot" className="hover:text-ink">
          비밀번호 찾기
        </Link>
        <Link href="/orders/lookup" className="hover:text-ink">
          비회원 주문조회
        </Link>
      </div>
      <div className="rounded-xl border border-line px-6 py-8 text-center">
        <p className="text-[16px] font-bold text-ink">아직 회원이 아니신가요?</p>
        <p className="mt-2 text-[13px] leading-6 text-sub">
          지금 회원가입을 하시면
          <br />
          다양하고 특별한 혜택이 준비되어 있습니다.
        </p>
        <Link href={`/join${next !== "/mypage" ? `?next=${encodeURIComponent(next)}` : ""}`} className={`${btn.outline} mt-5 h-11 px-10 text-[14px]`}>
          회원가입
        </Link>
      </div>
    </form>
  );
}

/** 비밀번호 찾기: 가입 이메일로 재설정 링크를 보낸다 */
export function ForgotPasswordForm() {
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get("email") ?? "").trim();
    setPending(true);
    setError(null);
    try {
      await api("/api/auth/password/forgot", { body: { email } });
      setSent(email);
    } catch (err) {
      setError(errorText(err, "요청하지 못했습니다."));
    } finally {
      setPending(false);
    }
  }

  if (sent)
    return (
      <div className="space-y-4 text-[14px] leading-6">
        <p className="rounded-lg bg-brand-soft px-4 py-3">
          <b>{sent}</b> 으로 가입된 계정이 있으면 비밀번호 재설정 메일을 보냈습니다. 메일의 링크는 30분 동안 쓸 수 있어요.
        </p>
        <p className="text-[13px] text-sub">메일이 오지 않으면 스팸함을 확인하거나 1분 뒤 다시 요청해 주세요.</p>
        <Link href="/login" className={`${btn.primary} w-full`}>
          로그인으로 돌아가기
        </Link>
      </div>
    );

  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="가입한 이메일">
        <input name="email" type="email" autoComplete="email" required className={inputCls} />
      </Field>
      {error && <Alert>{error}</Alert>}
      <button disabled={pending} className={`${btn.primary} w-full`}>
        {pending ? "보내는 중…" : "재설정 메일 받기"}
      </button>
      <div className="text-center text-[13px] text-sub">
        <Link href="/login" className="hover:text-ink">
          로그인으로 돌아가기
        </Link>
      </div>
    </form>
  );
}

/** 메일 링크로 들어와 새 비밀번호를 정한다. 토큰은 주소창에서 바로 지운다 */
export function ResetPasswordForm() {
  const params = useSearchParams();
  const [token] = useState(() => params.get("token") ?? "");
  const [state, setState] = useState<"checking" | "ready" | "invalid" | "done">(() => (token ? "checking" : "invalid"));
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    // 토큰이 방문 기록·외부 링크 Referer 에 남지 않게 주소에서 지운다
    if (params.get("token")) window.history.replaceState(null, "", "/login/reset");
    if (!token) return;
    api<{ valid: boolean }>("/api/auth/password/reset", { method: "PUT", body: { token } })
      .then((r) => setState(r.valid ? "ready" : "invalid"))
      .catch(() => setState("invalid"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (f.get("password") !== f.get("password2")) return setError("비밀번호가 서로 다릅니다.");
    setPending(true);
    setError(null);
    try {
      await api("/api/auth/password/reset", { body: { token, password: f.get("password") } });
      setState("done");
    } catch (err) {
      if (err instanceof ApiError && err.code === "RESET_LINK_INVALID") setState("invalid");
      else setError(errorText(err, "비밀번호를 바꾸지 못했습니다."));
    } finally {
      setPending(false);
    }
  }

  if (state === "checking") return <p className="py-8 text-center text-[14px] text-sub">링크를 확인하고 있어요…</p>;
  if (state === "invalid")
    return (
      <div className="space-y-4">
        <Alert>링크가 만료되었거나 이미 사용되었습니다. 비밀번호 찾기를 다시 해 주세요.</Alert>
        <Link href="/login/forgot" className={`${btn.primary} w-full`}>
          비밀번호 찾기
        </Link>
      </div>
    );
  if (state === "done")
    return (
      <div className="space-y-4 text-[14px]">
        <p className="rounded-lg bg-brand-soft px-4 py-3">비밀번호를 바꿨습니다. 새 비밀번호로 로그인해 주세요.</p>
        <Link href="/login" className={`${btn.primary} w-full`}>
          로그인하기
        </Link>
      </div>
    );

  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="새 비밀번호 (영문·숫자 포함 10자 이상)">
        <input name="password" type="password" autoComplete="new-password" required minLength={10} className={inputCls} />
      </Field>
      <Field label="새 비밀번호 확인">
        <input name="password2" type="password" autoComplete="new-password" required className={inputCls} />
      </Field>
      {error && <Alert>{error}</Alert>}
      <button disabled={pending} className={`${btn.primary} w-full`}>
        {pending ? "저장 중…" : "비밀번호 바꾸기"}
      </button>
    </form>
  );
}

/** 필수 3가지 + 선택 2가지(할인·이벤트 소식을 이메일·문자로 받기) */
type Agree = { terms: boolean; privacy: boolean; age: boolean; marketingEmail: boolean; marketingSms: boolean };
const AGREE_NONE: Agree = { terms: false, privacy: false, age: false, marketingEmail: false, marketingSms: false };

export function SignupForm({ kakao = false }: { kakao?: boolean }) {
  const next = safeNext(useSearchParams().get("next"), "/");
  const [agree, setAgree] = useState<Agree>(AGREE_NONE);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const all = agree.terms && agree.privacy && agree.age && agree.marketingEmail && agree.marketingSms;

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (f.get("password") !== f.get("password2")) return setError("비밀번호가 서로 다릅니다.");
    if (!agree.terms || !agree.privacy || !agree.age) return setError("필수 약관에 동의해 주세요.");
    setPending(true);
    setError(null);
    try {
      await api("/api/auth/signup", {
        body: {
          email: f.get("email"),
          password: f.get("password"),
          name: f.get("name"),
          phone: f.get("phone"),
          nickname: f.get("nickname") ?? "",
          agreeTerms: agree.terms,
          agreePrivacy: agree.privacy,
          agreeAge: agree.age,
          agreeMarketingEmail: agree.marketingEmail,
          agreeMarketingSms: agree.marketingSms,
        },
      });
      notifyAuthChanged();
      enterAs(next);
    } catch (err) {
      setError(errorText(err, "가입하지 못했습니다."));
      setPending(false);
    }
  }

  const check = (k: keyof Agree, label: ReactNode, required: boolean, href?: string) => (
    <label className="flex items-center gap-2.5 py-1.5 text-[14px] text-ink">
      <input type="checkbox" checked={agree[k]} onChange={(e) => setAgree((a) => ({ ...a, [k]: e.target.checked }))} className="h-4 w-4 accent-brand" />
      <span className="flex-1">
        <span className={required ? "text-brand" : "text-sub"}>[{required ? "필수" : "선택"}]</span> {label}
      </span>
      {href && (
        <Link href={href} target="_blank" className="text-[12px] text-sub underline underline-offset-2">
          보기
        </Link>
      )}
    </label>
  );

  return (
    <form onSubmit={submit} className="space-y-4">
      {kakao && (
        <>
          <KakaoButton next={next} label="카카오로 1초 가입하기" />
          <Or />
        </>
      )}
      <Field label="이메일" required>
        <input name="email" type="email" autoComplete="email" required maxLength={100} className={inputCls} />
      </Field>
      <Field label="비밀번호" required>
        <input name="password" type="password" autoComplete="new-password" required minLength={10} className={inputCls} placeholder="영문+숫자 10자 이상" />
      </Field>
      <Field label="비밀번호 확인" required>
        <input name="password2" type="password" autoComplete="new-password" required className={inputCls} />
      </Field>
      <Field label="이름" required>
        <input name="name" autoComplete="name" required maxLength={30} className={inputCls} />
      </Field>
      <Field label="휴대폰" required>
        <input name="phone" type="tel" inputMode="numeric" autoComplete="tel" required className={inputCls} placeholder="010-0000-0000" />
      </Field>
      <NicknameField />

      <div className="rounded-xl border border-line p-4">
        <label className="flex items-center gap-2.5 border-b border-line pb-3 text-[15px] font-bold text-ink">
          <input
            type="checkbox"
            checked={all}
            onChange={(e) => setAgree({ terms: e.target.checked, privacy: e.target.checked, age: e.target.checked, marketingEmail: e.target.checked, marketingSms: e.target.checked })}
            className="h-4 w-4 accent-brand"
          />
          전체 동의
        </label>
        <div className="pt-2">
          {check("terms", "이용약관 동의", true, "/terms")}
          {check("privacy", "개인정보 수집·이용 동의", true, "/privacy")}
          {check("age", "만 14세 이상입니다", true)}
          {check("marketingEmail", "할인·이벤트 소식 이메일로 받기", false)}
          {check("marketingSms", "할인·이벤트 소식 문자로 받기", false)}
        </div>
      </div>

      {error && <Alert>{error}</Alert>}
      <button disabled={pending} className={`${btn.brand} w-full`}>
        {pending ? "가입 중…" : "가입하기"}
      </button>
      <p className="text-center text-[13px] text-sub">
        이미 회원이신가요?{" "}
        <Link href="/login" className="font-semibold text-ink underline underline-offset-2">
          로그인
        </Link>
      </p>
    </form>
  );
}

/** 카카오 로그인 뒤 가입 마무리: 약관 동의와 이름·연락처·이메일 */
export function KakaoSignupForm({ initial }: { initial: { name: string; phone: string } }) {
  const [agree, setAgree] = useState<Agree>(AGREE_NONE);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const all = agree.terms && agree.privacy && agree.age && agree.marketingEmail && agree.marketingSms;

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (!agree.terms || !agree.privacy || !agree.age) return setError("필수 약관에 동의해 주세요.");
    setPending(true);
    setError(null);
    try {
      const res = await api<{ next: string }>("/api/auth/kakao/signup", {
        body: {
          name: f.get("name"),
          phone: f.get("phone"),
          nickname: f.get("nickname") ?? "",
          agreeTerms: agree.terms,
          agreePrivacy: agree.privacy,
          agreeAge: agree.age,
          agreeMarketingEmail: agree.marketingEmail,
          agreeMarketingSms: agree.marketingSms,
        },
      });
      notifyAuthChanged();
      enterAs(safeNext(res.next, "/"));
    } catch (err) {
      setError(errorText(err, "가입하지 못했습니다."));
      setPending(false);
    }
  }

  const check = (k: keyof Agree, label: ReactNode, required: boolean, href?: string) => (
    <label className="flex items-center gap-2.5 py-1.5 text-[14px] text-ink">
      <input type="checkbox" checked={agree[k]} onChange={(e) => setAgree((a) => ({ ...a, [k]: e.target.checked }))} className="h-4 w-4 accent-brand" />
      <span className="flex-1">
        <span className={required ? "text-brand" : "text-sub"}>[{required ? "필수" : "선택"}]</span> {label}
      </span>
      {href && (
        <Link href={href} target="_blank" className="text-[12px] text-sub underline underline-offset-2">
          보기
        </Link>
      )}
    </label>
  );

  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="이름" required>
        <input name="name" autoComplete="name" required maxLength={30} defaultValue={initial.name} className={inputCls} />
      </Field>
      <Field label="휴대폰" required>
        <input name="phone" type="tel" inputMode="numeric" autoComplete="tel" required defaultValue={initial.phone.replace(/^(\d{3})(\d{3,4})(\d{4})$/, "$1-$2-$3")} className={inputCls} placeholder="010-0000-0000" />
      </Field>
      <NicknameField />

      <div className="rounded-xl border border-line p-4">
        <label className="flex items-center gap-2.5 border-b border-line pb-3 text-[15px] font-bold text-ink">
          <input
            type="checkbox"
            checked={all}
            onChange={(e) => setAgree({ terms: e.target.checked, privacy: e.target.checked, age: e.target.checked, marketingEmail: e.target.checked, marketingSms: e.target.checked })}
            className="h-4 w-4 accent-brand"
          />
          전체 동의
        </label>
        <div className="pt-2">
          {check("terms", "이용약관 동의", true, "/terms")}
          {check("privacy", "개인정보 수집·이용 동의", true, "/privacy")}
          {check("age", "만 14세 이상입니다", true)}
          {check("marketingEmail", "할인·이벤트 소식 이메일로 받기", false)}
          {check("marketingSms", "할인·이벤트 소식 문자로 받기", false)}
        </div>
      </div>

      {error && <Alert>{error}</Alert>}
      <button disabled={pending} className={`${btn.brand} w-full`}>
        {pending ? "가입 중…" : "가입 완료"}
      </button>
    </form>
  );
}

/** 닉네임 (선택). 비우면 서버가 아무 말 + 영문·숫자로 만든다 */
export function NicknameField({ defaultValue = "" }: { defaultValue?: string }) {
  const [help, setHelp] = useState(false);
  return (
    <div>
      <div className="mb-1.5 flex items-center gap-1.5">
        <label htmlFor="nickname" className="text-[13px] font-semibold text-ink">
          닉네임 <span className="font-normal text-sub">(선택)</span>
        </label>
        <button
          type="button"
          onClick={() => setHelp((v) => !v)}
          aria-expanded={help}
          aria-controls="nickname-help"
          aria-label="닉네임 안내"
          className="flex h-[18px] w-[18px] items-center justify-center rounded-full border border-[#bbb] text-[11px] font-bold text-[#999] hover:border-ink hover:text-ink"
        >
          ?
        </button>
      </div>
      {help && (
        <p id="nickname-help" className="mb-1.5 text-[12px] text-sub">
          쇼핑몰에서 회원님을 부르는 이름이에요. 한글·영문·숫자 2~12자로 정할 수 있고, 비워 두면 재미있는 말과 영문·숫자로 만들어 드려요(예: 졸린감자k7x2). 마이페이지에서 언제든 바꿀 수 있어요.
        </p>
      )}
      <input id="nickname" name="nickname" maxLength={12} autoComplete="nickname" defaultValue={defaultValue} placeholder="비워두면 자동으로 만들어 드려요" className={inputCls} />
    </div>
  );
}
