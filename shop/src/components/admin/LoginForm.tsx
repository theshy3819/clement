"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { api, ApiError } from "@/lib/client/api";
import { adminBtn, adminInput } from "./ui";

const label = "mb-1.5 block text-[13px] font-semibold text-ink";
const alertCls = "rounded-lg bg-[#fff0f0] px-3 py-2 text-[13px] leading-5 text-[#d93036]";

export function LoginForm() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setPending(true);
    setError(null);
    try {
      await api("/api/admin/auth/login", { body: { email: form.get("email"), password: form.get("password") } });
      router.replace("/admin");
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "로그인하지 못했습니다. 잠시 뒤 다시 시도해 주세요.");
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <div>
        <label htmlFor="admin-login-email" className={label}>
          이메일
        </label>
        <input id="admin-login-email" name="email" type="email" autoComplete="username" required className={`${adminInput} h-11`} />
      </div>
      <div>
        <label htmlFor="admin-login-password" className={label}>
          비밀번호
        </label>
        <input id="admin-login-password" name="password" type="password" autoComplete="current-password" required className={`${adminInput} h-11`} />
      </div>
      {error && (
        <p role="alert" className={alertCls}>
          {error}
        </p>
      )}
      <button type="submit" disabled={pending} className={`${adminBtn.primary} h-11 w-full text-[14px]`}>
        {pending ? "확인 중…" : "로그인"}
      </button>
      <p className="pt-1 text-center">
        <Link href="/admin/login/forgot" className="text-[13px] text-sub underline-offset-2 hover:text-ink hover:underline">
          비밀번호를 잊으셨나요?
        </Link>
      </p>
    </form>
  );
}

/** 비밀번호 찾기: 계정이 있든 없든 같은 안내를 보여 준다 */
export function AdminForgotForm() {
  const [state, setState] = useState<"form" | "sent">("form");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setPending(true);
    setError(null);
    try {
      await api("/api/admin/auth/password/forgot", { body: { email: String(form.get("email") ?? "").trim() } });
      setState("sent");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "요청하지 못했습니다. 잠시 뒤 다시 시도해 주세요.");
    } finally {
      setPending(false);
    }
  }

  if (state === "sent") {
    return (
      <div className="space-y-4">
        <p role="status" className="rounded-lg bg-[#f4f4f6] px-4 py-3 text-[13px] leading-6 text-ink">
          입력한 주소가 관리자 계정이면 재설정 링크를 보냈습니다. 메일함(스팸함 포함)을 확인해 주세요. 링크는 30분 동안 쓸 수 있습니다.
        </p>
        <Link href="/admin/login" className={`${adminBtn.outline} h-11 w-full`}>
          로그인으로 돌아가기
        </Link>
      </div>
    );
  }
  return (
    <form onSubmit={submit} className="space-y-3">
      <div>
        <label htmlFor="admin-forgot-email" className={label}>
          관리자 계정 이메일
        </label>
        <input id="admin-forgot-email" name="email" type="email" autoComplete="username" required className={`${adminInput} h-11`} />
      </div>
      {error && (
        <p role="alert" className={alertCls}>
          {error}
        </p>
      )}
      <button type="submit" disabled={pending} className={`${adminBtn.primary} h-11 w-full text-[14px]`}>
        {pending ? "보내는 중…" : "재설정 링크 받기"}
      </button>
      <p className="pt-1 text-center">
        <Link href="/admin/login" className="text-[13px] text-sub underline-offset-2 hover:text-ink hover:underline">
          로그인으로 돌아가기
        </Link>
      </p>
    </form>
  );
}

/** 메일 링크로 들어와 새 비밀번호를 정한다. 토큰은 읽자마자 주소창에서 지운다. useSearchParams 를 쓰므로 Suspense 안에 둔다 */
export function AdminResetForm({ minLength }: { minLength: number }) {
  const params = useSearchParams();
  const [token] = useState(() => params.get("token") ?? "");
  const [state, setState] = useState<"checking" | "ready" | "invalid" | "done">(() => (token ? "checking" : "invalid"));
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    // 토큰이 방문 기록·Referer 에 남지 않게 주소에서 지운다
    if (window.location.search) window.history.replaceState(null, "", "/admin/login/reset");
    if (!token) return;
    api<{ valid: boolean }>("/api/admin/auth/password/reset", { method: "PUT", body: { token } })
      .then((r) => setState(r.valid ? "ready" : "invalid"))
      .catch(() => setState("invalid"));
  }, [token]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (f.get("password") !== f.get("password2")) return setError("비밀번호가 서로 다릅니다.");
    setPending(true);
    setError(null);
    try {
      await api("/api/admin/auth/password/reset", { body: { token, password: f.get("password") } });
      setState("done");
    } catch (err) {
      if (err instanceof ApiError && err.code === "RESET_LINK_INVALID") setState("invalid");
      else setError(err instanceof ApiError ? err.message : "비밀번호를 바꾸지 못했습니다.");
    } finally {
      setPending(false);
    }
  }

  if (state === "checking")
    return (
      <p role="status" className="py-6 text-center text-[13px] text-sub">
        링크를 확인하고 있습니다…
      </p>
    );
  if (state === "invalid")
    return (
      <div className="space-y-4">
        <p role="alert" className={alertCls}>
          링크가 만료되었거나 이미 사용되었습니다. 비밀번호 찾기를 다시 해 주세요.
        </p>
        <Link href="/admin/login/forgot" className={`${adminBtn.primary} h-11 w-full`}>
          비밀번호 찾기
        </Link>
      </div>
    );
  if (state === "done")
    return (
      <div className="space-y-4">
        <p role="status" className="rounded-lg bg-[#e9f8ef] px-4 py-3 text-[13px] leading-6 text-[#18794e]">
          비밀번호를 바꿨습니다. 다른 기기의 로그인은 모두 끊겼습니다. 새 비밀번호로 로그인해 주세요.
        </p>
        <Link href="/admin/login" className={`${adminBtn.primary} h-11 w-full`}>
          로그인하기
        </Link>
      </div>
    );
  return (
    <form onSubmit={submit} className="space-y-3">
      <div>
        <label htmlFor="admin-reset-password" className={label}>
          새 비밀번호 ({minLength}자 이상)
        </label>
        <input id="admin-reset-password" name="password" type="password" autoComplete="new-password" required minLength={minLength} maxLength={200} className={`${adminInput} h-11`} />
      </div>
      <div>
        <label htmlFor="admin-reset-password2" className={label}>
          새 비밀번호 확인
        </label>
        <input id="admin-reset-password2" name="password2" type="password" autoComplete="new-password" required maxLength={200} className={`${adminInput} h-11`} />
      </div>
      {error && (
        <p role="alert" className={alertCls}>
          {error}
        </p>
      )}
      <button type="submit" disabled={pending} className={`${adminBtn.primary} h-11 w-full text-[14px]`}>
        {pending ? "저장 중…" : "비밀번호 바꾸기"}
      </button>
    </form>
  );
}
