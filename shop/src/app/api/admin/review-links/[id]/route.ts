import { NextResponse, type NextRequest } from "next/server";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { badRequest, handle } from "@/lib/server/errors";
import { readJson } from "@/lib/server/http";
import { deleteLinkGroup, saveLinkGroup } from "@/lib/server/reviews";
import { linkInput } from "../input";

const idOf = async (ctx: RouteContext<"/api/admin/review-links/[id]">) => {
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id) || id <= 0) throw badRequest("잘못된 번호입니다.");
  return id;
};

export async function PUT(req: NextRequest, ctx: RouteContext<"/api/admin/review-links/[id]">) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "reviews", "write");
    const id = await idOf(ctx);
    const input = linkInput.parse(await readJson(req));
    await saveLinkGroup(id, input);
    await audit(admin.id, "review-link.update", `review-link:${id}`, input);
    return NextResponse.json({ ok: true });
  });
}

export async function DELETE(req: NextRequest, ctx: RouteContext<"/api/admin/review-links/[id]">) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "reviews", "write");
    const id = await idOf(ctx);
    await deleteLinkGroup(id);
    await audit(admin.id, "review-link.delete", `review-link:${id}`);
    return NextResponse.json({ ok: true });
  });
}
