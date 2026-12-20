"use client";

import { useState } from "react";
import { api } from "@/lib/client/api";
import { SearchPick } from "./SearchPick";
import { adminBtn, adminInput } from "./ui";
import { ErrorNote, useAdminAction } from "./useAdminAction";

type M = { id: number; name: string; email: string };

/** 쿠폰 지급: ① 쿠폰 고르기 → ② 회원 찾아 담기 → ③ 지급 */
export function CouponGiveForm({ coupons }: { coupons: { id: number; name: string }[] }) {
  const { busy, error, setError, run } = useAdminAction();
  const [couponId, setCouponId] = useState("");
  const [members, setMembers] = useState<M[]>([]);
  const [done, setDone] = useState<string | null>(null);

  async function submit() {
    setDone(null);
    const left: M[] = [];
    let given = 0;
    let firstError: string | null = null;
    // 한 명씩 지급한다. 실패한 회원은 목록에 남긴다
    await run(async () => {
      for (const m of members) {
        try {
          await api(`/api/admin/members/${m.id}/coupons`, { body: { couponId: Number(couponId) } });
          given++;
        } catch (e) {
          left.push(m);
          firstError ??= e instanceof Error ? e.message : "지급하지 못했습니다.";
        }
      }
    });
    setMembers(left);
    if (given) setDone(`${given.toLocaleString()}명에게 지급했습니다.`);
    if (firstError) setError(`${left.length}명에게는 지급하지 못했습니다: ${firstError}`);
  }

  if (coupons.length === 0) return <p className="rounded-xl border border-line bg-white py-12 text-center text-[13px] text-sub">먼저 [쿠폰 만들기]에서 쿠폰을 만들어 주세요.</p>;

  return (
    <section className="space-y-4 rounded-xl border border-line bg-white p-5">
      <div className="space-y-1.5">
        <p className="text-[13px] font-semibold text-ink">① 쿠폰 고르기</p>
        <select value={couponId} onChange={(e) => setCouponId(e.target.value)} aria-label="쿠폰" className={`${adminInput} max-w-[420px]`}>
          <option value="">쿠폰을 고르세요</option>
          {coupons.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-1.5">
        <p className="text-[13px] font-semibold text-ink">② 회원 찾아 담기</p>
        <SearchPick<M>
          endpoint="/api/admin/points/members"
          placeholder="회원 이름·이메일·휴대폰으로 검색"
          render={(x) => `${x.name} (${x.email}) #${x.id}`}
          onPick={(x) => setMembers((p) => (p.some((m) => m.id === x.id) ? p : [...p, x]))}
          disabledIds={members.map((m) => m.id)}
        />
        {members.length > 0 && (
          <ul className="flex flex-wrap gap-1.5 pt-1">
            {members.map((m) => (
              <li key={m.id} className="flex items-center gap-1.5 rounded-full border border-line bg-[#fafafa] py-1 pr-1.5 pl-3 text-[12px] text-ink">
                {m.name} #{m.id}
                <button type="button" aria-label={`${m.name} 빼기`} onClick={() => setMembers((p) => p.filter((x) => x.id !== m.id))} className="grid h-5 w-5 place-items-center rounded-full text-sub hover:bg-[#ececef] hover:text-ink">
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <button type="button" disabled={busy || !couponId || members.length === 0} onClick={submit} className={adminBtn.primary}>
        {busy ? "지급 중…" : `③ ${members.length ? `${members.length}명에게 ` : ""}지급`}
      </button>
      <ErrorNote error={error} />
      {done && <p className="text-[13px] text-[#18794e]">{done}</p>}
    </section>
  );
}