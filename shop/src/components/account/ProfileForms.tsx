"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { NicknameField } from "@/components/account/AuthForms";
import { btn, Field, inputCls } from "@/components/shop/ui";
import { api, ApiError, notifyAuthChanged } from "@/lib/client/api";

const msg = (e: unknown, fallback: string) => {
  if (e instanceof ApiError) {
    if (e.code === "VALIDATION_ERROR" && Array.isArray(e.details) && e.details[0]?.message) return String(e.details[0].message);
    return e.message;
  }
  return fallback;
};

function Status({ ok, error }: { ok: string | null; error: string | null }) {
  if (error)
    return (
      <p role="alert" className="text-[13px] text-[#e5484d]">
        {error}
      </p>
    );
  if (ok) return <p className="text-[13px] text-[#18794e]">{ok}</p>;
  return null;
}

const Box = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="rounded-xl border border-line p-5 lg:p-6">
    <h2 className="mb-4 text-[16px] font-bold text-ink">{title}</h2>
    {children}
  </section>
);

export function ProfileForm({ initial }: { initial: { email: string; name: string; phone: string; nickname: string; /** 이메일·문자 수신 동의 날짜 (YYYY.MM.DD). 동의하지 않았으면 null */ marketing: { email: string | null; sms: string | null } } }) {
  const router = useRouter();
  const [name, setName] = useState(initial.name);
  const [phone, setPhone] = useState(initial.phone.replace(/^(\d{3})(\d{3,4})(\d{4})$/, "$1-$2-$3"));
  const [marketing, setMarketing] = useState({ email: !!initial.marketing.email, sms: !!initial.marketing.sms });
  const [ok, setOk] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const nickname = String(new FormData(e.currentTarget).get("nickname") ?? "");
    setPending(true);
    setOk(null);
    setError(null);
    try {
      await api("/api/me", { method: "PATCH", body: { name, phone, nickname, marketingEmail: marketing.email, marketingSms: marketing.sms } });
      setOk("저장했습니다.");
      notifyAuthChanged();
      router.refresh();
    } catch (err) {
      setError(msg(err, "저장하지 못했습니다."));
    } finally {
      setPending(false);
    }
  }

  return (
    <Box title="기본 정보">
      <form onSubmit={submit} className="space-y-4">
        {initial.email && (
          <Field label="이메일 (아이디)">
            <input value={initial.email} disabled className={`${inputCls} bg-[#f6f6f6] text-sub`} />
          </Field>
        )}
        <Field label="이름" required>
          <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={30} className={inputCls} />
        </Field>
        <Field label="휴대폰" required>
          <input value={phone} onChange={(e) => setPhone(e.target.value)} type="tel" inputMode="numeric" required className={inputCls} />
        </Field>
        <NicknameField key={initial.nickname} defaultValue={initial.nickname} />
        <fieldset className="space-y-2">
          <legend className="mb-1 text-[13px] font-semibold text-ink">할인·이벤트 소식 받기 (선택)</legend>
          {(
            [
              ["email", "이메일로 받기"],
              ["sms", "문자로 받기"],
            ] as const
          ).map(([k, label]) => (
            <label key={k} className="flex items-center gap-2 text-[14px] text-ink">
              <input type="checkbox" checked={marketing[k]} onChange={(e) => setMarketing((m) => ({ ...m, [k]: e.target.checked }))} className="h-4 w-4 accent-brand" />
              {label}
              {/* 저장된 동의가 그대로일 때만 동의한 날짜를 보여 준다 */}
              {marketing[k] && initial.marketing[k] && <span className="text-[12px] text-sub">{initial.marketing[k]} 동의</span>}
            </label>
          ))}
        </fieldset>
        <div className="flex items-center justify-end gap-3">
          <Status ok={ok} error={error} />
          <button disabled={pending} className={`${btn.primary} h-11 text-[14px]`}>
            저장
          </button>
        </div>
      </form>
    </Box>
  );
}

