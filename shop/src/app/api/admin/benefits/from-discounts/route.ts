import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { moveDiscountGroupToBenefit } from "@/lib/server/benefits";
import { handle } from "@/lib/server/errors";
import { readJson } from "@/lib/server/http";

const input = z.object({ pct: z.coerce.number().int().min(1).max(99) });

/** 상품에 직접 넣은 할인가 한 묶음(할인율)을 고객 혜택으로 옮긴다 */
export async function POST(req: NextRequest) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "products", "write");
    const { pct } = input.parse(await readJson(req));
    const res = await moveDiscountGroupToBenefit(pct);
    await audit(admin.id, "benefit.from_discounts", `benefit:${res.id}`, { pct, moved: res.moved });
    return NextResponse.json(res, { status: 201 });
  });
}
