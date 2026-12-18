"use client";

// 결제사로 받은 결제의 환불 (전액·부분). 주문 상세의 결제상세 칸에 들어간다.
// - 환불 창을 열 때 요청 키를 하나 만들고, 그 창에서 다시 눌러도 같은 키로 보낸다 (두 번 눌러도 한 번만 환불된다).
// - 결제사 응답을 받지 못한 환불은 '확인 중'으로 남는다. [다시 확인]이 같은 키로 이어서 확인한다.
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, ApiError } from "@/lib/client/api";
import { won } from "@/lib/format";
import Modal from "./Modal";
import { adminBtn, adminInput, fmtDate } from "./ui";

export type RefundPayment = {
  id: number;
  label: string;
  demo: boolean;
  applied: boolean;
  amount: number;
  status: string;
  approvedAt: string | null;
  cancelledAmount: number;
  refundable: number;
  cancels: { id: number; amount: number; reason: string; status: string; error: string | null; idempotencyKey: string; createdAt: string; adminName: string | null }[];
};
type Result = { state: "done"; amount: number } | { state: "pending"; message: string };

const STATUS: Record<string, string> = { DONE: "결제 완료", PARTIAL_CANCELED: "부분 환불", CANCELED: "전액 환불" };
const CANCEL_STATUS: Record<string, string> = { done: "완료", pending: "확인 중", failed: "실패" };
const digits = (v: string) => v.replace(/\D/g, "").replace(/^0+(?=\d)/, "");

