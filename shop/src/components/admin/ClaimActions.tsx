"use client";

// 취소·반품·교환 신청 처리 (관리자). 버튼을 누르면 그 자리에서 안내와 입력 칸이 열리고, 한 번 더 눌러야 처리된다 (브라우저 확인창을 쓰지 않는다).
// - 취소 신청 승인: 신청한 상품을 바로 취소한다 (주문 상세에서 상품을 '취소'로 바꾸는 것과 같다)
// - 반품 신청: 승인 = 회수 진행(주문은 그대로), 완료 = 상품을 '반품'으로
// - 교환 신청: 표시만 한다. 교환은 교환 처리 창에서 접수한다
// 환불은 여기서 하지 않는다. 환불액·배송비 칸은 고객에게 알려 주는 값이고, 실제 환불은 주문 상세에서 한다.
import Link from "next/link";
import { useId, useState } from "react";
import { api } from "@/lib/client/api";
import { claimTypeLabel, type ClaimStatus, type ClaimType } from "@/lib/claims";
import { won } from "@/lib/format";
import { adminBtn, adminInput } from "./ui";
import { ErrorNote, useAdminAction } from "./useAdminAction";

type Mode = "approve" | "reject" | "complete";

type Props = {
  id: number;
  type: ClaimType;
  status: ClaimStatus;
  orderNo: string;
  /** 신청한 주문상품 (교환 처리 창에 미리 체크한다) */
  itemIds: number[];
  answer: string;
  refundAmount: number;
  returnFee: number;
  /** 설정의 반품 배송비 (편도). 배송비 칸의 안내로 쓴다 */
  defaultReturnFee: number;
};

const digits = (v: string) => v.replace(/\D/g, "").slice(0, 9);

const GUIDE: Record<Mode, Record<ClaimType, string>> = {
  approve: {
    cancel: "승인하면 신청한 상품이 바로 취소됩니다. 재고·적립금·주문 상태는 주문 상세에서 상품을 취소할 때와 똑같이 처리됩니다. 환불은 승인 뒤 주문 상세에서 하세요.",
    return: "승인하면 '회수 진행'으로 표시되고 고객에게 안내 메일이 갑니다. 주문은 아직 바뀌지 않습니다. 상품을 돌려받은 뒤 완료 처리하세요.",
    exchange: "승인하면 고객에게 안내 메일이 갑니다. 주문은 바뀌지 않습니다. 실제 교환은 교환 처리 창에서 접수하세요.",
  },
  reject: {
    cancel: "거절 사유는 고객에게 그대로 보이고 메일로도 갑니다.",
    return: "거절 사유는 고객에게 그대로 보이고 메일로도 갑니다.",
    exchange: "거절 사유는 고객에게 그대로 보이고 메일로도 갑니다.",
  },
  complete: {
    cancel: "환불까지 마쳤으면 완료 처리하세요. 주문은 바뀌지 않고 고객에게 완료 메일이 갑니다.",
    return: "완료하면 신청한 상품이 '반품'으로 바뀝니다 (재고를 되돌리고 금액을 다시 계산합니다 — 주문 상세에서 반품 처리할 때와 같습니다). 환불은 주문 상세에서 하세요.",
    exchange: "교환 처리 창에서 교환을 접수했으면 완료 처리하세요. 주문은 바뀌지 않고 고객에게 완료 메일이 갑니다.",
  },
};

const WORD: Record<Mode, string> = { approve: "승인", reject: "거절", complete: "완료 처리" };

