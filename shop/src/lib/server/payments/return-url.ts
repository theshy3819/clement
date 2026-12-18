// 결제창에서 돌아온 고객을 보낼 주소와, 결제 화면에 보일 안내 문구.
// 주소에는 정해진 코드만 싣는다 (결제사가 붙여 준 문구나 주소에 적힌 글을 화면에 그대로 옮기지 않는다)
import type { ConfirmOutcome } from "./service";

export const PAY_NOTES = {
  canceled: "결제를 취소했습니다. 다시 결제하거나 다른 결제수단으로 바꿀 수 있어요.",
  declined: "카드사에서 결제를 승인하지 않았습니다. 카드 한도·정보를 확인하거나 다른 카드로 결제해 주세요.",
  failed: "결제가 완료되지 않았어요. 다시 결제하거나 다른 결제수단으로 바꿀 수 있어요.",
  amount: "결제 금액이 주문 금액과 달라 결제를 진행하지 않았습니다. 결제 금액은 청구되지 않습니다. 다시 결제해 주세요.",
  changed: "주문 내용이 바뀌어 결제를 진행하지 않았습니다. 결제 금액은 청구되지 않습니다.",
  stock: "그 사이 품절된 상품이 있어 결제를 진행하지 않았습니다. 결제 금액은 청구되지 않습니다.",
  closed: "이미 닫힌 결제창입니다. 아래 버튼으로 다시 결제해 주세요.",
  voided: "결제를 주문에 반영할 수 없어 승인된 결제를 바로 취소했습니다. 결제 금액은 청구되지 않습니다.",
} as const;
export type PayNote = keyof typeof PAY_NOTES;
export const isPayNote = (v: unknown): v is PayNote => typeof v === "string" && v in PAY_NOTES;

const REJECT_NOTE: Record<string, PayNote> = { AMOUNT_MISMATCH: "amount", ORDER_CHANGED: "changed", STOCK_SHORT: "stock", ATTEMPT_CLOSED: "closed", NOT_APPROVED: "changed" };

/**
 * 결제사가 실패 주소에 붙이는 코드 → 안내.
 * [미확인] 토스페이먼츠 결제창의 실패 코드 전체 목록은 확인하지 못했다. 아는 코드만 가르고 나머지는 일반 안내로 보낸다
 */
export function noteOfFailCode(code: string): PayNote {
  if (code === "PAY_PROCESS_CANCELED" || code === "USER_CANCEL") return "canceled";
  if (code === "REJECT_CARD_COMPANY" || code.startsWith("REJECT_")) return "declined";
  return "failed";
}

const payPath = (orderNo: string, note?: PayNote) => `/order/pay/${encodeURIComponent(orderNo)}?retry=1${note ? `&pg=${note}` : ""}`;

/** 승인 결과에 따라 고객을 보낼 경로 */
export function pathAfterConfirm(out: ConfirmOutcome): string {
  if (out.state === "paid") return `/order/complete?orderNo=${encodeURIComponent(out.orderNo)}`;
  if (!out.orderNo) return "/";
  if (out.state === "voided") return payPath(out.orderNo, "voided");
  // review · unknown 은 결제 화면이 주문 상태를 다시 물어 안내한다
  if (out.state === "review" || out.state === "unknown") return payPath(out.orderNo);
  return payPath(out.orderNo, REJECT_NOTE[out.code] ?? "declined");
}

export const pathAfterFail = (orderNo: string | null, code: string) => (orderNo ? payPath(orderNo, noteOfFailCode(code)) : "/");

// ---- 추가 결제 (추가 결제 요청의 결제 화면 /order/extra/토큰 으로 돌려보낸다)

/** 추가 결제 화면에 보일 안내. 코드는 위와 같고 문구만 추가 결제에 맞춘다 */
export const EXTRA_PAY_NOTES: Record<PayNote, string> = {
  canceled: "결제를 취소했습니다. 아래에서 다시 결제할 수 있어요.",
  declined: PAY_NOTES.declined,
  failed: "결제가 완료되지 않았어요. 아래에서 다시 결제할 수 있어요.",
  amount: "결제할 금액이 바뀌어 결제를 진행하지 않았습니다. 결제 금액은 청구되지 않습니다. 금액을 확인한 뒤 다시 결제해 주세요.",
  changed: PAY_NOTES.changed,
  stock: PAY_NOTES.changed,
  closed: PAY_NOTES.closed,
  voided: PAY_NOTES.voided,
};

const extraPath = (token: string, note?: PayNote) => `/order/extra/${encodeURIComponent(token)}?retry=1${note ? `&pg=${note}` : ""}`;

/** 추가 결제의 승인 결과에 따라 고객을 보낼 경로 (결제됐으면 그 화면이 '결제 완료'를 보여 준다) */
export function extraPathAfterConfirm(token: string, out: ConfirmOutcome): string {
  if (out.state === "paid" || out.state === "review" || out.state === "unknown") return extraPath(token);
  if (out.state === "voided") return extraPath(token, "voided");
  return extraPath(token, REJECT_NOTE[out.code] ?? "declined");
}

export const extraPathAfterFail = (token: string, code: string) => extraPath(token, noteOfFailCode(code));
