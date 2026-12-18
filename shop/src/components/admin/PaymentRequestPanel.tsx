"use client";

// 추가 결제 요청 (주문 상세). 결제를 마친 주문에 더 받을 금액(미수금)이 생겼을 때 고객에게 결제 링크를 보낸다.
// - 금액은 적지 않는다. 보내는 순간의 미수금으로 서버가 정한다.
// - 한 주문에 열린 요청은 하나. 금액이 달라졌으면 취소하고 다시 보낸다.
// - 주문자 이메일이 없으면 메일이 가지 않는다. 그때는 결제 화면 주소를 복사해 고객에게 직접 전한다.
import { useState } from "react";
import { api } from "@/lib/client/api";
import { won } from "@/lib/format";
import { adminBtn, adminInput, fmtDate } from "./ui";
import { ErrorNote, useAdminAction } from "./useAdminAction";

export type PaymentRequestItem = {
  id: number;
  amount: number;
  message: string;
  status: "open" | "paid" | "cancelled";
  path: string | null;
  paidAmount: number | null;
  closeNote: string | null;
  createdAt: string;
  paidAt: string | null;
  closedAt: string | null;
  adminName: string | null;
};

const STATUS: Record<PaymentRequestItem["status"], { label: string; cls: string }> = {
  open: { label: "결제 대기", cls: "bg-[#fff4e5] text-[#b25e00]" },
  paid: { label: "결제됨", cls: "bg-[#e9f8ef] text-[#18794e]" },
  cancelled: { label: "취소", cls: "bg-[#f2f2f2] text-sub" },
};

