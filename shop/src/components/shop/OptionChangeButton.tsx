"use client";

// 주문 상품 옵션 변경 (고객). 배송 전 상품을 같은 가격의 다른 옵션(색상·사이즈 등)으로 바꾼다.
// 바뀐 주문 상세는 'order:changed' 이벤트로 알린다 (비회원 주문조회 화면은 이 이벤트로 다시 그린다. 마이페이지는 새로고침)
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, ApiError } from "@/lib/client/api";
import type { OrderDetail } from "@/lib/shop-types";

type Info = {
  itemId: number;
  optionName: string;
  blocked: string | null;
  choices: { variantId: number; optionName: string; current: boolean; disabled: string | null }[];
};

export const ORDER_CHANGED_EVENT = "order:changed";

export function OptionChangeButton({ orderNo, itemId }: { orderNo: string; itemId: number }) {
  const router = useRouter();
  const [info, setInfo] = useState<Info | null>(null);
  const [pick, setPick] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const url = `/api/orders/${encodeURIComponent(orderNo)}/option`;

  async function open() {
    setBusy(true);
    setMsg(null);
    try {
      const { info } = await api<{ info: Info }>(`${url}?itemId=${itemId}`);
      setInfo(info);
      setPick(null);
    } catch (e) {
      setMsg({ ok: false, text: e instanceof ApiError ? e.message : "잠시 후 다시 시도해 주세요." });
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!info || pick == null) return;
    const cur = info.choices.find((c) => c.current);
    const next = info.choices.find((c) => c.variantId === pick);
    if (!cur || !next || !confirm(`옵션을 '${info.optionName || cur.optionName}'에서 '${next.optionName}'(으)로 바꿀까요?`)) return;
    setBusy(true);
    try {
      const { order } = await api<{ order: OrderDetail }>(url, { body: { itemId, fromVariantId: cur.variantId, toVariantId: pick } });
      setInfo(null);
      setMsg({ ok: true, text: `옵션을 '${next.optionName}'(으)로 바꿨습니다.` });
      window.dispatchEvent(new CustomEvent(ORDER_CHANGED_EVENT, { detail: order }));
      router.refresh();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof ApiError ? e.message : "잠시 후 다시 시도해 주세요." });
    } finally {
      setBusy(false);
    }
  }

  const note = msg && (
    <p role={msg.ok ? "status" : "alert"} className={`mt-1 text-[12px] ${msg.ok ? "text-brand" : "text-[#e5484d]"}`}>
      {msg.text}
    </p>
  );
  if (!info) {
    return (
      <div className="mt-1.5">
        <button type="button" disabled={busy} onClick={open} className="inline-flex min-h-9 items-center rounded-md border border-line px-3 text-[12px] font-semibold text-ink hover:border-ink disabled:text-[#aaa]">
          {busy ? "불러오는 중…" : "옵션 변경"}
        </button>
        {note}
      </div>
    );
  }
  return (
    <div className="mt-2 rounded-lg border border-line bg-[#fafafa] p-3">
      {info.blocked ? (
        <p className="text-[12px] text-[#e5484d]">{info.blocked}</p>
      ) : (
        <fieldset>
          <legend className="mb-2 text-[12px] leading-5 text-sub">바꿀 옵션을 고르세요. 배송 전에만 바꿀 수 있고, 가격이 같은 옵션만 고를 수 있습니다.</legend>
          <ul>
            {info.choices.map((c) => (
              <li key={c.variantId}>
                <label className={`flex min-h-9 items-center gap-2 text-[13px] ${c.disabled ? "text-[#aaa]" : "cursor-pointer text-ink"}`}>
                  <input
                    type="radio"
                    name={`opt-${itemId}`}
                    disabled={!!c.disabled || busy}
                    checked={pick === c.variantId}
                    onChange={() => setPick(c.variantId)}
                    className="h-4 w-4 shrink-0 accent-brand"
                  />
                  <span className="min-w-0 break-words">{c.optionName}</span>
                  {c.disabled && <span className="shrink-0 text-[11px]">({c.disabled})</span>}
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
      )}
      <div className="mt-3 flex gap-1.5">
        {!info.blocked && (
          <button type="button" disabled={busy || pick == null} onClick={save} className="inline-flex min-h-9 items-center rounded-md bg-ink px-3 text-[12px] font-bold text-white disabled:bg-[#c8c8c8]">
            {busy ? "바꾸는 중…" : "이 옵션으로 변경"}
          </button>
        )}
        <button type="button" disabled={busy} onClick={() => setInfo(null)} className="inline-flex min-h-9 items-center rounded-md border border-line bg-white px-3 text-[12px] font-semibold text-ink">
          닫기
        </button>
      </div>
      {note}
    </div>
  );
}
