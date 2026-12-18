"use client";

import { useState } from "react";
import { api } from "@/lib/client/api";
import { SearchPick } from "./SearchPick";
import { adminBtn, adminInput } from "./ui";
import { ErrorNote, useAdminAction } from "./useAdminAction";

type M = { id: number; name: string; email: string };

/** 적립금 개별 지급·차감 (point_update). 차감은 쓸 수 있는 잔액까지만 */
export function PointGrantForm() {
  const { busy, error, run } = useAdminAction();
  const [m, setM] = useState<M | null>(null);
  const [sign, setSign] = useState<1 | -1>(1);
  const [amount, setAmount] = useState("");
  const [memo, setMemo] = useState("");
  const [done, setDone] = useState<string | null>(null);

  async function submit() {
    if (!m) return;
    setDone(null);
    const delta = sign * (Number(amount) || 0);
    const ok = await run(() => api(`/api/admin/members/${m.id}/points`, { body: { delta, memo } }));
    if (ok) {
      setDone(`${m.name}님에게 ${delta > 0 ? "지급" : "차감"} ${Math.abs(delta).toLocaleString()}원`);
      setAmount("");
      setMemo("");
    }
  }

  return (
    <section className="space-y-3 rounded-xl border border-line bg-white p-5">
      <p className="text-[14px] font-bold text-ink">적립금 지급·차감</p>
      {m ? (
        <div className="flex items-center gap-2 text-[13px]">
          <span className="font-semibold text-ink">
            {m.name} ({m.email}) #{m.id}
          </span>
          <button type="button" onClick={() => setM(null)} className={adminBtn.small}>
            바꾸기
          </button>
        </div>
      ) : (
        <SearchPick<M> endpoint="/api/admin/points/members" placeholder="회원 이름·이메일·휴대폰으로 검색" render={(x) => `${x.name} (${x.email}) #${x.id}`} onPick={setM} />
      )}
      <div className="grid gap-2 md:grid-cols-[120px_160px_1fr_auto]">
        <select value={sign} onChange={(e) => setSign(Number(e.target.value) as 1 | -1)} aria-label="지급·차감" className={adminInput}>
          <option value={1}>지급</option>
          <option value={-1}>차감</option>
        </select>
        <input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))} placeholder="금액 (원)" aria-label="금액" className={adminInput} />
        <input value={memo} maxLength={100} onChange={(e) => setMemo(e.target.value)} placeholder="내용 (고객에게 보입니다)" aria-label="내용" className={adminInput} />
        <button type="button" disabled={busy || !m || !amount || !memo.trim()} onClick={submit} className={adminBtn.primary}>
          {sign > 0 ? "지급" : "차감"}
        </button>
      </div>
      <ErrorNote error={error} />
      {done && <p className="text-[13px] text-[#18794e]">{done} 했습니다.</p>}
    </section>
  );
}
