import { NextResponse, type NextRequest } from "next/server";
import { claimCreateSchema, claimWithdrawSchema, createClaim, orderClaimView, withdrawClaim } from "@/lib/server/claims";
import { handle, notFound, tooMany } from "@/lib/server/errors";
import { assertSameOrigin, readJson } from "@/lib/server/http";
import { ORDER_NO_RE, orderViewer } from "@/lib/server/order-access";
import { findOwnOrder } from "@/lib/server/orders";
import { hit } from "@/lib/server/rate-limit";

/**
 * 고객 취소·반품·교환 신청. 주문한 회원 본인, 같은 브라우저의 비회원 주문, 비회원 주문조회를 통과한 브라우저만 다룰 수 있다
 * (카드 결제·옵션 변경 화면과 같은 조건: order-access.ts 의 orderViewer + findOwnOrder).
 */
async function own(orderNo: string) {
  if (!ORDER_NO_RE.test(orderNo)) throw notFound("주문");
  const { customer, who } = await orderViewer();
  const order = await findOwnOrder(orderNo, who);
  if (!order) throw notFound("주문");
  return { order, customerId: customer?.id ?? null };
}

/** 지금 신청할 수 있는 상품과 이 주문의 신청 내역 */
export async function GET(_req: NextRequest, ctx: RouteContext<"/api/orders/[orderNo]/claims">) {
  return handle(async () => {
    const { order, customerId } = await own((await ctx.params).orderNo);
    return NextResponse.json({ view: await orderClaimView(order, customerId) });
  });
}

/** 신청 접수. 바뀐 신청 영역을 돌려준다 */
export async function POST(req: NextRequest, ctx: RouteContext<"/api/orders/[orderNo]/claims">) {
  return handle(async () => {
    assertSameOrigin(req);
    const input = claimCreateSchema.parse(await readJson(req));
    const { order, customerId } = await own((await ctx.params).orderNo);
    if ((await hit(`claim:${order.id}`, 60 * 60_000)) > 20) throw tooMany("신청을 너무 많이 시도했습니다. 잠시 뒤에 다시 시도해 주세요.");
    const id = await createClaim(order, customerId, input);
    return NextResponse.json({ id, view: await orderClaimView(order, customerId) }, { status: 201 });
  });
}

/** 신청 철회 ({ action: "withdraw", claimId }). 아직 처리 전인 신청만 */
export async function PATCH(req: NextRequest, ctx: RouteContext<"/api/orders/[orderNo]/claims">) {
  return handle(async () => {
    assertSameOrigin(req);
    const input = claimWithdrawSchema.parse(await readJson(req));
    const { order, customerId } = await own((await ctx.params).orderNo);
    await withdrawClaim(order, input.claimId);
    return NextResponse.json({ view: await orderClaimView(order, customerId) });
  });
}
