import { NextResponse, type NextRequest } from "next/server";
import { addressPatch, deleteAddress, updateAddress } from "@/lib/server/customer/addresses";
import { requireCustomerApi } from "@/lib/server/customer/auth";
import { badRequest, handle } from "@/lib/server/errors";
import { assertSameOrigin, readJson } from "@/lib/server/http";

const idOf = async (ctx: RouteContext<"/api/me/addresses/[id]">) => {
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id) || id <= 0) throw badRequest("잘못된 번호입니다.");
  return id;
};

/** 배송지 고치기. { isDefault: true } 만 보내면 기본 배송지로 지정한다 */
export async function PATCH(req: NextRequest, ctx: RouteContext<"/api/me/addresses/[id]">) {
  return handle(async () => {
    assertSameOrigin(req);
    const me = await requireCustomerApi();
    const address = await updateAddress(me.id, await idOf(ctx), addressPatch.parse(await readJson(req)));
    return NextResponse.json({ address });
  });
}

/** 배송지 삭제 (기본 배송지를 지우면 가장 최근에 쓴 주소가 기본이 된다) */
export async function DELETE(req: NextRequest, ctx: RouteContext<"/api/me/addresses/[id]">) {
  return handle(async () => {
    assertSameOrigin(req);
    const me = await requireCustomerApi();
    await deleteAddress(me.id, await idOf(ctx));
    return NextResponse.json({ ok: true });
  });
}
