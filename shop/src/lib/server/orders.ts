// 주문 만들기·카드 결제 확인·고객 화면용 주문
//
// - 무통장 주문: 주문하는 순간 재고를 예약한다. 입금기한(기본 24시간)이 지나면 cron 이 자동 취소한다.
// - 카드 주문: 결제 전에는 재고를 잡지 않는다. 결제창에서 돌아오면 결제 공급자(lib/server/payments)에 승인을 요청하고,
//   승인 금액이 맞으면 재고를 다시 따져 '입금' 처리한다. 재고가 없으면 승인된 결제를 바로 취소한다 (취소하지 못하면 '환불 필요' 표시).
//   선택 어댑터(payments/paygate)의 카드 주문만 결제 여부를 물어서 확인한다 (confirmCardPayment 의 뒷부분).
// - 고객은 결제(입금) 전 주문만 스스로 취소할 수 있다. 취소하면 상품이 장바구니로 돌아간다 (주문 기록은 '취소'로 남는다).
//   결제된 주문의 취소는 고객센터 문의 → 관리자가 처리.
// - 부분 출고: 상품마다 운송장이 따로 남는다. 고객 화면에는 운송장별 묶음(shipments)으로 내려보낸다.
import { randomBytes } from "node:crypto";
import { and, eq, gt, inArray, isNull, lt, sql } from "drizzle-orm";
import { db, schema, type Tx } from "@/lib/db";
import {
  canPayByCard,
  CARD_GATES,
  CARD_METHODS,
  cardGateLabel,
  gateOfMethod,
  isCard,
  isGateMethod,
  type BankTransfer,
  type CardAttempt,
  type CardAttempts,
  type CardGate,
  type ItemStatus,
  type OrderDetail,
  type OrderStatus,
  type PaymentMethod,
} from "@/lib/shop-types";
import { loadCartLines, summarize } from "./cart";
import { methodAvailable } from "./payments/config";
import { payStates } from "./payments/paygate";
import { openPaymentRequestOf } from "./payment-requests";
import { reconcileOrder } from "./payments/service";
import { invalidateCatalog } from "./catalog";
import { applyOrderCoupons, couponBlocksMethod, markCouponsUsed } from "./coupons";
import { rememberOrderAddress } from "./customer/addresses";
import { badRequest, conflict, notFound } from "./errors";
import { applyGradeDiscount } from "@/lib/grade-calc";
import { gradeOf } from "./grades";
import { appendMemo, cancelUnpaid, depositOrder, lockOrder } from "./order-flow";
import { pointLimit } from "@/lib/point-rules";
import { addPoints, lockCustomer, pointBalance } from "./points";
import { MAX_QTY_PER_ITEM, MIN_PAYMENT_AMOUNT } from "./pricing";
import { recordStatus } from "./records";
import { getSettings } from "./settings";
import { shipmentsOf } from "./shipments";
import { remoteFeeFor } from "./shipping";
import { lockStock, stockShortage } from "./stock";
import { queueOrderMail } from "./mail/order-mails";
import type { MetaTracking } from "./meta-capi";
import { visibleOrderItems } from "@/lib/exchange-calc";

const { orders, orderItems, cartItems, carts, orderExchanges } = schema;
type Order = typeof orders.$inferSelect;

export type OrderInput = {
  orderer: { name: string; phone: string; email?: string };
  shipping: { name: string; phone: string; zipcode: string; address1: string; address2?: string; memo?: string };
  pointsToUse?: number;
  /** 주문서 쿠폰 한 장과 상품별 상품 쿠폰 (고객이 가진 쿠폰 id) */
  coupons?: { order: number | null; items: Record<number, number> };
  paymentMethod: PaymentMethod;
  /** 무통장: 고른 입금 계좌 (설정의 계좌 문구 그대로) */
  bankAccount?: string;
  depositorName?: string;
  /** 개인통관고유부호 (선택) */
  customsCode?: string;
  /** 회원만: 이 배송지를 주소록에 새로 저장한다 (이미 있는 주소는 이 값과 상관없이 쓴 시각만 새로 적는다) */
  saveAddress?: boolean;
};

export const normalizePhone = (p: string) => p.replace(/\D/g, "");

/** 예: 20261208-7K3Q9XAB  (날짜는 한국 시간 기준) */
function newOrderNo() {
  const ymd = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10).replace(/-/g, "");
  // T 는 뺀다: pay-gate 가 KSNET 주문번호 끝에 'T'+단말기 번호를 붙이는데, PG 정산 전산이 첫 T 부터를 단말기 번호로 읽어 '단말기미등록' 이 된다
  const alphabet = "23456789ABCDEFGHJKLMNPQRSUVWXYZ";
  const rand = [...randomBytes(8)].map((b) => alphabet[b % alphabet.length]).join("");
  return `${ymd}-${rand}`;
}

const hours = (h: number) => new Date(Date.now() + h * 3600_000);
/** 카드 주문의 결제 기한 (설정 pay.cardHoldMinutes 분 뒤) */
const cardDeadline = (holdMinutes: number) => new Date(Date.now() + holdMinutes * 60_000);

/**
 * 장바구니 → 주문.
 * 무통장은 이 트랜잭션에서 재고 잠금 아래 가용재고를 확인해 예약하고, 카드는 가용재고만 확인한다(예약 안 함).
 * 주문한 상품은 장바구니에서 비운다.
 * tracking: 주문한 브라우저의 방문자 정보. 구매 전환을 보낼 때 쓰려고 주문에 남긴다.
 * 구매 전환은 여기서 보내지 않는다: 입금(결제)이 확인되는 시점에 order-flow 의 setOrderStatus 한 곳에서만 보낸다.
 */
