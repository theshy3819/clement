import { NextResponse, type NextRequest } from "next/server";
import { ensureCartId } from "@/lib/server/cart";
import { ORDER_NO_RE, orderViewer } from "@/lib/server/order-access";
import { badRequest, conflict, handle, notFound, tooMany } from "@/lib/server/errors";
import { assertSameOrigin, readJson } from "@/lib/server/http";
import { cancelByCustomer, confirmCardPayment, extendCardDeadline, findOwnOrder, payAmountOf, recordCardAttempt, switchPaymentMethod } from "@/lib/server/orders";
import { mockPaymentKey } from "@/lib/server/payments/mock";
import { savedLinkStart, startCardPayment, type CardStart } from "@/lib/server/payments/paygate";
import { confirmPayment, startPayment, type ConfirmOutcome } from "@/lib/server/payments/service";
import { hit } from "@/lib/server/rate-limit";
import { stockShortage } from "@/lib/server/stock";
import { db } from "@/lib/db";
import { orderPaySchema } from "@/lib/server/validation";
import { gateOfMethod, isCard, isGateMethod } from "@/lib/shop-types";

/** 승인 결과 → 결제 화면이 아는 상태. 승인하지 않았거나 바로 취소한 결제는 '결제 안 됨' + 까닭 */
function toScreen(out: ConfirmOutcome) {
  if (out.state === "paid") return { state: "paid" as const };
  if (out.state === "review" || out.state === "unknown") return { state: out.state, message: out.message };
  return { state: "unpaid" as const, message: out.message };
}

/**
 * 카드 결제 화면이 부르는 API (결제창 열기·결제 확인·결제 전 취소·결제수단 변경).
 * 주문한 회원 본인 또는 같은 브라우저(장바구니)에서 만든 비회원 주문만 다룰 수 있다.
 * [재결제] 비회원 주문은 주문조회 인증을 통과한 브라우저도 다룰 수 있다 (order-access.ts 의 orderViewer).
 */
export async function POST(req: NextRequest, ctx: RouteContext<"/api/orders/[orderNo]/pay">) {
  return handle(async () => {
    assertSameOrigin(req);
    const { orderNo } = await ctx.params;
    if (!ORDER_NO_RE.test(orderNo)) throw notFound("주문");
    const input = orderPaySchema.parse(await readJson(req));
    const { who } = await orderViewer();
    const cartId = who.cartId;
    const order = await findOwnOrder(orderNo, who);
    if (!order) throw notFound("주문");
    // 한 주문으로 결제 서버를 계속 두드리지 못하게 (결제창 열기·결제 확인 모두 결제 서버를 부른다)
    if ((await hit(`pay:${order.id}`, 10 * 60_000)) > 60) throw tooMany("시도가 너무 많습니다. 잠시 뒤에 다시 시도해 주세요.");

    switch (input.action) {
      case "start": {
        // 결제창을 열기 직전에 다른 고객이 먼저 결제해 재고가 없는지·이미 결제됐는지 다시 본다
        const state = await confirmCardPayment(orderNo);
        if (state !== "unpaid") return NextResponse.json({ state });
        if (!isCard(order.paymentMethod)) throw badRequest("카드결제 주문이 아닙니다.");
        // 이미 품절된 주문은 결제를 받지 않는다 (결제 뒤에 알면 결제를 취소해야 한다)
        if ((await stockShortage(db, order.id)).length) {
          throw conflict("STOCK_SHORT", "그 사이 품절된 상품이 있어 결제할 수 없습니다. 주문을 취소한 뒤 다시 담아 주세요.");
        }
        if (!isGateMethod(order.paymentMethod)) {
          // 결제 공급자의 결제창: 결제 시도(금액)를 남기고 결제창에 넘길 값을 받는다
          const start = await startPayment(order.id, { origin: req.nextUrl.origin, fromList: input.fromList });
          await extendCardDeadline(order.id);
          return NextResponse.json({ state, start });
        }
        // ---- 아래는 선택 어댑터(payments/paygate) 전용
        const gate = gateOfMethod(order.paymentMethod);
        const amount = payAmountOf(order);
        // 같은 금액으로 만든 수기결제 링크가 있으면 다시 쓴다 (누를 때마다 새 링크가 생기지 않게)
        const saved = gate === "manual" ? order.cardAttempts?.manual : undefined;
        // 결제창을 열기 전에 '어느 수단으로 얼마에 열었는지' 먼저 남긴다. 결제 확인 때 이 기록과 대조한다
        await recordCardAttempt(order.id, gate, amount);
        let start: CardStart;
        if (saved?.url && saved.amount === amount) {
          start = savedLinkStart(saved.url);
        } else {
          start = await startCardPayment({
            method: order.paymentMethod as "card_simple" | "card_manual",
            orderNo,
            amount,
            buyerName: order.ordererName,
            buyerPhone: order.ordererPhone,
            // check=1: 주문 내역에서 결제하러 온 주문 (결제창을 닫고 돌아와도 주문을 취소하지 않는다)
            returnUrl: new URL(`/order/pay/${orderNo}?retry=1${input.fromList ? "&check=1" : ""}`, req.nextUrl.origin).toString(),
            doneUrl: new URL(`/order/pay/${orderNo}?retry=1&done=1${input.fromList ? "&check=1" : ""}`, req.nextUrl.origin).toString(),
            mobile: input.mobile,
          });
          if (start.kind === "redirect" && gate === "manual") await recordCardAttempt(order.id, gate, amount, start.url);
        }
        if (start.kind === "error") throw conflict("PAY_GATE_ERROR", start.message);
        await extendCardDeadline(order.id);
        return NextResponse.json({ state, start });
      }
      case "mock": {
        // 데모 결제 승인: 이 주문의 결제창에서 온 요청만 받는다. 금액 대조·재고 확인은 진짜 결제와 같은 길을 탄다
        if (!input.pgOrderId.startsWith(`${orderNo}-`)) throw badRequest("결제 요청이 올바르지 않습니다.");
        const out = await confirmPayment({ provider: "mock", pgOrderId: input.pgOrderId, paymentKey: mockPaymentKey(input.pgOrderId), amount: input.amount });
        return NextResponse.json(toScreen(out));
      }
      case "confirm":
        return NextResponse.json({ state: await confirmCardPayment(orderNo) });
      case "cancel":
        // 결제 전 주문 취소 → 상품을 지금 브라우저의 장바구니로 되돌린다
        return NextResponse.json({ state: await cancelByCustomer(orderNo, cartId ?? (await ensureCartId())) });
      case "switch":
        await switchPaymentMethod(orderNo, input.to, input);
        return NextResponse.json({ state: "switched" });
    }
  });
}
