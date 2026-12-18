import { NextResponse, type NextRequest } from "next/server";
import { changePassword, requireCustomerApi } from "@/lib/server/customer/auth";
import { passwordChangeSchema } from "@/lib/server/customer/validation";
import { handle } from "@/lib/server/errors";
import { assertSameOrigin, readJson } from "@/lib/server/http";

export async function POST(req: NextRequest) {
  return handle(async () => {
    assertSameOrigin(req);
    const c = await requireCustomerApi();
    const { current, next } = passwordChangeSchema.parse(await readJson(req));
    await changePassword(c.id, current, next);
    return NextResponse.json({ ok: true });
  });
}
