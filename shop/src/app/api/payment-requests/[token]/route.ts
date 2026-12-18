import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, handle, notFound, tooMany } from "@/lib/server/errors";
import { assertSameOrigin, readJson } from "@/lib/server/http";
import { attemptOfRequest, hasOpenRequestAttempt, paymentRequestByToken } from "@/lib/server/payment-requests";
import { mockPaymentKey } from "@/lib/server/payments/mock";
import { confirmPayment, reconcileOrder, startExtraPayment, type ConfirmOutcome } from "@/lib/server/payments/service";
import { clientIp, hit } from "@/lib/server/rate-limit";

const input = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start") }),
  z.object({ action: z.literal("mock"), pgOrderId: z.string().min(1).max(64), amount: z.number().int().positive().max(1_000_000_000) }),
  z.object({ action: z.literal("check") }),
]);

/** 승인 결과 → 추가 결제 화면이 아는 상태 */
function toScreen(out: ConfirmOutcome) {
  if (out.state === "paid") return { state: "paid" as const };
  if (out.state === "review" || out.state === "unknown") return { state: out.state, message: out.message };
  return { state: "unpaid" as const, message: out.message };
}

/**
 * 추가 결제 화면(/order/extra/토큰)이 부르는 API. 토큰이 곧 권한이라 로그인을 요구하지 않는다.
 * 금액은 언제나 서버가 정한다 (요청 금액과 지금 미수금 중 작은 쪽). 화면이 보낸 금액은 결제창을 연 기록과 대조하는 데만 쓴다.
 */
export async function POST(req: NextRequest, ctx: RouteContext<"/api/payment-requests/[token]">) {
  return handle(async () => {
    assertSameOrigin(req);
    // 토큰을 마구 넣어 보지 못하게
    if ((await hit(`pay-extra:${clientIp(req.headers)}`, 10 * 60_000)) > 120) throw tooMany("시도가 너무 많습니다. 잠시 뒤에 다시 시도해 주세요.");
    const { token } = await ctx.params;
    const body = input.parse(await readJson(req));
    const view = await paymentRequestByToken(token);
    if (!view) throw notFound("추가 결제 요청");
    // 한 요청으로 결제 서버를 계속 두드리지 못하게
    if ((await hit(`pay-extra-req:${view.requestId}`, 10 * 60_000)) > 60) throw tooMany("시도가 너무 많습니다. 잠시 뒤에 다시 시도해 주세요.");

    switch (body.action) {
      case "start": {
        if (view.state !== "open") return NextResponse.json({ state: view.state });
        // 앞서 연 결제창으로 이미 결제됐을 수 있다 (승인 응답을 못 받은 결제). 새 결제창을 열기 전에 먼저 확인한다
        if (await hasOpenRequestAttempt(view.requestId)) {
          const seen = await reconcileOrder(view.orderId);
          if (seen === "unknown" || seen === "review") return NextResponse.json({ state: seen });
          const again = await paymentRequestByToken(token);
          if (!again || again.state !== "open") return NextResponse.json({ state: again?.state ?? "closed" });
        }
        const started = await startExtraPayment(view.requestId, { origin: req.nextUrl.origin });
        if (started.state === "closed") return NextResponse.json({ state: "closed" });
        return NextResponse.json({ state: "start", start: started.client });
      }
      case "mock": {
        // 데모 결제 승인: 이 요청의 결제창에서 온 것만 받는다. 금액 대조는 진짜 결제와 같은 길을 탄다
        const attempt = await attemptOfRequest(view.requestId, body.pgOrderId);
        if (!attempt || attempt.provider !== "mock") throw badRequest("결제 요청이 올바르지 않습니다.");
        const out = await confirmPayment({ provider: "mock", pgOrderId: body.pgOrderId, paymentKey: mockPaymentKey(body.pgOrderId), amount: body.amount });
        return NextResponse.json(toScreen(out));
      }
      case "check": {
        // 결제창에서 돌아왔을 때: 열어 둔 결제창이 있으면 결제사에 물어 마무리한 뒤 지금 상태를 알려 준다
        if (view.state === "open" && (await hasOpenRequestAttempt(view.requestId))) {
          const seen = await reconcileOrder(view.orderId);
          if (seen === "unknown" || seen === "review") return NextResponse.json({ state: seen });
        }
        const now = await paymentRequestByToken(token);
        return NextResponse.json({ state: now?.state === "open" ? "unpaid" : (now?.state ?? "closed") });
      }
    }
  });
}
