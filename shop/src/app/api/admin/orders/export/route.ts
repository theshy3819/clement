import { type NextRequest } from "next/server";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { exportOrdersCsv } from "@/lib/server/admin/order-files";
import { readOrderListOpts } from "@/lib/server/admin/orders";
import { handle } from "@/lib/server/errors";

/** 주문 엑셀(CSV) 내려받기. 주문관리 화면과 같은 조건 ?tab=&q=&from=YYYY-MM-DD&to=YYYY-MM-DD&method= (주문 상세목록은 st·misu·cancel·refund·point·coupon 도) */
export async function GET(req: NextRequest) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "orders");
    const p = req.nextUrl.searchParams;
    const opts = { ...readOrderListOpts((k) => p.get(k)), itemStatus: p.get("item") || undefined };
    const { csv, orders } = await exportOrdersCsv(opts);
    // 개인정보가 담긴 파일이므로 누가 언제 받았는지 남긴다
    await audit(admin.id, "order.export", "orders", { ...opts, orders });
    const stamp = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 16).replace(/[-T:]/g, "");
    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="orders-${stamp}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  });
}
