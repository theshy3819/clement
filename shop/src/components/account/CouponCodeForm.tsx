"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { btn, inputCls } from "@/components/shop/ui";
import { api, ApiError } from "@/lib/client/api";

export function CouponCodeForm() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!code.trim()) return;
    setBusy(true);
    setMsg(null);
    try {
      const { name } = await api<{ name: string }>("/api/me/coupons", { body: { code } });
      setMsg({ ok: true, text: `'${name}' 쿠폰을 받았습니다.` });
      setCode("");
      router.refresh();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof ApiError ? err.message : "등록하지 못했습니다." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="rounded-xl border border-line p-4">
      <label htmlFor="coupon-code" className="text-[14px] font-semibold text-ink">
        쿠폰 코드 등록
      </label>
      <div className="mt-2 flex gap-2">
        <input
          id="coupon-code"
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          placeholder="코드를 입력하세요"
          autoCapitalize="characters"
          autoComplete="off"
          className={`${inputCls} font-mono`}
        />
        <button disabled={busy || !code.trim()} className={`${btn.primary} h-11 shrink-0 px-5 text-[13px]`}>
          {busy ? "등록 중…" : "등록"}
        </button>
      </div>
      {msg && (
        <p role={msg.ok ? "status" : "alert"} className={`mt-2 text-[13px] ${msg.ok ? "text-brand" : "text-[#e5484d]"}`}>
          {msg.text}
        </p>
      )}
    </form>
  );
}
