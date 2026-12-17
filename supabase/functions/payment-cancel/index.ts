// 관리자 결제 취소(전액 환불): 토스페이먼츠에 취소 요청 → 쿠폰 · 적립금 되돌림
import { admin, handler, json, requireAdmin, toss, UserError } from "../_shared/common.ts";

Deno.serve(handler(async req => {
  await requireAdmin(req);
  const { orderId, reason } = await req.json().catch(() => ({}));
  const cancelReason = String(reason || "").trim().slice(0, 100) || "판매자 취소";
  const { data: o } = await admin.from("orders").select("*").eq("id", orderId).maybeSingle();
  if (!o) throw new UserError("주문을 찾을 수 없어요", 404);
  if (o.status === "cancelled") return json(req, { order: o });
  if (o.status === "pending" || o.status === "failed") throw new UserError("결제되지 않은 주문이에요");
  if (o.payment_key) {
    const r = await toss(`/v1/payments/${o.payment_key}/cancel`, { cancelReason }, `cancel-${orderId}`);
    if (!r.ok && r.data?.code !== "ALREADY_CANCELED_PAYMENT") throw new UserError(r.data?.message || "결제 취소에 실패했어요");
  }
  const { data, error } = await admin.rpc("cancel_order", { p_order: orderId, p_reason: cancelReason });
  if (error) throw error;
  return json(req, { order: data });
}));
