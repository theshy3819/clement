import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireAdminApi } from "@/lib/server/admin/auth";
import { requireOwner } from "@/lib/server/admin/members";
import { bulkDeleteProducts, bulkUpdateProducts } from "@/lib/server/admin/products";
import { handle } from "@/lib/server/errors";
import { readJson } from "@/lib/server/http";
import { queueRestockAlerts } from "@/lib/server/restock";

const won = z.coerce.number().int().min(0).max(100_000_000);

/** 목록 선택수정 */
export async function PATCH(req: NextRequest) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "products", "write");
    const { rows } = z
      .object({
        rows: z
          .array(
            z.object({
              id: z.number().int().positive(),
              name: z.string().trim().min(1, "상품명을 입력하세요.").max(100),
              categoryId: z.string().min(1, "기본 분류는 반드시 골라야 합니다."),
              price: won.refine((n) => n > 0, "정가를 입력하세요."),
              salePrice: won.nullable(),
              status: z.enum(["active", "hidden", "soldout"]),
            }),
          )
          .min(1)
          .max(200),
      })
      .parse(await readJson(req));
    await bulkUpdateProducts(admin, rows);
    // 품절을 판매중으로 돌렸으면 재입고 알림을 응답 뒤에 보낸다
    queueRestockAlerts();
    return NextResponse.json({ ok: true });
  });
}

/** 선택삭제 (대표 관리자만, 원본도 최고관리자만). 주문 이력 있는 상품은 건너뜀 */
export async function DELETE(req: NextRequest) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "products", "write");
    requireOwner(admin, "상품 선택삭제");
    const { ids } = z.object({ ids: z.array(z.number().int().positive()).min(1).max(200) }).parse(await readJson(req));
    return NextResponse.json(await bulkDeleteProducts(admin, ids));
  });
}
