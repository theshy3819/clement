import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { requireOwner } from "@/lib/server/admin/members";
import { purgeProducts, restoreProducts } from "@/lib/server/admin/products";
import { handle } from "@/lib/server/errors";
import { readJson } from "@/lib/server/http";
import { purgeReviews, restoreReviews } from "@/lib/server/reviews";

/**
 * 휴지통: 복구(restore) · 완전히 삭제(purge).
 * 복구는 그 메뉴의 관리 권한, 완전히 삭제는 되돌릴 수 없으므로 대표만.
 */
export async function POST(req: NextRequest) {
  return handle(async () => {
    const { kind, action, ids } = z
      .object({
        kind: z.enum(["product", "review"]),
        action: z.enum(["restore", "purge"]),
        ids: z.array(z.coerce.number().int().positive()).min(1, "항목을 고르세요.").max(200),
      })
      .parse(await readJson(req));
    const admin = await requireAdminApi(req, kind === "product" ? "products" : "reviews", "write");
    if (action === "purge") requireOwner(admin, "휴지통에서 완전히 삭제");

    let n: number;
    if (kind === "product") {
      n = action === "restore" ? await restoreProducts(admin, ids) : await purgeProducts(admin, ids);
    } else {
      n = action === "restore" ? await restoreReviews(ids) : await purgeReviews(ids);
      await audit(admin.id, `review.${action}`, `reviews:${ids.join(",")}`, { n });
    }
    return NextResponse.json({ ok: true, n, skipped: ids.length - n });
  });
}
