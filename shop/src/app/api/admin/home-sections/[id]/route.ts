import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { deleteHomeSection, homeSectionInput, moveHomeSection, updateHomeSection } from "@/lib/server/admin/home-sections";
import { badRequest, handle } from "@/lib/server/errors";
import { readJson } from "@/lib/server/http";

const idOf = async (ctx: RouteContext<"/api/admin/home-sections/[id]">) => {
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id) || id <= 0) throw badRequest("잘못된 번호입니다.");
  return id;
};

export async function PUT(req: NextRequest, ctx: RouteContext<"/api/admin/home-sections/[id]">) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "display");
    const id = await idOf(ctx);
    const input = homeSectionInput.parse(await readJson(req));
    await updateHomeSection(id, input);
    await audit(admin.id, "home_section.update", `home_section:${id}`, input);
    return NextResponse.json({ ok: true });
  });
}

/** 순서 바꾸기: { move: "up" | "down" } */
export async function PATCH(req: NextRequest, ctx: RouteContext<"/api/admin/home-sections/[id]">) {
  return handle(async () => {
    await requireAdminApi(req, "display");
    const { move } = z.object({ move: z.enum(["up", "down"]) }).parse(await readJson(req));
    await moveHomeSection(await idOf(ctx), move);
    return NextResponse.json({ ok: true });
  });
}

export async function DELETE(req: NextRequest, ctx: RouteContext<"/api/admin/home-sections/[id]">) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "display");
    const id = await idOf(ctx);
    await deleteHomeSection(id);
    await audit(admin.id, "home_section.delete", `home_section:${id}`);
    return NextResponse.json({ ok: true });
  });
}
