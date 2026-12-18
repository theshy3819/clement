import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireAdminApi } from "@/lib/server/admin/auth";
import { saveStock } from "@/lib/server/admin/products";
import { handle } from "@/lib/server/errors";
import { readJson } from "@/lib/server/http";
import { queueRestockAlerts } from "@/lib/server/restock";

const qty = z.coerce.number().int().min(0).max(1_000_000);

/** 재고 일괄 저장 (바꾼 줄만) */
export async function PUT(req: NextRequest) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "products", "write");
    const { rows } = z
      .object({ rows: z.array(z.object({ id: z.number().int().positive(), stock: qty, baseStock: z.number().int(), notifyQty: qty })).min(1).max(500) })
      .parse(await readJson(req));
    await saveStock(admin, rows);
    // 품절이 풀린 옵션의 재입고 알림을 응답 뒤에 보낸다 (크론을 기다리지 않게)
    queueRestockAlerts();
    return NextResponse.json({ ok: true });
  });
}
