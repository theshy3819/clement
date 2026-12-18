"use client";

import { useState } from "react";
import { api } from "@/lib/client/api";
import { adminBtn, adminInput } from "./ui";
import { ErrorNote, useAdminAction } from "./useAdminAction";

/** 적립금 일괄 지급: 이용 중인 모든 회원에게 같은 금액 */
export function PointBulkForm({ targets }: { targets: number }) {
  const { busy, error, run } = useAdminAction();
  const [amount, setAmount] = useState("");
  const [memo, setMemo] = useState("");
  const [agree, setAgree] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const n = Number(amount) || 0;

  async function submit() {
    setDone(null);
    let res: { members: number; total: number } | null = null;
    const ok = await run(async () => {
      res = await api<{ members: number; total: number }>("/api/admin/points/bulk", { body: { amount: n, memo } });
    });
    if (ok && res) {
      const r = res as { members: number; total: number };
      setDone(`${r.members.toLocaleString()}명에게 ${n.toLocaleString()}원씩, 모두 ${r.total.toLocaleString()}원을 지급했습니다.`);
      setAmount("");
      setMemo("");
      setAgree(false);
    }
  }

  return (
    <section className="space-y-4 rounded-xl border border-line bg-white p-5">
      <p className="text-[14px] font-bold text-ink">전체 고객에게 적립금 지급</p>
      <dl className="grid gap-3 text-[13px] md:grid-cols-[140px_1fr] md:items-center">
        <dt className="font-semibold text-ink">지급 대상</dt>
        <dd className="text-ink">
          이용 중인 회원 <b>{targets.toLocaleString()}명</b> <span className="text-sub">(탈퇴 회원 제외)</span>
        </dd>
        <dt className="font-semibold text-ink">1인당 적립금</dt>
        <dd>
          <input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))} placeholder="금액 (원)" aria-label="1인당 적립금" className={`${adminInput} max-w-[200px]`} />
          {n > 0 && <span className="ml-2 text-sub">총 {(n * targets).toLocaleString()}원</span>}
        </dd>
        <dt className="font-semibold text-ink">내용 (고객에게 보임)</dt>
        <dd>
          <input value={memo} maxLength={100} onChange={(e) => setMemo(e.target.value)} placeholder="예: 감사 이벤트 적립금" aria-label="내용" className={`${adminInput} max-w-[420px]`} />
        </dd>
      </dl>
      <label className="flex items-center gap-2 text-[13px] text-ink">
        <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> 위 인원에게 적립금을 지급합니다. (지급한 뒤에는 한꺼번에 되돌릴 수 없습니다)
      </label>
      <button type="button" disabled={busy || !agree || n <= 0 || !memo.trim() || targets === 0} onClick={submit} className={adminBtn.primary}>
        {busy ? "지급 중…" : "적립금 지급"}
      </button>
      <ErrorNote error={error} />
      {done && <p className="text-[13px] text-[#18794e]">{done}</p>}
    </section>
  );
}