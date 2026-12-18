"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ApiError, api } from "@/lib/client/api";
import { btn } from "./ui";

type Zone = {
  id: number;
  name: string;
  description: string;
  summary: string;
  period: { startsAt?: string; endsAt?: string; days?: number };
  downMode: string;
  inactiveDays: number;
  left: number | null;
  state: "ok" | "have" | "soldout" | "notEligible" | "login";
};

const dt = (iso: string) => new Date(iso).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" });
const stateText = { ok: "쿠폰 받기", have: "받은 쿠폰", soldout: "모두 소진", notEligible: "대상 아님", login: "로그인하고 받기" } as const;

/** 쿠폰존: 고객이 직접 받는 쿠폰 */
export function CouponZone() {
  const [list, setList] = useState<Zone[] | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = () =>
    api<{ coupons: Zone[] }>("/api/coupons")
      .then((r) => setList(r.coupons))
      .catch(() => setList([]));
  useEffect(() => {
    load();
  }, []);

  async function take(c: Zone) {
    setBusy(c.id);
    setMsg(null);
    try {
      await api(`/api/coupons/${c.id}/download`, { method: "POST" });
      setMsg({ ok: true, text: `'${c.name}' 쿠폰을 받았습니다. 마이페이지 쿠폰함에서 볼 수 있습니다.` });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof ApiError ? e.message : "쿠폰을 받지 못했습니다." });
    } finally {
      setBusy(null);
      load();
    }
  }

  if (!list) return <p className="py-16 text-center text-[14px] text-sub">불러오는 중…</p>;
  return (
    <div className="space-y-4 pb-16">
      {msg && (
        <p role="status" className={`rounded-lg px-4 py-3 text-[13px] ${msg.ok ? "bg-brand-soft text-brand" : "bg-[#fff0f0] text-[#e5484d]"}`}>
          {msg.text}
        </p>
      )}
      {list.length === 0 ? (
        <p className="py-16 text-center text-[14px] text-sub">지금 받을 수 있는 쿠폰이 없습니다.</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {list.map((c) => (
            <li key={c.id} className="flex flex-col rounded-xl border border-brand/30 bg-white px-5 py-4">
              <p className="text-[16px] font-bold text-ink">{c.name}</p>
              {c.description && <p className="mt-0.5 text-[13px] text-sub">{c.description}</p>}
              <p className="mt-2 text-[13px] font-semibold text-brand">{c.summary}</p>
              <p className="mt-1 text-[12px] text-sub">
                {c.period.days ? `받은 날부터 ${c.period.days}일` : `${dt(c.period.startsAt!)} ~ ${dt(c.period.endsAt!)}`}
                {c.downMode === "inactive" && ` · 최근 ${c.inactiveDays}일 구매 없는 회원`}
                {c.left !== null && ` · 남은 수량 ${c.left.toLocaleString()}장`}
              </p>
              <div className="mt-3">
                {c.state === "login" ? (
                  <Link href="/login?next=/coupons" className={`${btn.outline} h-10 w-full text-[13px]`}>
                    {stateText.login}
                  </Link>
                ) : (
                  <button type="button" disabled={c.state !== "ok" || busy === c.id} onClick={() => take(c)} className={`${btn.brand} h-10 w-full text-[13px]`}>
                    {busy === c.id ? "받는 중…" : stateText[c.state]}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
