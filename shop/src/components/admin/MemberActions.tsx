"use client";

import { useState, type FormEvent } from "react";
import { api } from "@/lib/client/api";
import { won } from "@/lib/format";
import { adminBtn, adminInput } from "./ui";
import { ErrorNote, useAdminAction } from "./useAdminAction";

const Box = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="rounded-xl border border-line bg-white">
    <h2 className="border-b border-line px-5 py-3.5 text-[14px] font-bold text-ink">{title}</h2>
    <div className="space-y-3 p-5">{children}</div>
  </section>
);

export function MemberPoints({ memberId, balance, canEdit }: { memberId: number; balance: { available: number; pending: number }; canEdit: boolean }) {
  const { busy, error, run } = useAdminAction();
  const [mode, setMode] = useState<"add" | "sub">("add");
  const [amount, setAmount] = useState("");
  const [memo, setMemo] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    const n = Number(amount.replace(/\D/g, ""));
    if (!n) return;
    const delta = mode === "add" ? n : -n;
    if (!window.confirm(`적립금 ${won(Math.abs(delta))}을 ${mode === "add" ? "지급" : "차감"}할까요?`)) return;
    if (await run(() => api(`/api/admin/members/${memberId}/points`, { body: { delta, memo } }))) {
      setAmount("");
      setMemo("");
    }
  }

  return (
    <Box title="적립금">
      <dl className="grid grid-cols-2 gap-2 text-[13px]">
        <div>
          <dt className="text-sub">사용 가능</dt>
          <dd className={`text-[18px] font-bold ${balance.available < 0 ? "text-[#d93036]" : "text-ink"}`}>{won(balance.available)}</dd>
        </div>
        <div>
          <dt className="text-sub">적립 예정</dt>
          <dd className="text-[18px] font-bold text-brand">{won(balance.pending)}</dd>
        </div>
      </dl>
      {canEdit ? (
        <form onSubmit={submit} className="space-y-2 border-t border-line pt-3">
          <div className="flex gap-2">
            <select value={mode} onChange={(e) => setMode(e.target.value as "add" | "sub")} aria-label="지급·차감" className={`${adminInput} max-w-[90px]`}>
              <option value="add">지급</option>
              <option value="sub">차감</option>
            </select>
            <input required inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))} aria-label="금액 (원)" placeholder="금액 (원)" className={adminInput} />
          </div>
          <input required value={memo} onChange={(e) => setMemo(e.target.value)} maxLength={100} aria-label="사유" placeholder="사유 (고객에게 보입니다)" className={adminInput} />
          <button disabled={busy} className={`${adminBtn.primary} w-full`}>
            {busy ? "처리 중…" : mode === "add" ? "적립금 지급" : "적립금 차감"}
          </button>
        </form>
      ) : (
        <p className="text-[12px] text-sub">적립금 지급·차감은 대표 관리자(owner)만 할 수 있습니다.</p>
      )}
      <ErrorNote error={error} />
    </Box>
  );
}

type Owned = { id: number; name: string; description: string; state: "usable" | "upcoming" | "used" | "expired"; expiresAt: string };
const stateLabel = { usable: "사용 가능", upcoming: "사용 대기", used: "사용함", expired: "만료" } as const;

export function MemberCoupons({ memberId, owned, options, canEdit }: { memberId: number; owned: Owned[]; options: { id: number; name: string }[]; canEdit: boolean }) {
  const { busy, error, run } = useAdminAction();
  const [couponId, setCouponId] = useState("");

  return (
    <Box title={`쿠폰 ${owned.filter((c) => c.state === "usable").length}장`}>
      {owned.length === 0 ? (
        <p className="text-[13px] text-sub">보유 쿠폰이 없습니다.</p>
      ) : (
        <ul className="divide-y divide-line text-[13px]">
          {owned.map((c) => (
            <li key={c.id} className="flex items-center gap-2 py-2">
              <span className="min-w-0 flex-1">
                <span className={`block font-semibold ${c.state === "usable" ? "text-ink" : "text-[#aaa]"}`}>{c.name}</span>
                <span className="text-[12px] text-sub">
                  {stateLabel[c.state]} · {new Date(c.expiresAt).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul" })}까지
                </span>
              </span>
              {canEdit && c.state !== "used" && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => window.confirm(`'${c.name}' 쿠폰을 회수할까요?`) && run(() => api(`/api/admin/members/${memberId}/coupons/${c.id}`, { method: "DELETE" }))}
                  className={`${adminBtn.small} text-[#d93036]`}
                >
                  회수
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (couponId) void run(() => api(`/api/admin/members/${memberId}/coupons`, { body: { couponId: Number(couponId) } })).then((ok) => ok && setCouponId(""));
          }}
          className="flex gap-2 border-t border-line pt-3"
        >
          <select value={couponId} onChange={(e) => setCouponId(e.target.value)} aria-label="지급할 쿠폰" className={adminInput}>
            <option value="">{options.length ? "지급할 쿠폰 선택" : "발급 중인 쿠폰이 없습니다"}</option>
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
          <button disabled={busy || !couponId} className={`${adminBtn.primary} shrink-0`}>
            지급
          </button>
        </form>
      )}
      <ErrorNote error={error} />
    </Box>
  );
}

export function MemberMemo({ memberId, memo, locked }: { memberId: number; memo: string; locked: boolean }) {
  const { busy, error, run } = useAdminAction();
  const [text, setText] = useState(memo);
  const [saved, setSaved] = useState(false);

  return (
    <Box title="관리자 메모">
      <textarea value={text} onChange={(e) => (setText(e.target.value), setSaved(false))} rows={4} maxLength={1000} aria-label="관리자 메모" placeholder="고객에게 보이지 않습니다." className={`${adminInput} h-auto py-2`} />
      <div className="flex gap-2">
        <button
          type="button"
          disabled={busy || text === memo}
          onClick={async () => setSaved(await run(() => api(`/api/admin/members/${memberId}`, { method: "PATCH", body: { memo: text } })))}
          className={adminBtn.outline}
        >
          {saved ? "저장됨" : "메모 저장"}
        </button>
        {locked && (
          <button type="button" disabled={busy} onClick={() => run(() => api(`/api/admin/members/${memberId}`, { method: "PATCH", body: { unlock: true } }))} className={adminBtn.outline}>
            로그인 잠금 풀기
          </button>
        )}
      </div>
      <ErrorNote error={error} />
    </Box>
  );
}
