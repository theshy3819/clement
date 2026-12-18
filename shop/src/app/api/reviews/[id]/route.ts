import { NextResponse, type NextRequest } from "next/server";
import { requireCustomerApi } from "@/lib/server/customer/auth";
import { badRequest, handle } from "@/lib/server/errors";
import { assertSameOrigin } from "@/lib/server/http";
import { deleteMyReview } from "@/lib/server/reviews";

/** 본인 후기 지우기 (받은 후기 적립금은 회수) */
export async function DELETE(req: NextRequest, ctx: RouteContext<"/api/reviews/[id]">) {
  return handle(async () => {
    assertSameOrigin(req);
    const c = await requireCustomerApi();
    const id = Number((await ctx.params).id);
    if (!Number.isInteger(id) || id <= 0) throw badRequest("잘못된 후기입니다.");
    await deleteMyReview(c.id, id);
    return NextResponse.json({ ok: true });
  });
}
