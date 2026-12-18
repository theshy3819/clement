import { NextResponse, type NextRequest } from "next/server";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { deleteBenefit, saveBenefit } from "@/lib/server/benefits";
import { badRequest, handle } from "@/lib/server/errors";
import { readJson } from "@/lib/server/http";
import { benefitInput } from "../input";

const idOf = async (ctx: RouteContext<"/api/admin/benefits/[id]">) => {
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id) || id <= 0) throw badRequest("잘못된 번호입니다.");
  return id;
};

export async function PUT(req: NextRequest, ctx: RouteContext<"/api/admin/benefits/[id]">) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "products", "write");
    const id = await idOf(ctx);
    const input = benefitInput.parse(await readJson(req));
    await saveBenefit(id, input);
    await audit(admin.id, "benefit.update", `benefit:${id}`, { ...input, productIds: input.productIds.length });
    return NextResponse.json({ ok: true });
  });
}

/** 삭제하면 그 혜택으로 깎인 값은 바로 원래 판매가로 돌아간다 (읽을 때 계산하므로 되돌릴 것이 없다) */
export async function DELETE(req: NextRequest, ctx: RouteContext<"/api/admin/benefits/[id]">) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "products", "write");
    const id = await idOf(ctx);
    await deleteBenefit(id);
    await audit(admin.id, "benefit.delete", `benefit:${id}`);
    return NextResponse.json({ ok: true });
  });
}
