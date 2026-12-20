import { eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { BADGE_ID, BADGES_MAX } from "@/lib/badges";
import { getSettings } from "@/lib/server/settings";
import { invalidateCatalog } from "@/lib/server/catalog";
import { badRequest, handle, notFound } from "@/lib/server/errors";
import { readJson } from "@/lib/server/http";

/** 상품 목록에서 상품유형(배지) 바로 바꾸기. 쇼핑몰 설정의 배지 목록에 있는 것만 남긴다 */
export async function PATCH(req: NextRequest, ctx: RouteContext<"/api/admin/products/[id]/badges">) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "products");
    const id = Number((await ctx.params).id);
    if (!Number.isInteger(id) || id <= 0) throw badRequest("잘못된 상품 번호입니다.");
    const { badges } = z.object({ badges: z.array(z.string().regex(BADGE_ID)).max(BADGES_MAX * 2) }).parse(await readJson(req));
    const known = new Set((await getSettings()).badges.map((b) => b.id));
    const unique = [...new Set(badges)].filter((b) => known.has(b));
    const updated = await db
      .update(schema.products)
      .set({ badges: unique, updatedAt: new Date() })
      .where(eq(schema.products.id, id))
      .returning({ id: schema.products.id });
    if (!updated.length) throw notFound("상품");
    invalidateCatalog();
    await audit(admin.id, "product.badges", `product:${id}`, { badges: unique });
    return NextResponse.json({ badges: unique });
  });
}
