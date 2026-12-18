import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { createCategory, listAdminCategories } from "@/lib/server/admin/categories";
import { handle } from "@/lib/server/errors";
import { readJson } from "@/lib/server/http";

const createInput = z.object({
  parentId: z.string().trim().max(60).nullable().default(null),
  slug: z.string().trim().min(1, "주소용 영문 이름을 입력하세요.").max(30),
  name: z.string().trim().min(1, "분류 이름을 입력하세요.").max(30),
});

export async function GET(req: NextRequest) {
  return handle(async () => {
    await requireAdminApi(req, "products");
    return NextResponse.json({ categories: await listAdminCategories() });
  });
}

export async function POST(req: NextRequest) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "products", "write");
    const input = createInput.parse(await readJson(req));
    const category = await createCategory({ ...input, parentId: input.parentId || null });
    await audit(admin.id, "category.create", `category:${category.id}`, input);
    return NextResponse.json({ category }, { status: 201 });
  });
}
