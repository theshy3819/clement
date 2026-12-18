import { NextResponse, type NextRequest } from "next/server";
import { addressInput, createAddress, listAddresses, MAX_ADDRESSES } from "@/lib/server/customer/addresses";
import { requireCustomerApi } from "@/lib/server/customer/auth";
import { handle } from "@/lib/server/errors";
import { assertSameOrigin, readJson } from "@/lib/server/http";

/** 내 배송지 주소록 */
export async function GET() {
  return handle(async () => {
    const me = await requireCustomerApi();
    return NextResponse.json({ addresses: await listAddresses(me.id), max: MAX_ADDRESSES }, { headers: { "Cache-Control": "private, no-store" } });
  });
}

/** 배송지 추가 */
export async function POST(req: NextRequest) {
  return handle(async () => {
    assertSameOrigin(req);
    const me = await requireCustomerApi();
    const address = await createAddress(me.id, addressInput.parse(await readJson(req)));
    return NextResponse.json({ address }, { status: 201 });
  });
}
