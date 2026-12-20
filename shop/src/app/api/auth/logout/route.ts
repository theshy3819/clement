import { NextResponse, type NextRequest } from "next/server";
import { logout } from "@/lib/server/customer/auth";
import { handle } from "@/lib/server/errors";
import { assertSameOrigin } from "@/lib/server/http";

export async function POST(req: NextRequest) {
  return handle(async () => {
    assertSameOrigin(req);
    await logout();
    return NextResponse.json({ ok: true });
  });
}
