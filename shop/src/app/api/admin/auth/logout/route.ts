import { NextResponse, type NextRequest } from "next/server";
import { assertSameOrigin, logout } from "@/lib/server/admin/auth";
import { handle } from "@/lib/server/errors";

export async function POST(req: NextRequest) {
  return handle(async () => {
    assertSameOrigin(req);
    await logout();
    return NextResponse.json({ ok: true });
  });
}
