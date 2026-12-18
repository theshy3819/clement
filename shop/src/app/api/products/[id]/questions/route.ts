import { NextResponse, type NextRequest } from "next/server";
import { getCustomer, requireCustomerApi } from "@/lib/server/customer/auth";
import { badRequest, handle } from "@/lib/server/errors";
import { assertSameOrigin, readJson } from "@/lib/server/http";
import { createQuestion, listProductQuestions, questionInput } from "@/lib/server/questions";
import { limit } from "@/lib/server/rate-limit";

const productIdOf = async (ctx: RouteContext<"/api/products/[id]/questions">) => {
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id) || id <= 0) throw badRequest("잘못된 상품 번호입니다.");
  return id;
};

/** 상품 문의 목록. 비밀글 내용은 작성자에게만 */
export async function GET(req: NextRequest, ctx: RouteContext<"/api/products/[id]/questions">) {
  return handle(async () => {
    const id = await productIdOf(ctx);
    const me = await getCustomer();
    const page = Math.max(1, Number(req.nextUrl.searchParams.get("page")) || 1);
    return NextResponse.json(await listProductQuestions(id, me?.id ?? null, page), { headers: { "Cache-Control": "private, no-store" } });
  });
}

/** 문의 작성 (회원) */
export async function POST(req: NextRequest, ctx: RouteContext<"/api/products/[id]/questions">) {
  return handle(async () => {
    assertSameOrigin(req);
    const me = await requireCustomerApi();
    const id = await productIdOf(ctx);
    // 도배 방지: 한 시간에 10건 (1:1 문의와 같다)
    await limit(`question:${me.id}`, 10, 3_600_000, "문의를 너무 많이 남기셨습니다. 잠시 후 다시 시도해 주세요.");
    const qid = await createQuestion(me, id, questionInput.parse(await readJson(req)));
    return NextResponse.json({ id: qid }, { status: 201 });
  });
}
