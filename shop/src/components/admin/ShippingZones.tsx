"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { api, ApiError } from "@/lib/client/api";
import { won } from "@/lib/format";
import { adminBtn, adminInput } from "./ui";

type Zone = { id: number; name: string; zipFrom: string; zipTo: string; fee: number };

export function ShippingZones({ zones, canEdit }: { zones: Zone[]; canEdit: boolean }) {
  const router = useRouter();
  const [form, setForm] = useState({ name: "", zipFrom: "", zipTo: "", fee: "3000" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fail = (e: unknown) =>
    setError(
      e instanceof ApiError
        ? e.code === "VALIDATION_ERROR" && Array.isArray(e.details) && e.details[0]?.message
          ? String(e.details[0].message)
          : e.message
        : "처리하지 못했습니다.",
    );

  async function add(ev: FormEvent) {
    ev.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/api/admin/shipping-zones", { body: { ...form, zipTo: form.zipTo || form.zipFrom, fee: Number(form.fee) } });
      setForm({ name: "", zipFrom: "", zipTo: "", fee: form.fee });
      router.refresh();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  async function remove(z: Zone) {
    if (!window.confirm(`'${z.name}' (${z.zipFrom}~${z.zipTo}) 구간을 지울까요?`)) return;
    setError(null);
    try {
      await api(`/api/admin/shipping-zones/${z.id}`, { method: "DELETE" });
      router.refresh();
    } catch (e) {
      fail(e);
    }
  }

  return (
    <section className="rounded-xl border border-line bg-white">
      <h2 className="border-b border-line px-5 py-3.5 text-[14px] font-bold text-ink">도서산간 추가배송비</h2>
      <div className="p-5">
        <table className="w-full text-[13px]">
          <thead className="text-left text-[12px] text-sub">
            <tr>
              <th className="pb-2 font-semibold">지역</th>
              <th className="pb-2 font-semibold">우편번호</th>
              <th className="pb-2 text-right font-semibold">추가 금액</th>
              {canEdit && <th className="pb-2" />}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {zones.map((z) => (
              <tr key={z.id}>
                <td className="py-2.5 font-semibold text-ink">{z.name}</td>
                <td className="py-2.5 font-mono text-ink">
                  {z.zipFrom}
                  {z.zipTo !== z.zipFrom && ` ~ ${z.zipTo}`}
                </td>
                <td className="py-2.5 text-right text-ink">+{won(z.fee)}</td>
                {canEdit && (
                  <td className="py-2.5 text-right">
                    <button type="button" onClick={() => remove(z)} className="text-[12px] text-[#d93036] hover:underline">
                      삭제
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        {zones.length === 0 && <p className="py-8 text-center text-[13px] text-sub">등록된 구간이 없습니다. 모든 지역이 기본 배송비입니다.</p>}

        {canEdit ? (
          <form onSubmit={add} className="mt-5 space-y-2 border-t border-line pt-5">
            <p className="text-[13px] font-semibold text-ink">구간 추가</p>
            <div className="grid grid-cols-2 gap-2 md:grid-cols-[1fr_110px_110px_110px_auto]">
              <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} aria-label="지역 이름" placeholder="지역 이름 (예: 신안 도서)" className={`${adminInput} col-span-2 md:col-span-1`} />
              <input required inputMode="numeric" maxLength={5} value={form.zipFrom} onChange={(e) => setForm({ ...form, zipFrom: e.target.value.replace(/\D/g, "") })} aria-label="시작 우편번호" placeholder="시작 우편번호" className={adminInput} />
              <input inputMode="numeric" maxLength={5} value={form.zipTo} onChange={(e) => setForm({ ...form, zipTo: e.target.value.replace(/\D/g, "") })} aria-label="끝 우편번호" placeholder="끝 (같으면 비움)" className={adminInput} />
              <input required type="number" min={0} step={500} value={form.fee} onChange={(e) => setForm({ ...form, fee: e.target.value })} aria-label="추가 금액" className={adminInput} />
              <button disabled={busy} className={adminBtn.primary}>
                {busy ? "추가 중…" : "추가"}
              </button>
            </div>
            <p className="text-[12px] text-sub">이용하는 택배사의 도서산간 우편번호 목록을 기준으로 입력하세요. 구간이 겹치면 더 비싼 금액이 적용됩니다.</p>
          </form>
        ) : (
          <p className="mt-4 text-[12px] text-sub">구간 수정은 대표 관리자(owner)만 할 수 있습니다.</p>
        )}
        {error && (
          <p role="alert" className="mt-3 rounded-lg bg-[#fff0f0] px-3 py-2 text-[13px] text-[#d93036]">
            {error}
          </p>
        )}
      </div>
    </section>
  );
}
