"use client";

import { useState } from "react";
import { api } from "@/lib/client/api";
import { adminBtn, adminInput } from "./ui";
import { ErrorNote, useAdminAction } from "./useAdminAction";

/** 테스트 메일 보내기 (mailsetup) */
export function MailTestForm({ defaultTo }: { defaultTo: string }) {
  const { busy, error, run } = useAdminAction();
  const [to, setTo] = useState(defaultTo);
  const [done, setDone] = useState<string | null>(null);
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setDone(null);
        if (await run(() => api("/api/admin/mail/test", { body: { to } }))) setDone(`${to} 로 테스트 메일을 보냈습니다. 받은편지함(스팸함 포함)을 확인하세요.`);
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <input type="email" required value={to} onChange={(e) => setTo(e.target.value.trim())} placeholder="받을 이메일" aria-label="받을 이메일" className={`${adminInput} max-w-[320px]`} />
        <button disabled={busy || !to} className={adminBtn.primary}>
          {busy ? "보내는 중…" : "테스트 메일 보내기"}
        </button>
      </div>
      <ErrorNote error={error} />
      {done && <p className="text-[13px] text-[#18794e]">{done}</p>}
    </form>
  );
}