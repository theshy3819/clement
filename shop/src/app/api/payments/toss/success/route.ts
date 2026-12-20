import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { extraPathAfterConfirm, pathAfterConfirm } from "@/lib/server/payments/return-url";
import { confirmPayment, extraTokenOfAttempt } from "@/lib/server/payments/service";
import { TOSS_ORDER_ID_RE } from "@/lib/server/payments/toss";
import { clientIp, hit } from "@/lib/server/rate-limit";

const query = z.object({
  paymentKey: z.string().min(1).max(200),
  orderId: z.string().regex(TOSS_ORDER_ID_RE),
  // 숫자가 아닌 값·소수·음수는 받지 않는다
  amount: z.string().regex(/^[1-9]\d{0,9}$/).transform(Number),
});

/**
 * 토스페이먼츠 결제창이 결제 인증을 마친 고객을 돌려보내는 주소 (successUrl).
 * 여기서 승인을 요청한다: 주소의 금액이 결제창을 연 금액·지금 받을 금액과 같을 때만 승인하고, 결과에 따라 주문 완료 또는 결제 화면으로 보낸다.
 * 결제 앱에서 다른 브라우저로 돌아올 수 있어 로그인·장바구니 쿠키를 요구하지 않는다 (결제 키와 주문번호·금액이 모두 맞아야 승인된다).
 * 같은 주소를 다시 열어도(새로고침·뒤로 가기) 한 번만 승인된다.
 */
export async function GET(req: NextRequest) {
  const to = (path: string) => NextResponse.redirect(new URL(path, req.nextUrl.origin), 303);
  const parsed = query.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!parsed.success) return to("/");
  if ((await hit(`pay-return:${clientIp(req.headers)}`, 10 * 60_000)) > 60) return to("/");
  try {
    const out = await confirmPayment({ provider: "toss", pgOrderId: parsed.data.orderId, paymentKey: parsed.data.paymentKey, amount: parsed.data.amount });
    // 추가 결제 요청의 결제창이었으면 그 결제 화면으로 돌려보낸다
    const extra = await extraTokenOfAttempt("toss", parsed.data.orderId);
    return to(extra ? extraPathAfterConfirm(extra, out) : pathAfterConfirm(out));
  } catch (e) {
    console.error("[payments] 승인 처리 오류", e instanceof Error ? e.message : e);
    return to("/");
  }
}