export async function createOrder(cartId: string, input: OrderInput, customerId: number | null = null, tracking: MetaTracking | null = null) {
  const settings = await getSettings();
  const pay = settings.pay;
  const method = input.paymentMethod;
  if (!(await methodAvailable(method, pay))) {
    throw badRequest("지금은 이 결제수단을 받지 않습니다. 다른 결제수단을 선택해 주세요.");
  }
  let account = "";
  if (method === "bank") {
    account = input.bankAccount && pay.bankAccounts.includes(input.bankAccount) ? input.bankAccount : (pay.bankAccounts[0] ?? "");
    if (!account) throw badRequest("입금 계좌가 설정되지 않았습니다. 고객센터로 문의해 주세요.");
  }

  const created = await db.transaction(async (tx) => {
    if (method === "bank") await lockStock(tx);
    const cartLines = await loadCartLines(cartId, tx);
    if (!cartLines.length) throw badRequest("장바구니가 비어 있습니다.");
    // 가격 문의 상품·수량 제한(최소·최대)은 여기서 다시 확인한다. 같은 상품의 선택옵션 수량을 모두 더해 따진다 (loadCartLines)
    const limited = cartLines.find((l) => l.limitIssue);
    if (limited) throw conflict("QTY_LIMIT", `${limited.productName}: ${limited.limitIssue}`, { itemId: limited.itemId, minQty: limited.minQty, maxQty: limited.maxQty });
    const unavailable = cartLines.filter((l) => !l.available);
    if (unavailable.length) {
      throw conflict(
        "CART_NOT_ORDERABLE",
        "품절되었거나 재고가 부족한 상품이 있습니다.",
        unavailable.map((l) => ({ itemId: l.itemId, productName: l.productName, optionName: l.optionName, stock: l.stock })),
      );
    }

    const policy = settings.shipping;
    // 배송비(무료배송 기준)는 회원 등급 할인 전 상품 금액으로 정한다 (등급 할인 때문에 배송비가 붙지 않게)
    // 기본 배송비(무료배송 상품·무료배송 기준 반영)와 상품 개별 배송비 — lib/shipping-calc.ts
    const { subtotal: listSubtotal, shippingBase: baseFee, shippingExtra: productExtraFee } = summarize(cartId, cartLines, policy);
    // 회원 등급 할인: 단가에 바로 건다 (고객 혜택가 상품 제외). 쿠폰·적립금은 이 할인 뒤 금액으로 계산한다 — lib/grade-calc.ts
    const grade = customerId ? await gradeOf(tx, customerId) : null;
    const { lines, discount: gradeDiscount } = applyGradeDiscount(cartLines, grade?.discountPercent ?? 0);
    const subtotal = listSubtotal - gradeDiscount;
    const remoteFee = (await remoteFeeFor(input.shipping.zipcode, tx))?.fee ?? 0;
    const shippingFee = baseFee + productExtraFee + remoteFee;

    const pointsToUse = input.pointsToUse ?? 0;
    const sel = { order: input.coupons?.order ?? null, items: input.coupons?.items ?? {} };
    const wantsCoupon = !!sel.order || Object.keys(sel.items).length > 0;
    let couponDiscount = 0;
    /** couponDiscount 중 배송비 무료 쿠폰으로 면제한 기본 배송비 */
    let shippingCoupon = 0;
    let couponUses: { id: number; discount: number; productId: number | null }[] = [];
    if (customerId && (pointsToUse > 0 || wantsCoupon)) {
      await lockCustomer(tx, customerId);
      if (wantsCoupon) {
        const r = await applyOrderCoupons(tx, customerId, sel, lines, method, baseFee);
        couponDiscount = r.total;
        shippingCoupon = r.shippingDiscount;
        couponUses = r.uses;
      }
      if (pointsToUse > 0) {
        const { available } = await pointBalance(customerId, tx);
        const limit = pointLimit(settings.points, {
          available,
          itemsAfterCoupon: subtotal - (couponDiscount - shippingCoupon),
          payBeforePoints: subtotal + shippingFee - couponDiscount,
          minPayment: MIN_PAYMENT_AMOUNT,
        });
        if (limit.max <= 0) throw conflict("POINTS_NOT_USABLE", limit.reason ?? "적립금을 쓸 수 없습니다.");
        if (pointsToUse > limit.max) throw conflict("POINTS_TOO_MANY", `적립금은 최대 ${limit.max.toLocaleString()}원까지 쓸 수 있습니다.`);
        if (pointsToUse % settings.points.unit !== 0) throw conflict("POINTS_UNIT", `적립금은 ${settings.points.unit.toLocaleString()}원 단위로 쓸 수 있습니다.`);
      }
    } else if (pointsToUse > 0 || wantsCoupon) {
      throw badRequest("적립금과 쿠폰은 로그인한 회원만 쓸 수 있습니다.");
    }
    const discount = couponDiscount + pointsToUse;
    const total = subtotal + shippingFee - discount;
    if ((discount > 0 || gradeDiscount > 0) && total < MIN_PAYMENT_AMOUNT) {
      throw conflict("PAYMENT_TOO_SMALL", `할인 뒤 결제 금액이 ${MIN_PAYMENT_AMOUNT.toLocaleString()}원 이상이어야 합니다.`);
    }

    const [order] = await tx
      .insert(orders)
      .values({
        orderNo: newOrderNo(),
        cartId,
        customerId,
        ordererName: input.orderer.name,
        ordererPhone: normalizePhone(input.orderer.phone),
        ordererEmail: input.orderer.email || null,
        recipientName: input.shipping.name,
        recipientPhone: normalizePhone(input.shipping.phone),
        zipcode: input.shipping.zipcode,
        address1: input.shipping.address1,
        address2: input.shipping.address2 ?? "",
        deliveryMemo: input.shipping.memo ?? "",
        customsCode: input.customsCode ?? "",
        subtotal,
        shippingFee,
        remoteFee,
        // 배송비 무료 쿠폰으로 면제한 기본 배송비도 같이 남긴다: 할인(coupon_discount)에 들어 있는 그 몫을 부분 취소 때 따로 따진다 (lib/exchange-calc.ts)
        shippingPolicy: shippingCoupon > 0 ? { ...policy, shippingCoupon } : policy,
        discount,
        couponDiscount,
        pointsUsed: pointsToUse,
        gradeDiscount,
        pointRateBp: grade?.pointRateBp ?? 0,
        customerCouponId: couponUses.find((u) => u.productId === null)?.id ?? couponUses[0]?.id ?? null,
        total,
        misu: total,
        paymentMethod: method,
        // 선택 어댑터의 카드 주문은 결제창을 연 기록을 남기기 시작한다 (빈 기록 = 아직 연 적 없음). 그 밖의 카드 주문은 payment_attempts 에 남는다
        cardAttempts: isGateMethod(method) ? {} : null,
        depositorName: method === "bank" ? input.depositorName || input.orderer.name : null,
        bankAccount: method === "bank" ? { account } : null,
        // 무통장: 입금기한. 카드: 결제 기한 (지나면 결제 안 된 주문은 취소하고 상품을 장바구니로 되돌린다)
        expiresAt: method === "bank" ? hours(pay.bankDeadlineHours) : cardDeadline(pay.cardHoldMinutes),
        tracking: tracking && Object.keys(tracking).length ? tracking : null,
      })
      .returning();

    await recordStatus(tx, [{ orderId: order.id, from: null }], "pending_payment", { type: "customer" });
    if (couponUses.length) await markCouponsUsed(tx, order.id, couponUses);
    if (customerId && pointsToUse > 0) await addPoints(tx, { customerId, delta: -pointsToUse, kind: "order_use", orderId: order.id });

    await tx.insert(orderItems).values(
      lines.map((l) => ({
        orderId: order.id,
        productId: l.productId,
        variantId: l.variantId,
        productName: l.productName,
        optionName: l.optionName,
        unitPrice: l.unitPrice,
        optionPrice: l.optionPrice,
        quantity: l.quantity,
        lineTotal: l.lineTotal,
        gradeDiscount: l.gradeDiscount,
        shippingType: l.shippingType,
        shippingExtra: l.shippingExtra,
      })),
    );
    await tx.delete(cartItems).where(
      and(
        eq(cartItems.cartId, cartId),
        inArray(
          cartItems.variantId,
          lines.map((l) => l.variantId),
        ),
      ),
    );

    if (method === "bank") {
      queueOrderMail("bank_pending", order.id);
    }
    const orderName = lines.length > 1 ? `${lines[0].productName} 외 ${lines.length - 1}건` : lines[0].productName;
    return {
      orderNo: order.orderNo,
      orderName,
      amount: order.total,
      customerName: order.ordererName,
      paymentMethod: method,
      bankTransfer: bankTransferOf(order),
    };
  });
  invalidateCatalog();
  // 회원 주문: 쓴 배송지를 주소록에 남긴다. 주문은 이미 접수됐으므로 여기서 실패해도 주문은 그대로 둔다
  if (customerId) {
    await rememberOrderAddress(customerId, input.shipping, input.saveAddress === true).catch((e) => console.error("배송지 주소록 저장 실패", e));
  }
  return created;
}

