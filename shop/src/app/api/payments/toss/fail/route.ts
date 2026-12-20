import { NextResponse, type NextRequest } from "next/server";
import { extraPathAfterFail, pathAfterFail } from "@/lib/server/payments/return-url";
import { extraTokenOfAttempt, orderNoOfAttempt } from "@/lib/server/payments/service";
import { TOSS_ORDER_ID_RE } from "@/lib/server/payments/toss";
import { clientIp, hit } from "@/lib/server/rate-limit";

/**
 * 토스페이먼츠 결제창에서 결제하지 못한 고객을 돌려보내는 주소 (failUrl: code · message · orderId 가 붙는다).
 * 승인된 것이 없으므로 아무것도 바꾸지 않고 결제 화면으로 보낸다. 결제사가 붙인 문구는 화면에 옮기지 않고 코드로만 안내를 고른다.
 */
export async function GET(req: NextRequest) {
  const to = (path: string) => NextResponse.redirect(new URL(path, req.nextUrl.origin), 303);
  const q = req.nextUrl.searchParams;
  const orderId = q.get("orderId") ?? "";
  const code = (q.get("code") ?? "").slice(0, 80);
  if (!TOSS_ORDER_ID_RE.test(orderId)) return to("/");
  if ((await hit(`pay-return:${clientIp(req.headers)}`, 10 * 60_000)) > 60) return to("/");
  const extra = await extraTokenOfAttempt("toss", orderId);
  if (extra) return to(extraPathAfterFail(extra, code));
  return to(pathAfterFail(await orderNoOfAttempt("toss", orderId), code));
}
