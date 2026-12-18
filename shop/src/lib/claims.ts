// 고객 취소·반품·교환 신청의 이름표와 신청 가능 규칙 (서버·화면 공용, 의존성 없음).
//
// 상태: requested 신청 → approved 승인(처리 중) → completed 완료
//                     ↘ rejected 거절 (승인 뒤에도 거절할 수 있다: 회수된 상품이 오지 않은 경우 등)
//       requested → withdrawn 고객 철회
//
// 신청할 수 있는 상품:
// - 취소: 결제는 됐고 아직 안 나간 상품 (입금·준비). 결제 전 주문은 신청 없이 고객이 바로 취소한다 (CancelOrderButton)
// - 반품·교환: 나간 상품 (배송·완료). 배송 완료 뒤 설정한 기간(claims.returnDays) 안에만
// - 한 상품에 진행 중(신청·승인)인 신청은 하나만
import type { ItemStatus, OrderStatus } from "@/lib/shop-types";

export const CLAIM_TYPES = ["cancel", "return", "exchange"] as const;
export type ClaimType = (typeof CLAIM_TYPES)[number];

export const CLAIM_STATUSES = ["requested", "approved", "rejected", "completed", "withdrawn"] as const;
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];

/** 진행 중인 신청 (같은 상품에 새 신청을 받지 않는다) */
export const OPEN_CLAIM_STATUSES: ClaimStatus[] = ["requested", "approved"];

export const CLAIM_REASONS = ["change_of_mind", "size", "defect", "wrong_item", "delayed", "other"] as const;
export type ClaimReason = (typeof CLAIM_REASONS)[number];

export const CLAIM_REASON_MAX = 1000;
export const CLAIM_IMAGES_MAX = 5;

export const claimTypeLabel: Record<ClaimType, string> = { cancel: "취소", return: "반품", exchange: "교환" };

export const claimReasonLabel: Record<ClaimReason, string> = {
  change_of_mind: "단순 변심",
  size: "사이즈가 맞지 않음",
  defect: "상품 불량·파손",
  wrong_item: "다른 상품이 옴",
  delayed: "배송이 늦음",
  other: "기타",
};

/** 고객 화면의 상태 이름 (신청 종류에 따라 '승인'의 뜻이 다르다) */
export function claimStatusLabel(type: ClaimType, status: ClaimStatus): string {
  switch (status) {
    case "requested":
      return "신청 접수";
    case "approved":
      return type === "cancel" ? "취소 승인 · 환불 진행 중" : type === "return" ? "반품 승인 · 회수 진행 중" : "교환 승인 · 처리 중";
    case "completed":
      return `${claimTypeLabel[type]} 완료`;
    case "rejected":
      return "신청 거절";
    case "withdrawn":
      return "신청 철회";
  }
}

/** 관리자 화면의 상태 이름 */
export const claimAdminStatusLabel: Record<ClaimStatus, string> = {
  requested: "신청",
  approved: "승인 (처리 중)",
  completed: "완료",
  rejected: "거절",
  withdrawn: "고객 철회",
};

export const isClaimType = (v: unknown): v is ClaimType => (CLAIM_TYPES as readonly unknown[]).includes(v);
export const isClaimStatus = (v: unknown): v is ClaimStatus => (CLAIM_STATUSES as readonly unknown[]).includes(v);
export const claimReasonText = (code: string) => claimReasonLabel[code as ClaimReason] ?? code;

const DAY_MS = 86_400_000;

type EligibleOrder = { status: OrderStatus | string; deliveredAt: Date | null; shippedAt: Date | null };
type EligibleItem = { status: ItemStatus | string; exchangeRole: string | null; shippedAt: Date | null };

/**
 * 이 상품에 지금 낼 수 있는 신청 종류. 진행 중인 신청이 있는지는 따로 본다 (서버가 DB 로 확인).
 * 반품·교환 기한: 배송 완료일(없으면 출고일)부터 returnDays 일. 아직 배송 중인 상품은 기한을 따지지 않는다
 */
export function claimableTypes(order: EligibleOrder, item: EligibleItem, returnDays: number, now = new Date()): ClaimType[] {
  if (order.status === "pending_payment" || order.status === "cancelled" || order.status === "expired") return [];
  // 교환 전 줄(돌려받은 상품)은 고객 화면에 없는 줄이다
  if (item.exchangeRole === "old") return [];
  if (item.status === "paid" || item.status === "preparing") return ["cancel"];
  if (item.status === "shipped") return ["return", "exchange"];
  if (item.status === "delivered") {
    const base = order.deliveredAt ?? item.shippedAt ?? order.shippedAt;
    if (base && now.getTime() > base.getTime() + returnDays * DAY_MS) return [];
    return ["return", "exchange"];
  }
  return [];
}

/** 고객 화면에 내려보내는 신청 한 건 */
export type CustomerClaim = {
  id: number;
  type: ClaimType;
  status: ClaimStatus;
  reasonCode: string;
  reason: string;
  images: string[];
  /** 쇼핑몰의 답 (거절 사유 등) */
  answer: string;
  refundAmount: number;
  returnFee: number;
  createdAt: string;
  handledAt: string | null;
  items: { orderItemId: number; productName: string; optionName: string; quantity: number }[];
};

/** 주문 상세의 신청 영역이 받는 값 */
export type OrderClaimView = {
  /** 쇼핑몰이 신청을 받는지 (설정 claims.enabled) */
  enabled: boolean;
  /** 반품·교환 신청 기한 (배송 완료 뒤 며칠) */
  returnDays: number;
  /** 사진을 붙일 수 있는지 (로그인한 회원만 사진을 올릴 수 있다) */
  canUpload: boolean;
  /** 지금 신청할 수 있는 상품과 종류 */
  items: { id: number; productName: string; optionName: string; quantity: number; types: ClaimType[] }[];
  claims: CustomerClaim[];
};