/** 입금 대기 중인 무통장 주문의 안내 정보. 그 밖에는 null */
export function bankTransferOf(order: Order): BankTransfer | null {
  if (order.paymentMethod !== "bank" || order.status !== "pending_payment") return null;
  const acc = (order.bankAccount ?? {}) as { account?: string };
  return { account: acc.account ?? "", depositorName: order.depositorName ?? order.ordererName, dueAt: order.expiresAt.toISOString(), amount: payAmountOf(order) };
}

/** 지금 결제창에 넣을 금액 */
export const payAmountOf = (o: Pick<Order, "misu" | "total">) => (o.misu > 0 ? o.misu : o.total);

/** 카드 결제창을 연 적이 있는 주문인지 */
export const hasCardAttempt = (a: CardAttempts | null | undefined) => !!a && CARD_GATES.some((g) => a[g]);

/**
 * 결제창을 열기 직전에 남기는 기록 (어느 수단으로, 얼마로 열었는지).
 * 결제 확인 때 '연 적 없는 수단의 결제', '다른 금액으로 열린 결제창'을 가려내는 데 쓴다.
 */
export async function recordCardAttempt(orderId: number, gate: CardGate, amount: number, url?: string) {
  await db.transaction(async (tx) => {
    const o = await lockOrder(tx, { id: orderId });
    const all = o.cardAttempts ?? {};
    const prev = all[gate];
    const next: CardAttempt = {
      amount,
      amounts: [...new Set([...(prev?.amounts ?? []), amount])],
      at: new Date().toISOString(),
      url: url ?? (prev?.amount === amount ? prev.url : undefined),
    };
    await tx
      .update(orders)
      .set({ cardAttempts: { ...all, [gate]: next } })
      .where(eq(orders.id, o.id));
  });
}

export type CardConfirm = "paid" | "unpaid" | "unknown" | "short" | "review" | "closed";

/** 선택 어댑터(결제 여부를 물어서 확인하는 방식)의 결제를 봐야 하는 주문인지: 그 수단의 주문이거나, 그 결제창을 연 적이 있는 주문 */
const usesGate = (o: Pick<Order, "paymentMethod" | "cardAttempts">) => isGateMethod(o.paymentMethod) || hasCardAttempt(o.cardAttempts);

/**
 * 카드 결제 확인 (결제창에서 돌아올 때, cron).
 * 결제됐으면 재고 잠금 아래 재고를 다시 따져 입금 처리한다. 재고가 없으면 '환불 필요' 표시만 하고 주문은 그대로 둔다.
 * 결제 조회는 결제 금액을 알려 주지 않으므로, 아래 경우는 자동 입금하지 않고 '결제 확인 필요'로 남긴다:
 * 결제창을 연 적 없는 수단으로 결제됨 · 결제창을 다른 금액으로 연 적 있음 · 양쪽 수단 모두 결제됨 · 무통장으로 바꾼 뒤 카드 결제됨.
 * 반환: paid(입금 처리됨/이미 입금) · unpaid · unknown · short(재고 부족, 환불 필요) · review(결제 확인 필요) · closed(취소됨)
 */
