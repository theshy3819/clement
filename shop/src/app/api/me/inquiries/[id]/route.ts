import { NextResponse, type NextRequest } from "next/server";
import { requireCustomerApi } from "@/lib/server/customer/auth";
import { badRequest, handle } from "@/lib/server/errors";
import { assertSameOrigin } from "@/lib/server/http";
import { deleteMyInquiry } from "@/lib/server/inquiries";

/** 내 문의 삭제 (답변 전만) */
export async function DELETE(req: NextRequest, ctx: RouteContext<"/api/me/inquiries/[id]">) {
  return handle(async () => {
    assertSameOrigin(req);
    const me = await requireCustomerApi();
    const id = Number((await ctx.params).id);
    if (!Number.isInteger(id) || id <= 0) throw badRequest("잘못된 번호입니다.");
    await deleteMyInquiry(me.id, id);
    return NextResponse.json({ ok: true });
  });
}