export function PaymentRequestPanel({
  orderNo,
  canWrite,
  misu,
  canRequest,
  hasEmail,
  requests,
}: {
  orderNo: string;
  canWrite: boolean;
  /** 지금 미수금 (보낼 금액) */
  misu: number;
  /** 지금 새 요청을 보낼 수 있는 주문인지 (결제를 마쳤고 미수금이 있음) */
  canRequest: boolean;
  /** 주문자 이메일이 있는지 (없으면 메일이 가지 않는다) */
  hasEmail: boolean;
  requests: PaymentRequestItem[];
}) {
  const { busy, error, run } = useAdminAction();
  const [message, setMessage] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [copied, setCopied] = useState<"done" | "failed" | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const open = requests.find((r) => r.status === "open") ?? null;
  const past = requests.filter((r) => r.status !== "open");
  const endpoint = `/api/admin/orders/${encodeURIComponent(orderNo)}/payment-request`;

  async function send() {
    setSent(null);
    let mailed = false;
    const ok = await run(async () => {
      ({ mailed } = await api<{ mailed: boolean }>(endpoint, { body: { message } }));
    });
    if (!ok) return;
    setMessage("");
    setSent(mailed ? "고객에게 결제 안내 메일을 보냈습니다." : "요청을 만들었습니다. 주문자 이메일이 없어 메일은 보내지 못했습니다. 아래 결제 화면 주소를 고객에게 직접 전해 주세요.");
  }

  async function cancel(id: number) {
    setSent(null);
    if (await run(() => api(endpoint, { method: "DELETE", body: { id } }))) setConfirming(false);
  }

  async function copy(path: string) {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${path}`);
      setCopied("done");
    } catch {
      setCopied("failed");
    }
    window.setTimeout(() => setCopied(null), 2500);
  }

  return (
    <div className="space-y-3 text-[13px]">
      {open ? (
        <div className="space-y-2 rounded-lg border border-[#f1dfb5] bg-[#fff9e9] p-3">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className={`rounded px-1.5 py-0.5 text-[12px] font-bold ${STATUS.open.cls}`}>{STATUS.open.label}</span>
            <b className="text-ink">{won(open.amount)}</b>
            <span className="text-[12px] text-sub">
              {fmtDate(open.createdAt)} · {open.adminName ?? "삭제된 계정"}
            </span>
          </p>
          {open.message && <p className="whitespace-pre-line text-ink [overflow-wrap:anywhere]">{open.message}</p>}
          {misu > 0 && misu !== open.amount && (
            <p className="text-[12px] leading-5 text-[#8a5a00]">
              지금 미수금은 {won(misu)}입니다. 고객이 결제할 때는 요청 금액과 미수금 가운데 작은 금액({won(Math.min(misu, open.amount))})만 받습니다. 금액을 맞추려면 이 요청을 취소하고 다시 보내세요.
            </p>
          )}
          {open.path && (
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => copy(open.path!)} className={adminBtn.small}>
                결제 화면 주소 복사
              </button>
              <span role="status" className="text-[12px] text-sub">
                {copied === "done" ? "복사했습니다. 문자나 메신저로 고객에게 전할 수 있습니다." : copied === "failed" ? "복사하지 못했습니다. 브라우저에서 복사를 허용해 주세요." : hasEmail ? "메일을 못 받았다고 하면 이 주소를 직접 전해 주세요." : "주문자 이메일이 없어 메일이 가지 않았습니다. 이 주소를 직접 전해 주세요."}
              </span>
            </div>
          )}
          {canWrite &&
            (confirming ? (
              <div className="flex flex-wrap items-center gap-2 border-t border-[#f1dfb5] pt-2">
                <span className="text-ink">이 요청을 취소할까요? 고객이 받은 링크로는 더 결제할 수 없게 됩니다.</span>
                <button type="button" disabled={busy} onClick={() => cancel(open.id)} className={adminBtn.danger}>
                  {busy ? "취소 중…" : "요청 취소"}
                </button>
                <button type="button" disabled={busy} onClick={() => setConfirming(false)} className={adminBtn.outline}>
                  그대로 두기
                </button>
              </div>
            ) : (
              <button type="button" disabled={busy} onClick={() => setConfirming(true)} className={adminBtn.small}>
                요청 취소
              </button>
            ))}
        </div>
      ) : canRequest ? (
        canWrite ? (
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
          >
            <p className="leading-5 text-ink">
              더 받을 금액 <b className="text-[#b25e00]">{won(misu)}</b>을 고객이 직접 결제할 수 있게 결제 링크를 보냅니다.
              {!hasEmail && <span className="block text-[12px] text-[#8a5a00]">주문자 이메일이 없어 메일은 가지 않습니다. 보낸 뒤 결제 화면 주소를 복사해 직접 전해 주세요.</span>}
            </p>
            <label className="block">
              <span className="mb-1 block text-[12px] text-sub">고객에게 보일 안내 (선택)</span>
              <textarea value={message} onChange={(e) => setMessage(e.target.value)} maxLength={500} rows={3} placeholder="예: 교환하신 상품의 차액과 교환 배송비입니다." className={`${adminInput} h-auto py-2`} />
            </label>
            <button type="submit" disabled={busy} aria-busy={busy} className={adminBtn.primary}>
              {busy ? "보내는 중…" : "결제 요청 보내기"}
            </button>
          </form>
        ) : (
          <p className="text-sub">더 받을 금액 {won(misu)}이 있습니다. 추가 결제 요청은 주문을 수정할 수 있는 관리자가 보낼 수 있습니다.</p>
        )
      ) : null}

      {sent && (
        <p role="status" className="rounded-lg bg-[#e9f8ef] px-3 py-2 text-[12px] leading-5 text-[#18794e]">
          {sent}
        </p>
      )}
      <ErrorNote error={error} />

      {past.length > 0 && (
        <ul className="space-y-2 border-t border-line pt-3">
          {past.map((r) => (
            <li key={r.id} className="text-[12px] leading-5">
              <span className={`mr-1.5 rounded px-1.5 py-0.5 font-bold ${STATUS[r.status].cls}`}>{STATUS[r.status].label}</span>
              <b className="text-ink">{won(r.status === "paid" ? (r.paidAmount ?? r.amount) : r.amount)}</b>
              <span className="text-sub">
                {" "}
                · 보냄 {fmtDate(r.createdAt)} ({r.adminName ?? "삭제된 계정"})
                {r.status === "paid" && r.paidAt && ` · 결제 ${fmtDate(r.paidAt)}`}
                {r.status === "cancelled" && r.closedAt && ` · ${fmtDate(r.closedAt)} ${r.closeNote ?? "닫힘"}`}
              </span>
              {r.message && <span className="block whitespace-pre-line text-sub [overflow-wrap:anywhere]">{r.message}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