export async function confirmCardPayment(orderNo: string): Promise<CardConfirm> {
  const [o] = await db.select().from(orders).where(eq(orders.orderNo, orderNo));
  if (!o) throw notFound("주문");
  if (o.status !== "pending_payment") return o.status === "cancelled" || o.status === "expired" ? "closed" : "paid";
  if (o.refundNeeded) return "short";
  if (o.payIssue) return "review";
  // 결제 공급자(payments)로 결제하는 주문: 승인은 결제창에서 돌아올 때 끝난다. 여기서는 승인 응답을 못 받은 결제만 조회로 마무리한다
  if (!usesGate(o)) {
    if (o.paymentMethod !== "card") return "unpaid";
    const state = await reconcileOrder(o.id);
    if (state !== "unpaid") return state;
    // 조회하는 사이 다른 경로(웹훅 등)가 표시를 남겼을 수 있다
    const [now] = await db.select({ status: orders.status, refundNeeded: orders.refundNeeded, payIssue: orders.payIssue }).from(orders).where(eq(orders.id, o.id));
    if (now.status !== "pending_payment") return now.status === "cancelled" || now.status === "expired" ? "closed" : "paid";
    return now.refundNeeded ? "short" : now.payIssue ? "review" : "unpaid";
  }
  const attempts = o.cardAttempts;
  // 무통장 주문은 카드 결제창을 연 적이 있을 때만 묻는다 (카드에서 무통장으로 바꾼 주문)
  if (attempts?.closed || (!isCard(o.paymentMethod) && !hasCardAttempt(attempts))) return "unpaid";
  const states = await payStates(o.orderNo);
  const paidGates = CARD_GATES.filter((g) => states[g] === "paid");
  if (!paidGates.length) {
    // 이 주문과 상관있는 게이트(지금 결제수단, 결제창을 연 적 있는 수단)의 오류만 '알 수 없음'으로 친다
    const relevant = CARD_GATES.filter((g) => attempts == null || attempts[g] || (isGateMethod(o.paymentMethod) && gateOfMethod(o.paymentMethod) === g));
    return relevant.some((g) => states[g] === "unknown") ? "unknown" : "unpaid";
  }
  return db.transaction(async (tx) => {
    const order = await lockOrder(tx, { id: o.id });
    if (order.status !== "pending_payment") return "paid" as const;
    if (order.refundNeeded) return "short" as const;
    if (order.payIssue) return "review" as const;

    const issues: string[] = [];
    const at = order.cardAttempts;
    const want = payAmountOf(order);
    if (!isGateMethod(order.paymentMethod)) issues.push("결제수단을 바꾼 주문인데 이전 카드 결제가 확인됨");
    if (paidGates.length > 1) issues.push("간편·일반 카드결제 양쪽 모두 결제됨 (이중 결제 의심)");
    for (const g of paidGates) {
      const a = at?.[g];
      if (at != null && !a) issues.push(`결제창을 연 적 없는 ${cardGateLabel[g]}로 결제됨`);
      const others = a?.amounts.filter((x) => x !== want) ?? [];
      if (others.length) {
        issues.push(`${cardGateLabel[g]} 결제창을 다른 금액(${others.map((x) => `${x.toLocaleString()}원`).join(", ")})으로 연 적 있음. 지금 받을 금액 ${want.toLocaleString()}원`);
      }
    }
    if (issues.length) {
      const reason = `${issues.join(" / ")} — 결제사 관리 화면에서 실제 승인 금액을 확인하세요`;
      await tx
        .update(orders)
        .set({ payIssue: reason, adminMemo: appendMemo(order.adminMemo, `[결제 확인 필요] ${reason}`) })
        .where(eq(orders.id, order.id));
      return "review" as const;
    }

    await lockStock(tx);
    const short = await stockShortage(tx, order.id);
    if (short.length) {
      const names = short.map((s) => `${s.productName}${s.optionName ? `(${s.optionName})` : ""}`).join(", ");
      await tx
        .update(orders)
        .set({ refundNeeded: true, adminMemo: appendMemo(order.adminMemo, `[재고부족-환불확인] 카드 승인됐으나 재고 없음: ${names}`) })
        .where(eq(orders.id, order.id));
      return "short" as const;
    }
    await depositOrder(tx, order, { type: "system" }, `카드 결제 확인 (${cardGateLabel[paidGates[0]]})`, paidGates[0]);
    invalidateCatalog();
    return "paid" as const;
  });
}

/**
 * 결제 전 주문의 결제수단 바꾸기. 고객이 결제창을 닫고 다른 수단을 고를 때.
 * 이미 예전 수단으로 결제됐으면 바꾸지 않고 결제 확인으로 넘긴다.
 */
export async function switchPaymentMethod(orderNo: string, to: PaymentMethod, opts: { bankAccount?: string; depositorName?: string } = {}) {
  const settings = await getSettings();
  const pay = settings.pay;
  if (!(await methodAvailable(to, pay))) throw badRequest("지금은 이 결제수단을 받지 않습니다.");
  const before = await confirmCardPayment(orderNo);
  if (before === "paid" || before === "short" || before === "review") throw conflict("ALREADY_PAID", "이미 결제된 주문입니다.");
  if (before === "unknown") throw conflict("PAY_STATE_UNKNOWN", "결제 여부를 확인하지 못했습니다. 잠시 뒤 다시 시도해 주세요.");
  if (before === "closed") throw conflict("ORDER_CLOSED", "취소된 주문입니다.");
  await db.transaction(async (tx) => {
    const order = await lockOrder(tx, { orderNo });
    if (order.status !== "pending_payment" || order.receiptPrice > 0) throw conflict("ORDER_CHANGED", "결제수단을 바꿀 수 없는 주문입니다.");
    if (order.paymentMethod === to) return;
    const blocked = await couponBlocksMethod(tx, order.id, to);
    if (blocked) throw conflict("COUPON_PAY_METHOD", `'${blocked}' 쿠폰은 이 결제수단으로 쓸 수 없습니다.`);
    let account: string | null = null;
    if (to === "bank") {
      await lockStock(tx);
      // 카드 주문은 재고를 잡지 않았으므로 무통장으로 바꾸려면 지금 재고가 있어야 한다
      const short = await stockShortage(tx, order.id);
      if (short.length) throw conflict("STOCK_SHORT", "그 사이 품절된 상품이 있어 무통장입금으로 바꿀 수 없습니다.");
      account = opts.bankAccount && pay.bankAccounts.includes(opts.bankAccount) ? opts.bankAccount : (pay.bankAccounts[0] ?? null);
      if (!account) throw badRequest("입금 계좌가 설정되지 않았습니다.");
    }
    await tx
      .update(orders)
      .set({
        paymentMethod: to,
        // 선택 어댑터의 카드로 바꾸면 그때부터 결제창 기록을 남긴다. 다른 수단으로 바꿔도 예전 기록은 둔다 (열려 있던 결제창으로 결제될 수 있다)
        cardAttempts: isGateMethod(to) ? (order.cardAttempts ?? {}) : order.cardAttempts,
        bankAccount: account ? { account } : null,
        depositorName: to === "bank" ? opts.depositorName || order.depositorName || order.ordererName : null,
        expiresAt: to === "bank" ? hours(pay.bankDeadlineHours) : cardDeadline(pay.cardHoldMinutes),
      })
      .where(eq(orders.id, order.id));
    await recordStatus(tx, [{ orderId: order.id, from: "pending_payment" }], "pending_payment", { type: "customer" }, `결제수단 변경 → ${to}`);
    if (to === "bank") {
      queueOrderMail("bank_pending", order.id);
    }
  });
  invalidateCatalog();
}

