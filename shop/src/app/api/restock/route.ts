import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getCustomer } from "@/lib/server/customer/auth";
import { handle } from "@/lib/server/errors";
import { assertSameOrigin, readJson } from "@/lib/server/http";
import { clientIp } from "@/lib/server/rate-limit";
import { restockVariantIds, subscribeRestock, unsubscribeRestock } from "@/lib/server/restock";

const noStore = { headers: { "Cache-Control": "private, no-store" } };
const id = z.coerce.number().int().positive().max(2_147_483_647);
const email = z.string().trim().max(254).optional();

/** 재입고 알림 상태. ?productId= 상품에 회원이 걸어 둔 옵션 번호들과 알림을 받을 이메일. 로그인하지 않았으면 빈 값 */
export async function GET(req: NextRequest) {
  return handle(async () => {
    const me = await getCustomer();
    const productId = id.safeParse(req.nextUrl.searchParams.get("productId"));
    return NextResponse.json(
      { member: me ? { email: me.email } : null, variantIds: me && productId.success ? await restockVariantIds(me.id, productId.data) : [] },
      noStore,
    );
  });
}

/** 알림 신청. 회원은 계정 이메일로, 비회원은 적은 이메일로 */
export async function POST(req: NextRequest) {
  return handle(async () => {
    assertSameOrigin(req);
    const me = await getCustomer();
    const body = z.object({ variantId: id, email }).parse(await readJson(req));
    const r = await subscribeRestock({ variantId: body.variantId, customer: me, email: body.email, ip: clientIp(req.headers) });
    return NextResponse.json({ ok: true, contact: r.contact }, noStore);
  });
}

/** 알림 취소. 회원은 신청 번호(id) 또는 옵션(variantId), 비회원은 옵션 + 신청한 이메일 */
export async function DELETE(req: NextRequest) {
  return handle(async () => {
    assertSameOrigin(req);
    const me = await getCustomer();
    const body = z.object({ id: id.optional(), variantId: id.optional(), email }).parse(await readJson(req));
    const removed = await unsubscribeRestock({ customer: me, ...body, ip: clientIp(req.headers) });
    return NextResponse.json({ ok: true, removed }, noStore);
  });
}
