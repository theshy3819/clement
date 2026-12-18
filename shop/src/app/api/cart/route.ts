import { NextResponse } from "next/server";
import { getCart } from "@/lib/server/cart";
import { handle } from "@/lib/server/errors";

export async function GET() {
  return handle(async () => NextResponse.json({ cart: await getCart() }));
}