/**
 * 결제창을 여는 순간 카드 결제 기한을 다시 잡는다 (결제창에서 결제하는 도중에 cron 이 주문을 취소하지 않게).
 * 취소 철회로 기한을 넉넉히 받은 주문의 기한은 줄이지 않는다.
 */
export async function extendCardDeadline(orderId: number) {
  const { pay } = await getSettings();
  const next = cardDeadline(pay.cardHoldMinutes);
  await db
    .update(orders)
    .set({ expiresAt: next })
    .where(and(eq(orders.id, orderId), eq(orders.status, "pending_payment"), inArray(orders.paymentMethod, CARD_METHODS), lt(orders.expiresAt, next)));
}

/** 고객이 결제 전에 스스로 취소한 주문의 취소 사유 */
export const CUSTOMER_CANCEL_REASON = "고객 결제 전 취소 (장바구니로 되돌림)";
/** 결제 기한이 지나 cron 이 취소한 카드 주문의 취소 사유 */
export const CARD_TIMEOUT_CANCEL_REASON = "카드 결제 기한 경과 자동취소 (장바구니로 되돌림)";
/** 상품을 장바구니로 되돌리며 취소한 주문의 사유들. 취소 철회 미리보기가 '장바구니에도 같은 상품이 있을 수 있다'고 알릴 때 쓴다 */
export const RESTORED_CANCEL_REASONS = [CUSTOMER_CANCEL_REASON, CARD_TIMEOUT_CANCEL_REASON];
/** 상품을 장바구니로 되돌리며 취소한 주문인지 (기한이 사유에 들어 있던 예전 문구 포함) */
export const isRestoredCancel = (reason: string | null | undefined) => !!reason && reason.endsWith("(장바구니로 되돌림)");

/** 주문했던 상품을 장바구니에 다시 담는다 (그 사이 지워진 옵션은 건너뛰고, 이미 담긴 옵션은 수량을 더한다) */
async function restoreToCart(tx: Tx, orderId: number, cartId: string) {
  await tx.execute(sql`
    INSERT INTO cart_items (cart_id, variant_id, quantity)
    SELECT ${cartId}::uuid, oi.variant_id, LEAST(SUM(oi.quantity), ${MAX_QTY_PER_ITEM})::int
    FROM order_items oi JOIN product_variants pv ON pv.id = oi.variant_id
    WHERE oi.order_id = ${orderId} AND oi.exchange_role IS DISTINCT FROM 'old'
    GROUP BY oi.variant_id
    ON CONFLICT (cart_id, variant_id) DO UPDATE SET quantity = LEAST(cart_items.quantity + EXCLUDED.quantity, ${MAX_QTY_PER_ITEM})`);
  await tx.update(carts).set({ updatedAt: new Date() }).where(eq(carts.id, cartId));
}

/** 주문한 고객의 장바구니: 회원은 회원 장바구니(없으면 만든다), 비회원은 주문할 때 쓰던 장바구니(지워졌으면 null) */
async function cartOfOrder(tx: Tx, order: Order): Promise<string | null> {
  if (order.customerId != null) {
    const [mine] = await tx.select({ id: carts.id }).from(carts).where(eq(carts.customerId, order.customerId));
    if (mine) return mine.id;
    const [made] = await tx.insert(carts).values({ customerId: order.customerId }).returning({ id: carts.id });
    return made.id;
  }
  if (!order.cartId) return null;
  const [guest] = await tx.select({ id: carts.id }).from(carts).where(eq(carts.id, order.cartId));
  return guest?.id ?? null;
}

/**
 * 결제(입금) 전 주문을 고객이 취소한다: 카드 결제창을 닫았거나, 입금 전 무통장 주문을 취소할 때.
 * 주문은 취소 처리하고(쓴 적립금·쿠폰 반환, 무통장이 잡아 둔 재고 해제) 상품을 장바구니에 다시 담는다.
 * 카드 주문은 취소 전에 결제 여부를 다시 물어, 이미 결제됐으면 취소하지 않는다.
 * 반환: cancelled(취소하고 장바구니에 담음) · closed(이미 취소된 주문)
 */
export async function cancelByCustomer(orderNo: string, cartId: string): Promise<"cancelled" | "closed"> {
  const [o] = await db.select().from(orders).where(eq(orders.orderNo, orderNo));
  if (!o) throw notFound("주문");
  if (o.status === "cancelled" || o.status === "expired") return "closed";
  if (isCard(o.paymentMethod)) {
    const state = await confirmCardPayment(orderNo);
    if (state === "closed") return "closed";
    if (state === "paid" || state === "short" || state === "review") throw conflict("ALREADY_PAID", "이미 결제된 주문입니다. 취소는 고객센터로 문의해 주세요.");
    if (state === "unknown") throw conflict("PAY_STATE_UNKNOWN", "결제 여부를 확인하지 못했습니다. 잠시 뒤 다시 시도해 주세요.");
  }
  const result = await db.transaction(async (tx) => {
    const order = await lockOrder(tx, { id: o.id });
    if (order.status === "cancelled" || order.status === "expired") return "closed" as const;
    if (order.status !== "pending_payment" || order.receiptPrice > 0) throw conflict("ALREADY_PAID", "이미 결제된 주문입니다. 취소는 고객센터로 문의해 주세요.");
    await cancelUnpaid(tx, order, { type: "customer" }, CUSTOMER_CANCEL_REASON);
    await restoreToCart(tx, order.id, cartId);
    return "cancelled" as const;
  });
  invalidateCatalog();
  return result;
}