export function ClaimActions({ id, type, status, orderNo, itemIds, answer: savedAnswer, refundAmount: savedRefund, returnFee: savedFee, defaultReturnFee }: Props) {
  const uid = useId();
  const { busy, error, setError, run } = useAdminAction();
  const [mode, setMode] = useState<Mode | null>(null);
  const [answer, setAnswer] = useState("");
  const [refund, setRefund] = useState(savedRefund ? String(savedRefund) : "");
  const [fee, setFee] = useState(savedFee ? String(savedFee) : "");
  const [result, setResult] = useState<string | null>(null);

  const orderHref = `/admin/orders/${encodeURIComponent(orderNo)}`;
  const exchangeHref = `/admin/exchange/${encodeURIComponent(orderNo)}${itemIds.length ? `?items=${itemIds.join(",")}` : ""}`;
  const canApprove = status === "requested";
  const canComplete = status === "approved";
  // 승인한 취소 신청은 이미 상품을 취소했으므로 거절로 되돌리지 않는다
  const canReject = status === "requested" || (status === "approved" && type !== "cancel");
  const showMoney = mode === "complete" || (mode === "approve" && type !== "exchange");
  const showFee = mode !== "reject" && type !== "cancel";

  function open(m: Mode) {
    setError(null);
    setResult(null);
    setAnswer(m === "reject" ? "" : savedAnswer);
    setMode(m);
  }

  async function submit() {
    if (!mode) return;
    if (mode === "reject" && !answer.trim()) return setError("거절 사유를 입력하세요. 고객에게 그대로 보입니다.");
    const out = { misu: 0 };
    const ok = await run(async () => {
      out.misu = (
        await api<{ misu: number }>(`/api/admin/claims/${id}`, {
        method: "PATCH",
        body: {
          action: mode,
          answer,
          ...(mode !== "reject" && showMoney && refund !== "" ? { refundAmount: Number(refund) } : {}),
          ...(showFee && fee !== "" ? { returnFee: Number(fee) } : {}),
        },
        })
      ).misu;
    });
    if (!ok) return;
    const misu = out.misu;
    setResult(
      `${WORD[mode]}했습니다.` +
        (misu < 0 && mode !== "reject" ? ` 이 주문에 돌려줄 금액이 ${won(-misu)} 있습니다. 주문 상세에서 환불하세요.` : "") +
        (mode === "approve" && type === "exchange" ? " 교환 처리 창에서 교환을 접수하세요." : ""),
    );
    setMode(null);
  }

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap gap-1.5">
        {canApprove && (
          <button type="button" disabled={busy} aria-expanded={mode === "approve"} onClick={() => open("approve")} className={adminBtn.small}>
            승인
          </button>
        )}
        {canComplete && (
          <button type="button" disabled={busy} aria-expanded={mode === "complete"} onClick={() => open("complete")} className={adminBtn.small}>
            완료 처리
          </button>
        )}
        {canReject && (
          <button type="button" disabled={busy} aria-expanded={mode === "reject"} onClick={() => open("reject")} className={`${adminBtn.small} text-[#d93036]`}>
            거절
          </button>
        )}
        {type === "exchange" && status === "approved" && (
          <Link href={exchangeHref} target="_blank" className={adminBtn.small}>
            교환 처리 창 열기<span className="sr-only"> (새 창)</span>
          </Link>
        )}
        <Link href={orderHref} className={adminBtn.small}>
          주문 상세·환불
        </Link>
      </div>

      {mode && (
        <div role="group" aria-label={`${claimTypeLabel[type]} 신청 ${WORD[mode]}`} className="space-y-3 rounded-lg border border-line bg-[#fafafa] p-3.5">
          <p className="text-[12px] leading-5 text-sub">{GUIDE[mode][type]}</p>
          <div>
            <label htmlFor={`${uid}-answer`} className="mb-1 block text-[12px] font-semibold text-ink">
              {mode === "reject" ? "거절 사유 (필수 · 고객에게 보임)" : "고객 안내 (선택 · 고객에게 보임)"}
            </label>
            <textarea
              id={`${uid}-answer`}
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              rows={3}
              maxLength={1000}
              placeholder={mode === "reject" ? "예: 사용한 흔적이 있어 반품을 받을 수 없습니다." : type === "cancel" ? "예: 영업일 기준 3일 안에 환불됩니다." : "예: 내일 택배 기사님이 방문합니다. 받으신 상자에 넣어 주세요."}
              className={`${adminInput} h-auto py-2 leading-5`}
            />
          </div>
          {(showMoney || showFee) && (
            <div className="grid gap-3 sm:grid-cols-2">
              {showMoney && (
                <div>
                  <label htmlFor={`${uid}-refund`} className="mb-1 block text-[12px] font-semibold text-ink">
                    환불 금액 안내 (원 · 선택)
                  </label>
                  <input id={`${uid}-refund`} inputMode="numeric" value={refund} onChange={(e) => setRefund(digits(e.target.value))} placeholder="고객에게 알려 줄 금액" className={adminInput} />
                </div>
              )}
              {showFee && (
                <div>
                  <label htmlFor={`${uid}-fee`} className="mb-1 block text-[12px] font-semibold text-ink">
                    고객 부담 {type === "exchange" ? "교환" : "반품"} 배송비 (원 · 선택)
                  </label>
                  <input
                    id={`${uid}-fee`}
                    inputMode="numeric"
                    value={fee}
                    onChange={(e) => setFee(digits(e.target.value))}
                    placeholder={defaultReturnFee > 0 ? `편도 ${defaultReturnFee.toLocaleString()}원 기준` : "0"}
                    className={adminInput}
                  />
                </div>
              )}
              <p className="text-[12px] leading-5 text-sub sm:col-span-2">금액 칸은 고객에게 알려 주는 값입니다. 실제 환불은 주문 상세의 환불에서 합니다.</p>
            </div>
          )}
          <div className="flex flex-wrap gap-1.5">
            <button type="button" disabled={busy} onClick={submit} className={mode === "reject" ? adminBtn.danger : adminBtn.primary}>
              {busy ? "처리하는 중…" : `${WORD[mode]}하기`}
            </button>
            <button type="button" disabled={busy} onClick={() => setMode(null)} className={adminBtn.outline}>
              닫기
            </button>
          </div>
        </div>
      )}
      <ErrorNote error={error} />
      {result && (
        <p role="status" className="rounded-lg bg-[#e9f8ef] px-3 py-2 text-[13px] text-[#18794e]">
          {result}
        </p>
      )}
    </div>
  );
}
