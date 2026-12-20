"use client";

// 주문 상품 옵션 변경 (관리자). 배송 전 상품을 같은 상품의 다른 옵션으로 바꾼다.
// 가격이 다른 옵션도 고를 수 있고, 바꾸면 미수금이 다시 계산된다.
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, ApiError } from "@/lib/client/api";
import { won } from "@/lib/format";
import Modal from "./Modal";
import { adminBtn } from "./ui";

type Choice = { variantId: number; optionName: string; unitPrice: number; priceDiff: number; current: boolean; disabled: string | null };
type Info = {
  productName: string;
  optionName: string;
  quantity: number;
  unitPrice: number;
  blocked: string | null;
  choices: Choice[];
};

const signed = (n: number) => `${n > 0 ? "+" : "-"}${won(Math.abs(n))}`;

export default function OptionChangeButton({ orderNo, itemId }: { orderNo: string; itemId: number }) {
  const router = useRouter();
  const [info, setInfo] = useState<Info | null>(null);
  const [pick, setPick] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const url = `/api/admin/orders/${encodeURIComponent(orderNo)}/option`;

  async function load() {
    if (busy) return;
    setBusy(true);
    setError(null);
    setInfo(null);
    setPick(null);
    try {
      const { info } = await api<{ info: Info }>(`${url}?itemId=${itemId}`);
      setInfo(info);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "불러오지 못했습니다. 잠시 뒤 다시 해 주세요.");
    } finally {
      setBusy(false);
      setOpen(true);
    }
  }

  const cur = info?.choices.find((c) => c.current);
  const next = info?.choices.find((c) => c.variantId === pick);
  const diff = info && next ? next.priceDiff * info.quantity : 0;

  async function save() {
    if (!info || !cur || !next) return;
    setBusy(true);
    setError(null);
    try {
      await api(url, { body: { itemId, fromVariantId: cur.variantId, toVariantId: next.variantId } });
      setOpen(false);
      router.refresh();
    } catch (e) {
      // 그 사이 재고나 주문 상태가 바뀌었을 수 있다
      setError(e instanceof ApiError ? e.message : "처리하지 못했습니다. 잠시 뒤 다시 해 주세요.");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  const close = () => setOpen(false);
  const blocked = info?.blocked ?? (info && !info.choices.some((c) => !c.current && !c.disabled) ? "바꿀 수 있는 다른 옵션이 없습니다." : null);

  return (
    <>
      <button type="button" disabled={busy} onClick={load} aria-haspopup="dialog" className={`${adminBtn.small} mt-1`}>
        {busy && !open ? "확인 중…" : "옵션 변경"}
      </button>
      {open && (
        <Modal
          title="옵션 변경"
          onClose={close}
          busy={busy}
          footer={
            info && !blocked ? (
              <>
                <button type="button" disabled={busy} onClick={close} className={adminBtn.outline}>
                  닫기
                </button>
                <button type="button" disabled={busy || !next} onClick={save} className={adminBtn.primary}>
                  {busy ? "처리 중…" : "이 옵션으로 변경"}
                </button>
              </>
            ) : (
              <button type="button" onClick={close} className={adminBtn.primary}>
                확인
              </button>
            )
          }
        >
          {info && (
            <p className="mb-3">
              <b>{info.productName}</b>
              <span className="block text-sub">
                지금 옵션 {info.optionName || "-"} · {info.quantity}개 · 개당 {won(info.unitPrice)}
              </span>
            </p>
          )}
          {info && blocked && <p role="alert">{blocked}</p>}
          {info && !blocked && (
            <fieldset disabled={busy}>
              <legend className="mb-1.5 text-[12px] font-bold text-sub">바꿀 옵션</legend>
              <ul className="max-h-[280px] divide-y divide-line overflow-y-auto rounded-lg border border-line">
                {info.choices
                  .filter((c) => !c.current)
                  .map((c) => (
                    <li key={c.variantId}>
                      <label className={`flex min-h-11 items-center gap-2.5 px-3 py-2 ${c.disabled ? "text-[#aaa]" : "cursor-pointer hover:bg-[#fafafa]"}`}>
                        <input type="radio" name={`option-${itemId}`} disabled={!!c.disabled} checked={pick === c.variantId} onChange={() => setPick(c.variantId)} />
                        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                          {c.optionName}
                          {c.disabled && <span className="block text-[12px]">{c.disabled}</span>}
                        </span>
                        {c.priceDiff !== 0 && (
                          <span className="shrink-0 text-[12px] text-sub">
                            개당 {signed(c.priceDiff)}
                            {info.quantity > 1 ? ` × ${info.quantity}` : ""}
                          </span>
                        )}
                      </label>
                    </li>
                  ))}
              </ul>
              {next && (
                <p className="mt-3 rounded-lg bg-[#f8f8fa] px-3 py-2" role="status">
                  {diff ? (
                    <>
                      주문 금액이 <b className={diff > 0 ? "text-[#b25e00]" : "text-[#d93036]"}>{signed(diff)}</b> 바뀌고 미수금이 다시 계산됩니다. 이미 결제한 주문이면{" "}
                      {diff > 0 ? "추가 결제" : "차액 환불"}는 따로 처리해야 합니다.
                    </>
                  ) : (
                    "가격은 그대로입니다."
                  )}
                </p>
              )}
              <p className="mt-2 text-[12px] text-sub">재고는 자동으로 옮겨집니다. 고객에게는 알림이 가지 않습니다.</p>
            </fieldset>
          )}
          {error && (
            <p role="alert" className="mt-3 rounded-lg bg-[#fff0f0] px-3 py-2 text-[#d93036]">
              {error}
            </p>
          )}
        </Modal>
      )}
    </>
  );
}