// ---------- 자동 처리 (cron) ----------

/** 여러 건을 동시에 n 개씩 처리한다. 마감 시각이 지나면 남은 건은 다음 회차로 넘긴다 (넘긴 건수를 돌려준다) */
async function eachLimit<T>(items: T[], n: number, deadline: number, fn: (item: T) => Promise<void>) {
  let i = 0;
  let skipped = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) {
        const item = items[i++];
        if (Date.now() > deadline) {
          skipped++;
          continue;
        }
        await fn(item).catch((e) => console.error("[cron] 주문 자동 처리 실패", e));
      }
    }),
  );
  return skipped;
}

/** 결제 조회에 쓰는 한 회차 시간 (cron 의 다른 일이 밀리지 않게) */
const GATE_BUDGET_MS = 25_000;

/** 입금기한이 지난 무통장 주문 자동 취소 */
export async function expireBankOrders() {
  const due = await db
    .select({ id: orders.id, orderNo: orders.orderNo, cardAttempts: orders.cardAttempts })
    .from(orders)
    .where(
      and(eq(orders.status, "pending_payment"), eq(orders.paymentMethod, "bank"), eq(orders.receiptPrice, 0), isNull(orders.payIssue), lt(orders.expiresAt, new Date())),
    )
    .limit(200);
  let n = 0;
  for (const { id, orderNo, cardAttempts } of due) {
    // 카드에서 무통장으로 바꾼 주문: 열려 있던 결제창으로 결제됐을 수 있으니 취소 전에 묻는다.
    // 결제됐으면 '결제 확인 필요'로 남고, 확인하지 못했으면 다음 회차에 다시 본다
    if (hasCardAttempt(cardAttempts) && (await confirmCardPayment(orderNo).catch(() => "unknown" as const)) !== "unpaid") continue;
    await db
      .transaction(async (tx) => {
        const o = await lockOrder(tx, { id });
        if (o.status !== "pending_payment" || o.paymentMethod !== "bank" || o.receiptPrice > 0 || o.payIssue || o.expiresAt > new Date()) return;
        await cancelUnpaid(tx, o, { type: "system" }, "입금기한 경과 자동취소");
        n++;
      })
      .catch(() => {}); // 관리자가 상품별로 처리한 주문 등은 건너뛴다
  }
  if (n) invalidateCatalog();
  return n;
}

/** 결제 여부를 모르는 채 기한이 이만큼 지나면 '결제 확인 필요'로 표시한다 (잠깐의 결제 조회 장애로는 표시하지 않게) */
const UNKNOWN_FLAG_HOURS = 6;

/**
 * 카드 결제 대기 주문의 결제 여부 확인 → 입금 처리. 결제 기한(설정 pay.cardHoldMinutes)이 지나도 결제되지 않았으면 취소하고 상품을 장바구니로 되돌린다.
 * 무작위 순서로 여러 건씩 동시에 묻고, 정해진 시간이 지나면 남은 주문은 다음 회차에 본다 (한두 건이 느려도 전체가 밀리지 않게).
 */
export async function confirmCardOrders() {
  const pending = await db
    .select({ orderNo: orders.orderNo, expiresAt: orders.expiresAt })
    .from(orders)
    .where(
      and(eq(orders.status, "pending_payment"), inArray(orders.paymentMethod, CARD_METHODS), eq(orders.refundNeeded, false), isNull(orders.payIssue)),
    )
    .orderBy(sql`random()`)
    .limit(300);
  const result = { paid: 0, short: 0, review: 0, cancelled: 0, skipped: 0 };
  result.skipped = await eachLimit(pending, 5, Date.now() + GATE_BUDGET_MS, async (p) => {
    const state = await confirmCardPayment(p.orderNo).catch(() => "unknown" as const);
    if (state === "paid") result.paid++;
    else if (state === "short") result.short++;
    else if (state === "review") result.review++;
    else if (p.expiresAt < new Date() && (state === "unpaid" || state === "unknown")) {
      await db.transaction(async (tx) => {
        const o = await lockOrder(tx, { orderNo: p.orderNo });
        // 그 사이 고객이 결제창을 다시 열어 기한이 늘었으면 취소하지 않는다
        if (o.status !== "pending_payment" || o.receiptPrice > 0 || o.refundNeeded || o.payIssue || o.expiresAt > new Date()) return;
        if (state === "unknown") {
          // 결제 여부를 모르는 채 취소하지 않는다. 오래 이어지면 관리자가 볼 수 있게 표시한다
          if (o.expiresAt.getTime() > Date.now() - UNKNOWN_FLAG_HOURS * 3600_000) return;
          const reason = `결제 여부를 ${UNKNOWN_FLAG_HOURS}시간 넘게 확인하지 못함 (결제 조회 오류) — 결제사 관리 화면에서 결제 여부를 확인하세요`;
          await tx
            .update(orders)
            .set({ payIssue: reason, adminMemo: appendMemo(o.adminMemo, `[결제 확인 필요] ${reason}`) })
            .where(eq(orders.id, o.id));
          result.review++;
          return;
        }
        await cancelUnpaid(tx, o, { type: "system" }, CARD_TIMEOUT_CANCEL_REASON);
        const cartId = await cartOfOrder(tx, o);
        if (cartId) await restoreToCart(tx, o.id, cartId);
        result.cancelled++;
      });
    }
  });
  return result;
}

/** 취소된 뒤 이 시간 동안은 뒤늦게 결제됐는지 계속 본다 */
const LATE_PAYMENT_HOURS = 24;