const newKey = () => `rf_${typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID().replace(/-/g, "") : `${Date.now()}${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`}`;

const failText = (e: unknown) =>
  e instanceof ApiError ? (e.code === "VALIDATION_ERROR" && Array.isArray(e.details) && e.details[0]?.message ? String(e.details[0].message) : e.message) : "환불을 처리하지 못했습니다. 잠시 뒤 다시 시도해 주세요.";

const DemoTag = () => <span className="rounded bg-[#8a5a00] px-1.5 py-0.5 text-[11px] font-bold text-white">데모 결제</span>;

export function RefundPanel({ orderNo, payments: initial, canRefund }: { orderNo: string; payments: RefundPayment[]; canRefund: boolean }) {
  const router = useRouter();
  const [payments, setPayments] = useState(initial);
  const [open, setOpen] = useState<{ payment: RefundPayment; key: string } | null>(null);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  async function send(body: { paymentId: number; amount: number; reason: string; idempotencyKey: string }) {
    const res = await api<{ result: Result; payments: RefundPayment[] }>(`/api/admin/orders/${encodeURIComponent(orderNo)}/refund`, { body });
    setPayments(res.payments.filter((p) => initial.some((x) => x.id === p.id)));
    router.refresh();
    return res.result;
  }

  function start(payment: RefundPayment) {
    setOpen({ payment, key: newKey() });
    setAmount(String(payment.refundable));
    setReason("");
    setError(null);
    setNote(null);
  }

  async function submit() {
    if (!open) return;
    const value = Number(amount);
    if (!value) return setError("환불 금액을 입력하세요.");
    if (value > open.payment.refundable) return setError(`환불할 수 있는 금액은 ${won(open.payment.refundable)}까지입니다.`);
    if (!reason.trim()) return setError("환불 사유를 적어 주세요.");
    setBusy(true);
    setError(null);
    try {
      const result = await send({ paymentId: open.payment.id, amount: value, reason: reason.trim(), idempotencyKey: open.key });
      setOpen(null);
      setNote(result.state === "done" ? { ok: true, text: `${won(result.amount)}을 환불했습니다.` } : { ok: false, text: result.message });
    } catch (e) {
      setError(failText(e));
    } finally {
      setBusy(false);
    }
  }

  /** 결과를 모르는 환불을 같은 키로 다시 확인한다 */
  async function recheck(p: RefundPayment, c: RefundPayment["cancels"][number]) {
    setBusy(true);
    setNote(null);
    try {
      const result = await send({ paymentId: p.id, amount: c.amount, reason: c.reason || "환불", idempotencyKey: c.idempotencyKey });
      setNote(result.state === "done" ? { ok: true, text: `${won(result.amount)} 환불이 확인됐습니다.` } : { ok: false, text: result.message });
    } catch (e) {
      setNote({ ok: false, text: failText(e) });
    } finally {
      setBusy(false);
    }
  }

  if (!payments.length) return null;
  const value = Number(amount) || 0;

  return (
    <section aria-label="결제 환불" className="mb-4 space-y-3 border-b border-line pb-4">
      {payments.map((p) => (
        <div key={p.id} className="rounded-lg border border-line p-3 text-[13px]">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <b className="text-ink">{p.label}</b>
            {p.demo && <DemoTag />}
            <span className="text-sub">{STATUS[p.status] ?? p.status}</span>
            <span className="ml-auto font-semibold text-ink">{won(p.amount)}</span>
          </div>
          <p className="mt-1 text-[12px] leading-5 text-sub">
            {p.approvedAt ? `${fmtDate(p.approvedAt)} 승인` : "승인 시각 없음"}
            {p.cancelledAmount > 0 && ` · 환불 ${won(p.cancelledAmount)}`} · 환불 가능 {won(p.refundable)}
          </p>
          {!p.applied && p.refundable > 0 && (
            <p className="mt-2 rounded-md bg-[#fff8f8] px-2.5 py-2 text-[12px] leading-5 text-[#d93036]">
              승인됐지만 주문에 반영하지 못한 결제입니다. 전액 환불한 뒤 위의 &lsquo;환불 완료 표시&rsquo;로 주문을 정리해 주세요.
            </p>
          )}
          {p.cancels.length > 0 && (
            <ul className="mt-2 space-y-1.5 border-t border-line pt-2">
              {p.cancels.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] leading-5">
                  <span className={c.status === "failed" ? "text-sub line-through" : "font-semibold text-ink"}>{won(c.amount)}</span>
                  <span className={c.status === "done" ? "text-[#18794e]" : c.status === "pending" ? "text-[#b25e00]" : "text-[#d93036]"}>{CANCEL_STATUS[c.status] ?? c.status}</span>
                  <span className="min-w-0 text-sub [overflow-wrap:anywhere]">
                    {fmtDate(c.createdAt)}
                    {c.adminName ? ` · ${c.adminName}` : ""}
                    {c.reason ? ` · ${c.reason}` : ""}
                    {c.status === "failed" && c.error ? ` · ${c.error}` : ""}
                  </span>
                  {c.status === "pending" && canRefund && (
                    <button type="button" disabled={busy} onClick={() => recheck(p, c)} className={`${adminBtn.small} ml-auto`}>
                      다시 확인
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {canRefund && p.refundable > 0 && (
            <button type="button" disabled={busy} onClick={() => start(p)} className={`${adminBtn.small} mt-2.5`}>
              환불
            </button>
          )}
        </div>
      ))}
      {!canRefund && payments.some((p) => p.refundable > 0) && <p className="text-[12px] text-sub">환불은 대표 관리자만 할 수 있습니다.</p>}
      {note && (
        <p role={note.ok ? "status" : "alert"} className={`rounded-lg px-3 py-2 text-[12px] leading-5 ${note.ok ? "bg-[#e9f8ef] text-[#18794e]" : "bg-[#fff4e5] text-[#b25e00]"}`}>
          {note.text}
        </p>
      )}

      {open && (
        <Modal
          title={open.payment.demo ? "데모 결제 환불" : "결제 환불"}
          busy={busy}
          onClose={() => setOpen(null)}
          footer={
            <>
              <button type="button" disabled={busy} onClick={() => setOpen(null)} className={adminBtn.outline}>
                닫기
              </button>
              <button type="button" disabled={busy || !value} aria-busy={busy} onClick={submit} className={adminBtn.danger}>
                {busy ? "환불 중…" : `${won(value)} 환불`}
              </button>
            </>
          }
        >
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            {open.payment.demo && (
              <p className="flex items-start gap-2 rounded-lg border border-dashed border-[#e0b84a] bg-[#fff9e9] px-3 py-2.5 text-[12px] leading-5 text-[#8a5a00]">
                <DemoTag />
                <span>연습용 결제입니다. 실제로 돌려주는 돈은 없고 기록만 남습니다.</span>
              </p>
            )}
            <p className="text-sub">
              {open.payment.label} 결제 {won(open.payment.amount)} 가운데 <b className="text-ink">{won(open.payment.refundable)}</b>까지 환불할 수 있습니다.
              {!open.payment.demo && " 환불하면 결제사에 바로 취소를 요청하며 되돌릴 수 없습니다."}
            </p>
            <label className="block">
              <span className="mb-1.5 block text-[13px] font-semibold text-ink">환불 금액 (원)</span>
              <span className="flex gap-2">
                <input inputMode="numeric" value={amount} onChange={(e) => setAmount(digits(e.target.value))} maxLength={10} autoComplete="off" className={`${adminInput} min-w-0 flex-1`} />
                <button type="button" onClick={() => setAmount(String(open.payment.refundable))} className={adminBtn.outline}>
                  전액
                </button>
              </span>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-[13px] font-semibold text-ink">환불 사유</span>
              <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder="예: 고객 요청으로 1개 반품" className={adminInput} />
            </label>
            {error && (
              <p role="alert" className="rounded-lg bg-[#fff0f0] px-3 py-2 text-[13px] text-[#d93036]">
                {error}
              </p>
            )}
          </form>
        </Modal>
      )}
    </section>
  );
}
