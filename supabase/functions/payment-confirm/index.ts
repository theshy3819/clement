// 결제 승인: 결제창에서 돌아온 값(paymentKey, orderId, amount)을 저장된 주문과 맞춰 본 뒤 토스페이먼츠에 승인 요청
import { admin, handler, json, publicOrder, toss, UserError } from "../_shared/common.ts";

Deno.serve(handler(async req => {
  const { paymentKey, orderId, amount } = await req.json().catch(() => ({}));
  if (!paymentKey || !orderId) throw new UserError("결제 정보가 없어요");
  const { data: o } = await admin.from("orders").select("*").eq("id", orderId).maybeSingle();
  if (!o) throw new UserError("주문을 찾을 수 없어요", 404);
  if (o.status !== "pending") {
    if (o.payment_key === paymentKey) return json(req, { order: publicOrder(o) });   // 새로고침 등으로 다시 들어온 경우
    throw new UserError("이미 처리된 주문이에요");
  }
  // 금액이 저장된 주문과 다르면 승인하지 않는다 (결제창에서 금액을 바꾼 경우)
  if (Number(amount) !== o.total) {
    await admin.rpc("cancel_order", { p_order: orderId, p_reason: "금액 불일치" });
    throw new UserError("결제 금액이 주문과 달라 결제를 진행하지 않았어요");
  }
  // 그 사이 쿠폰을 다른 주문에 썼거나 적립금이 모자라면 승인 전에 멈춘다
  if (o.user_coupon_id) {
    const { data: uc } = await admin.from("user_coupons").select("used_at").eq("id", o.user_coupon_id).single();
    if (uc?.used_at) { await admin.rpc("cancel_order", { p_order: orderId, p_reason: "쿠폰 이미 사용" }); throw new UserError("이미 사용한 쿠폰이에요. 다시 주문해 주세요"); }
  }
  if (o.point_used > 0) {
    const { data: pr } = await admin.from("profiles").select("points").eq("id", o.user_id).single();
    if ((pr?.points ?? 0) < o.point_used) { await admin.rpc("cancel_order", { p_order: orderId, p_reason: "적립금 부족" }); throw new UserError("적립금이 부족해요. 다시 주문해 주세요"); }
  }

  const r = await toss("/v1/payments/confirm", { paymentKey, orderId, amount: o.total }, `confirm-${orderId}`);
  if (!r.ok) {
    await admin.rpc("cancel_order", { p_order: orderId, p_reason: `승인 실패: ${r.data?.code || r.status}` });
    throw new UserError(r.data?.message || "결제 승인에 실패했어요");
  }
  const method = [r.data.method, r.data.easyPay?.provider, r.data.card?.issuerCode && r.data.card?.installmentPlanMonths ? `${r.data.card.installmentPlanMonths}개월` : ""]
    .filter(Boolean).join(" · ");
  const { data: done, error } = await admin.rpc("finalize_order", {
    p_order: orderId, p_payment_key: paymentKey, p_method: method, p_receipt: r.data.receipt?.url ?? null,
  });
  if (error) {
    // 저장에 실패하면 돈만 빠져나가지 않게 결제를 바로 취소한다
    await toss(`/v1/payments/${paymentKey}/cancel`, { cancelReason: "주문 저장 실패" }, `cancel-${orderId}`);
    await admin.rpc("cancel_order", { p_order: orderId, p_reason: "주문 저장 실패" });
    throw error;
  }
  return json(req, { order: publicOrder(done) });
}));