/**
 * 취소·만료된 주문에 뒤늦게 들어온 카드 결제 찾기 (수기결제 링크는 만료되지 않고, 열어 둔 결제창으로도 결제할 수 있다).
 * 결제창을 연 적이 있는 주문만 본다. 결제됐으면 '결제 확인 필요'로 표시한다 (관리자가 결제사에서 결제 취소).
 */
export async function checkLatePayments() {
  const rows = await db
    .select({ id: orders.id, orderNo: orders.orderNo })
    .from(orders)
    .where(
      and(
        inArray(orders.status, ["cancelled", "expired"]),
        gt(orders.cancelledAt, new Date(Date.now() - LATE_PAYMENT_HOURS * 3600_000)),
        isNull(orders.payIssue),
        sql`(${orders.cardAttempts} -> 'ksnet' is not null or ${orders.cardAttempts} -> 'manual' is not null)`,
        sql`coalesce(${orders.cardAttempts} ->> 'closed', 'false') <> 'true'`,
      ),
    )
    .orderBy(sql`random()`)
    .limit(100);
  let found = 0;
  await eachLimit(rows, 5, Date.now() + GATE_BUDGET_MS, async (r) => {
    const states = await payStates(r.orderNo);
    const paidGates = CARD_GATES.filter((g) => states[g] === "paid");
    if (!paidGates.length) return;
    await db.transaction(async (tx) => {
      const o = await lockOrder(tx, { id: r.id });
      if (o.payIssue || o.cardAttempts?.closed) return;
      const reason = `취소된 주문에 카드 결제가 확인됨 (${paidGates.map((g) => cardGateLabel[g]).join(", ")}) — 결제사 관리 화면에서 결제를 취소(환불)하세요`;
      await tx
        .update(orders)
        .set({ payIssue: reason, adminMemo: appendMemo(o.adminMemo, `[결제 확인 필요] ${reason}`) })
        .where(eq(orders.id, o.id));
      found++;
    });
  });
  return found;
}

/** 송장 입력 뒤 N일 지난 배송 주문을 배송완료로. 부분 출고 주문의 먼저 나간 상품도 같이 본다 */
export async function autoCompleteShipped(days: number) {
  const due = await db
    .select({ id: orders.id })
    .from(orders)
    .where(and(eq(orders.status, "shipped"), lt(orders.shippedAt, new Date(Date.now() - days * 86_400_000))))
    .limit(500);
  const { completeOrder } = await import("./order-flow");
  let n = 0;
  for (const { id } of due) {
    await db
      .transaction(async (tx) => {
        const o = await lockOrder(tx, { id });
        if (o.status !== "shipped") return;
        await completeOrder(tx, o, { type: "system" }, `송장 입력 ${days}일 경과 자동 배송완료`);
        n++;
      })
      .catch(() => {});
  }
  // 부분 출고 주문(주문은 입금·준비): 먼저 나간 상품도 날수가 지나면 완료 (주문이 '배송'일 때만 보면 이 상품들이 계속 '배송'으로 남는다)
  const cutoff = new Date(Date.now() - days * 86_400_000);
  const partial = await db
    .selectDistinct({ id: orders.id })
    .from(orders)
    .innerJoin(orderItems, eq(orderItems.orderId, orders.id))
    .where(and(inArray(orders.status, ["paid", "preparing"]), eq(orderItems.status, "shipped"), lt(orderItems.shippedAt, cutoff)))
    .limit(500);
  for (const { id } of partial) {
    await db
      .transaction(async (tx) => {
        const o = await lockOrder(tx, { id });
        if (o.status !== "paid" && o.status !== "preparing") return;
        // 아직 날수가 안 지난 다른 출고분은 그대로 둔다
        const done = await tx
          .update(orderItems)
          .set({ status: "delivered" })
          .where(and(eq(orderItems.orderId, id), eq(orderItems.status, "shipped"), lt(orderItems.shippedAt, cutoff)))
          .returning({ id: orderItems.id });
        if (!done.length) return;
        await recordStatus(tx, [{ orderId: id, from: o.status }], o.status, { type: "system" }, `송장 입력 ${days}일 경과 자동 배송완료 (먼저 나간 상품)`);
        n++;
      })
      .catch(() => {});
  }
  return n;
}

// ---------- 고객 화면 ----------

/**
 * [카드 재결제] 결제창을 연 적이 있을 수 있는 주문인지. 연 적 없는 주문은 결제됐을 리 없어 결제 여부를 묻지 않는다.
 * 결제 공급자 주문은 승인 결과가 결제창에서 돌아올 때 반영되므로 화면을 그릴 때마다 묻지 않는다 (결제 화면이 payment_attempts 를 보고 따로 묻는다)
 */
const cardTried = (o: Pick<Order, "paymentMethod" | "cardAttempts">) => (isGateMethod(o.paymentMethod) ? o.cardAttempts == null || hasCardAttempt(o.cardAttempts) : hasCardAttempt(o.cardAttempts));

/**
 * 비회원 주문조회: 주문번호 + 주문자 휴대폰 번호.
 * [카드 재결제] 결제 전 카드 주문은 조회할 때 결제됐는지 먼저 물어 반영한다 (결제창을 닫은 뒤 결제된 주문에 버튼이 남지 않게).
 * customerId: 회원 주문이면 그 회원 (비회원 주문은 null)
 */
export async function lookupOrder(orderNo: string, phone: string) {
  const find = () =>
    db
      .select()
      .from(orders)
      .where(and(eq(orders.orderNo, orderNo), eq(orders.ordererPhone, normalizePhone(phone))));
  let [order] = await find();
  if (!order) throw notFound("주문");
  if (canPayByCard(order) && cardTried(order)) {
    const state = await confirmCardPayment(order.orderNo).catch(() => "unknown" as const);
    if (state !== "unpaid" && state !== "unknown") [order] = await find();
  }
  return { order: await toOrderDetail(order), customerId: order.customerId };
}

