import { NextResponse, type NextRequest } from "next/server";
import { getCart, removeItem, updateItem } from "@/lib/server/cart";
import { handle } from "@/lib/server/errors";
import { idParam, updateCartItemSchema } from "@/lib/server/validation";
import { assertSameOrigin, readJson } from "@/lib/server/http";

type Ctx = RouteContext<"/api/cart/items/[id]">;

export async function PATCH(req: NextRequest, ctx: Ctx) {
  return handle(async () => {
    assertSameOrigin(req);
    const id = idParam.parse((await ctx.params).id);
    const { quantity } = updateCartItemSchema.parse(await readJson(req));
    await updateItem(id, quantity);
    return NextResponse.json({ cart: await getCart() });
  });
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  return handle(async () => {
    assertSameOrigin(req);
    const id = idParam.parse((await ctx.params).id);
    await removeItem(id);
    return NextResponse.json({ cart: await getCart() });
  });
}
