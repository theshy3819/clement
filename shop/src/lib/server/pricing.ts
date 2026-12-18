// 금액 계산 규칙. 금액은 항상 서버에서 계산하고, 클라이언트가 보낸 금액은 믿지 않는다.
// 배송비 금액 자체는 쇼핑몰 설정(settings.ts)에 있다.
// 카드 결제 대기 시간은 설정 pay.cardHoldMinutes 로 옮겼다 (기본 30분. 지나도 결제되지 않으면 cron 이 주문을 취소하고 상품을 장바구니로 되돌린다).
import type { ShippingPolicy } from "./settings";

/** 상품 금액 기준 기본 배송비. 무료배송 기준이 0 이면 항상 무료 */
export const shippingFeeFor = (policy: Pick<ShippingPolicy, "baseFee" | "freeThreshold">, subtotal: number) =>
  subtotal === 0 || policy.freeThreshold === 0 || subtotal >= policy.freeThreshold ? 0 : policy.baseFee;

export const MAX_QTY_PER_ITEM = 20;

/**
 * 취소 철회로 '입금 전'에 되돌아간 카드 주문에 새로 주는 결제 기한(시간).
 * pay.cardHoldMinutes(기본 30분)를 그대로 쓰면 관리자가 살린 주문을 고객이 보기도 전에 cron 이 다시 취소한다.
 */
export const WITHDRAW_CARD_HOLD_HOURS = 24;

/** 쿠폰·적립금을 써도 결제사로 결제해야 하는 최소 금액 (전액 할인 결제는 아직 지원하지 않음) */
export const MIN_PAYMENT_AMOUNT = 1000;