/** 화면용 주문 상세 (고객에게 보여도 되는 값만. 상점메모·환불필요 표시는 내려보내지 않는다) */
export async function toOrderDetail(order: Order): Promise<OrderDetail> {
  // 교환 전 줄은 고객에게 보내지 않는다 (교환 상품은 일반 주문상품처럼 보인다). 결제 금액은 주문의 실제 값 그대로
  const items = visibleOrderItems(await db.select().from(orderItems).where(eq(orderItems.orderId, order.id)).orderBy(orderItems.id));
  // 교환 접수 기록의 합계: 차액(diff) = 상품 차액(할인 이전 반영) + 교환 배송비
  const [ex] = await db
    .select({
      n: sql<number>`count(*)::int`,
      itemDiff: sql<number>`coalesce(sum(${orderExchanges.diff} - ${orderExchanges.fee}), 0)::int`,
      fee: sql<number>`coalesce(sum(${orderExchanges.fee}), 0)::int`,
    })
    .from(orderExchanges)
    .where(eq(orderExchanges.orderId, order.id));
  // 고객이 직접 옵션을 바꾸는 기능은 설정으로 켠 쇼핑몰만 (기본은 꺼짐: 고객센터로 문의)
  const customerOptionChange = (await getSettings()).checkout.customerOptionChange;
  const ship = shipmentsOf(order, items);
  // 옵션 변경 버튼: 주문이 배송 전이고, 상품이 주문·입금 상태이며, 판매 중인 상품에 다른 옵션이 있을 때 (자세한 판정은 order-option.ts)
  const openOrder = ["pending_payment", "paid", "preparing"].includes(order.status) && !order.refundNeeded && !order.payIssue;
  const optionItem = (i: (typeof items)[number]) => customerOptionChange && openOrder && (i.status === "pending_payment" || i.status === "paid") && !i.stockUsed;
  const changeable = new Set<number>();
  const pids = [...new Set(items.filter(optionItem).map((i) => i.productId))];
  if (pids.length) {
    const rows = await db
      .select({ pid: schema.productVariants.productId, n: sql<number>`count(*)::int` })
      .from(schema.productVariants)
      .innerJoin(schema.products, eq(schema.products.id, schema.productVariants.productId))
      .where(
        and(
          inArray(schema.productVariants.productId, pids),
          eq(schema.productVariants.kind, "option"),
          eq(schema.productVariants.active, true),
          isNull(schema.productVariants.deletedAt),
          eq(schema.products.status, "active"),
          isNull(schema.products.deletedAt),
        ),
      )
      .groupBy(schema.productVariants.productId);
    for (const r of rows) if (Number(r.n) > 1) changeable.add(r.pid);
  }
  return {
    orderNo: order.orderNo,
    status: order.status as OrderStatus,
    createdAt: order.createdAt.toISOString(),
    paidAt: order.paidAt?.toISOString() ?? null,
    paymentMethod: order.paymentMethod as PaymentMethod,
    bankTransfer: bankTransferOf(order),
    recipient: {
      name: order.recipientName,
      phone: order.recipientPhone,
      zipcode: order.zipcode,
      address1: order.address1,
      address2: order.address2,
      memo: order.deliveryMemo,
    },
    customsCode: order.customsCode,
    shipments: ship.shipments.map((g) => ({
      carrier: g.carrier,
      trackingNo: g.trackingNo,
      trackUrl: g.trackUrl,
      shippedAt: g.shippedAt?.toISOString() ?? null,
      // 상품에 운송장이 없는 예전 주문은 주문 상태로 판단한다
      delivered: g.itemIds.length ? g.delivered : order.status === "delivered",
      items: g.items,
    })),
    partialShipped: ship.partial,
    items: items.map((i) => ({
      id: i.id,
      productId: i.productId,
      productName: i.productName,
      optionName: i.optionName,
      unitPrice: i.unitPrice,
      quantity: i.quantity,
      lineTotal: i.unitPrice * i.quantity,
      status: i.status as ItemStatus,
      optionChangeable: optionItem(i) && changeable.has(i.productId),
    })),
    subtotal: order.subtotal,
    gradeDiscount: order.gradeDiscount,
    shippingFee: order.shippingFee,
    couponDiscount: order.couponDiscount,
    pointsUsed: order.pointsUsed,
    total: order.total,
    receiptPrice: order.receiptPrice,
    cancelPrice: order.cancelPrice,
    refundPrice: order.refundPrice,
    misu: order.misu,
    exchange: ex && Number(ex.n) > 0 ? { itemDiff: Number(ex.itemDiff), fee: Number(ex.fee) } : null,
    customerOptionChange,
    // [카드 재결제] 목록과 같은 조건 함수를 쓴다
    payable: canPayByCard(order),
    payStarted: cardTried(order),
    extraPayment: await openPaymentRequestOf(order.id),
  };
}

/**
 * 고객이 이 주문을 볼 수 있는지 (회원 본인 주문 또는 같은 장바구니에서 만든 비회원 주문).
 * [카드 재결제] lookupOrderNo: 이 브라우저가 비회원 주문조회(주문번호+휴대폰)로 인증한 주문번호 (order-access.ts 의 orderViewer). 비회원 주문에만 통한다.
 */
export async function findOwnOrder(
  orderNo: string,
  who: { customerId: number | null; cartId: string | null; lookupOrderNo?: string | null },
) {
  const [o] = await db.select().from(orders).where(eq(orders.orderNo, orderNo));
  if (!o) return null;
  if (o.customerId != null) return o.customerId === who.customerId ? o : null;
  if (who.cartId && o.cartId === who.cartId) return o;
  return who.lookupOrderNo === o.orderNo ? o : null;
}

/** 회원이 가장 최근 주문에 쓴 배송지 (다음 주문서에 미리 채운다). 주문이 없으면 null */
export async function lastShippingAddress(customerId: number) {
  const [o] = await db
    .select({ name: schema.orders.recipientName, phone: schema.orders.recipientPhone, zipcode: schema.orders.zipcode, address1: schema.orders.address1, address2: schema.orders.address2 })
    .from(schema.orders)
    .where(eq(schema.orders.customerId, customerId))
    .orderBy(sql`${schema.orders.createdAt} desc`)
    .limit(1);
  return o ?? null;
}
