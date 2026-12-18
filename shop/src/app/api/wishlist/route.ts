import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getCustomer, requireCustomerApi } from "@/lib/server/customer/auth";
import { handle } from "@/lib/server/errors";
import { assertSameOrigin, readJson } from "@/lib/server/http";
import { isWished, listWishIds, toggleWish } from "@/lib/server/wishlist";

const noStore = { headers: { "Cache-Control": "private, no-store" } };

/** 보관함. ?productId= 를 주면 그 상품이 담겼는지, 없으면 내 보관함의 상품 번호들. 로그인하지 않았으면 빈 값 */
export async function GET(req: NextRequest) {
  return handle(async () => {
    const me = await getCustomer();
    const productId = Number(req.nextUrl.searchParams.get("productId"));
    if (Number.isInteger(productId) && productId > 0) return NextResponse.json({ loggedIn: !!me, wished: me ? await isWished(me.id, productId) : false }, noStore);
    return NextResponse.json({ loggedIn: !!me, ids: me ? await listWishIds(me.id) : [] }, noStore);
  });
}

/** 담기/빼기 (누를 때마다 바뀐다). 회원만 */
export async function POST(req: NextRequest) {
  return handle(async () => {
    assertSameOrigin(req);
    const me = await requireCustomerApi();
    const { productId } = z.object({ productId: z.coerce.number().int().positive() }).parse(await readJson(req));
    return NextResponse.json({ wished: await toggleWish(me.id, productId) }, noStore);
  });
}