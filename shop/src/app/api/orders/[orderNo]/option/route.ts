import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { badRequest, conflict, handle, notFound, tooMany } from "@/lib/server/errors";
import { assertSameOrigin, readJson } from "@/lib/server/http";
import { orderViewer } from "@/lib/server/order-access";
import { lockOrder } from "@/lib/server/order-flow";
import { changeItemOption, optionChoices } from "@/lib/server/order-option";
import { findOwnOrder, toOrderDetail } from "@/lib/server/orders";
import { hit } from "@/lib/server/rate-limit";
import { getSettings } from "@/lib/server/settings";
import { invalidateCatalog } from "@/lib/server/catalog";

const changeSchema = z.object({
  itemId: z.coerce.number().int().positive(),
  fromVariantId: z.coerce.number().int().positive(),
  toVariantId: z.coerce.number().int().positive(),
});

/**
 * 주문 상품 옵션 변경 (배송 전, 같은 가격의 옵션만). 설정 checkout.customerOptionChange 를 켠 쇼핑몰에서만 된다. 주문한 회원 본인, 같은 브라우저의 비회원 주문,
 * 비회원 주문조회를 통과한 브라우저만 다룰 수 있다 (카드 결제 화면과 같은 조건).
 */
async function ownOrder(orderNo: string) {
  // 설정에서 켠 쇼핑몰만 (기본은 꺼짐). 화면에서 버튼을 숨기는 것과 별개로 여기서 막는다
  if (!(await getSettings()).checkout.customerOptionChange) throw conflict("OPTION_CHANGE_OFF", "옵션·상품 교환은 고객센터로 문의해 주세요.");
  const { who } = await orderViewer();
  const order = await findOwnOrder(orderNo, who);
  if (!order) throw notFound("주문");
  return order;
}

/** 고를 수 있는 옵션 (?itemId=) */
export async function GET(req: NextRequest, ctx: RouteContext<"/api/orders/[orderNo]/option">) {
  return handle(async () => {
    const order = await ownOrder((await ctx.params).orderNo);
    const itemId = Number(req.nextUrl.searchParams.get("itemId"));
    if (!Number.isInteger(itemId) || itemId <= 0) throw badRequest("상품을 확인해 주세요.");
    return NextResponse.json({ info: await optionChoices(db, order, itemId, false) });
  });
}

/** 옵션 변경 실행. 바뀐 주문 상세를 돌려준다 */
export async function POST(req: NextRequest, ctx: RouteContext<"/api/orders/[orderNo]/option">) {
  return handle(async () => {
    assertSameOrigin(req);
    const input = changeSchema.parse(await readJson(req));
    const order = await ownOrder((await ctx.params).orderNo);
    if ((await hit(`option:${order.id}`, 10 * 60_000)) > 20) throw tooMany("옵션 변경을 너무 많이 시도했습니다. 잠시 뒤에 다시 시도해 주세요.");
    await db.transaction(async (tx) => changeItemOption(tx, await lockOrder(tx, { id: order.id }), input, { type: "customer" }, "고객"));
    invalidateCatalog();
    const [fresh] = await db.select().from(schema.orders).where(eq(schema.orders.id, order.id));
    return NextResponse.json({ order: await toOrderDetail(fresh) });
  });
}
