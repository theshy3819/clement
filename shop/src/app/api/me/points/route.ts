import { NextResponse } from "next/server";
import { requireCustomerApi } from "@/lib/server/customer/auth";
import { handle } from "@/lib/server/errors";
import { listPointLedger, pointBalance } from "@/lib/server/points";

export async function GET() {
  return handle(async () => {
    const c = await requireCustomerApi();
    const [balance, history] = await Promise.all([pointBalance(c.id), listPointLedger(c.id, 100)]);
    return NextResponse.json({ balance, history }, { headers: { "Cache-Control": "private, no-store" } });
  });
}