/** 카카오로 가입해 비밀번호가 없으면 현재 비밀번호 없이 새로 만든다 (만들면 이메일로도 로그인할 수 있다) */
export function PasswordForm({ hasPassword = true }: { hasPassword?: boolean }) {
  const [ok, setOk] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    setOk(null);
    if (f.get("next") !== f.get("next2")) return setError("새 비밀번호가 서로 다릅니다.");
    setPending(true);
    setError(null);
    try {
      await api("/api/me/password", { body: { current: f.get("current") ?? "", next: f.get("next") } });
      form.reset();
      setOk(hasPassword ? "비밀번호를 바꿨습니다. 다른 기기에서는 다시 로그인해야 합니다." : "비밀번호를 만들었습니다. 이제 이메일로도 로그인할 수 있습니다.");
    } catch (err) {
      setError(msg(err, "비밀번호를 바꾸지 못했습니다."));
    } finally {
      setPending(false);
    }
  }

  return (
    <Box title={hasPassword ? "비밀번호 변경" : "비밀번호 만들기"}>
      <form onSubmit={submit} className="space-y-4">
        {hasPassword ? (
          <Field label="현재 비밀번호" required>
            <input name="current" type="password" autoComplete="current-password" required className={inputCls} />
          </Field>
        ) : (
          <p className="text-[13px] leading-6 text-sub">카카오로 가입한 계정입니다. 비밀번호를 만들면 이메일로도 로그인할 수 있습니다.</p>
        )}
        <Field label="새 비밀번호" required>
          <input name="next" type="password" autoComplete="new-password" required minLength={10} placeholder="영문+숫자 10자 이상" className={inputCls} />
        </Field>
        <Field label="새 비밀번호 확인" required>
          <input name="next2" type="password" autoComplete="new-password" required className={inputCls} />
        </Field>
        <div className="flex items-center justify-end gap-3">
          <Status ok={ok} error={error} />
          <button disabled={pending} className={`${btn.primary} h-11 text-[14px]`}>
            {hasPassword ? "변경" : "만들기"}
          </button>
        </div>
      </form>
    </Box>
  );
}

export function WithdrawForm({ hasPassword = true }: { hasPassword?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!window.confirm("탈퇴하면 계정 정보가 바로 삭제되고 되돌릴 수 없습니다. 탈퇴할까요?")) return;
    setPending(true);
    setError(null);
    try {
      await api("/api/me", { method: "DELETE", body: { password: new FormData(e.currentTarget).get("password") ?? "" } });
      notifyAuthChanged();
      router.replace("/");
      router.refresh();
    } catch (err) {
      setError(msg(err, "탈퇴하지 못했습니다."));
      setPending(false);
    }
  }

  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="text-[13px] text-sub underline underline-offset-2 hover:text-ink">
        회원 탈퇴
      </button>
    );

  return (
    <Box title="회원 탈퇴">
      <ul className="mb-4 list-disc space-y-1 pl-5 text-[13px] leading-6 text-sub">
        <li>이메일·이름·연락처 등 회원 정보는 바로 삭제됩니다.</li>
        <li>주문·결제 기록은 전자상거래법에 따라 5년간 보관되며, 주문번호와 휴대폰 번호로 조회할 수 있습니다.</li>
        <li>같은 이메일로 다시 가입할 수 있습니다.</li>
      </ul>
      <form onSubmit={submit} className="space-y-4">
        {hasPassword && (
          <Field label="비밀번호 확인" required>
            <input name="password" type="password" autoComplete="current-password" required className={inputCls} />
          </Field>
        )}
        <div className="flex items-center justify-end gap-3">
          <Status ok={null} error={error} />
          <button type="button" onClick={() => setOpen(false)} className={`${btn.outline} h-11 text-[14px]`}>
            취소
          </button>
          <button disabled={pending} className="inline-flex h-11 items-center rounded-lg bg-[#e5484d] px-5 text-[14px] font-bold text-white disabled:opacity-50">
            탈퇴하기
          </button>
        </div>
      </form>
    </Box>
  );
}

export function LogoutButton({ className = "" }: { className?: string }) {
  const router = useRouter();
  return (
    <button
      type="button"
      onClick={async () => {
        await api("/api/auth/logout", { method: "POST" }).catch(() => null);
        notifyAuthChanged();
        router.replace("/");
        router.refresh();
      }}
      className={className}
    >
      로그아웃
    </button>
  );
}
