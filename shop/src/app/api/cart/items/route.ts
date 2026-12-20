import { NextResponse, type NextRequest } from "next/server";
import { addItems, getCart } from "@/lib/server/cart";
import { handle } from "@/lib/server/errors";
import { addCartItemSchema } from "@/lib/server/validation";
import { assertSameOrigin, readJson } from "@/lib/server/http";

export async function POST(req: NextRequest) {
  return handle(async () => {
    assertSameOrigin(req);
    const { items } = addCartItemSchema.parse(await readJson(req));
    await addItems(items);
    return NextResponse.json({ cart: await getCart() }, { status: 201 });
  });
}
