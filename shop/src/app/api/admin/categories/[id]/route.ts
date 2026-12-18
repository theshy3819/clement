import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { deleteCategory, moveCategory, setCategoryParent, updateCategory } from "@/lib/server/admin/categories";
import { autoRuleInput } from "@/lib/category-auto-rule";
import { handle } from "@/lib/server/errors";
import { readJson } from "@/lib/server/http";

const patchInput = z.object({
  name: z.string().trim().min(1, "분류 이름을 입력하세요.").max(30).optional(),
  visible: z.boolean().optional(),
  move: z.enum(["up", "down"]).optional(),
  // 상위 분류 바꾸기. null 이면 대분류로
  parentId: z.string().trim().max(60).nullable().optional(),
  // 자동 규칙 (null 이면 보통 분류로) · 메뉴 강조
  autoRule: autoRuleInput.optional(),
  accent: z.boolean().optional(),
});

export async function PATCH(req: NextRequest, ctx: RouteContext<"/api/admin/categories/[id]">) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "products", "write");
    const { id } = await ctx.params;
    const input = patchInput.parse(await readJson(req));
    if (input.parentId !== undefined) await setCategoryParent(id, input.parentId || null);
    if (input.move) await moveCategory(id, input.move);
    if (input.name !== undefined || input.visible !== undefined || input.autoRule !== undefined || input.accent !== undefined) await updateCategory(id, input);
    await audit(admin.id, "category.update", `category:${id}`, input);
    return NextResponse.json({ ok: true });
  });
}

export async function DELETE(req: NextRequest, ctx: RouteContext<"/api/admin/categories/[id]">) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "products", "write");
    const { id } = await ctx.params;
    await deleteCategory(id);
    await audit(admin.id, "category.delete", `category:${id}`);
    return NextResponse.json({ ok: true });
  });
}
