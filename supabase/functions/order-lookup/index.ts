// 비회원 주문 조회: 주문번호 + 주문할 때 쓴 연락처
import { admin, handler, json, publicOrder, UserError } from "../_shared/common.ts";

const digits = (s: unknown) => String(s ?? "").replace(/\D/g, "");

Deno.serve(handler(async req => {
  const { orderId, phone } = await req.json().catch(() => ({}));
  const id = String(orderId || "").trim().toUpperCase();
  if (!/^CL\d{8}-[A-Z0-9]{6}$/.test(id) || digits(phone).length < 10) throw new UserError("주문번호와 연락처를 확인해 주세요");
  const { data: o } = await admin.from("orders").select("*").eq("id", id).maybeSingle();
  // 주문이 없을 때와 연락처가 틀렸을 때 같은 답을 준다 (주문번호 추측 방지)
  if (!o || digits(o.phone) !== digits(phone) || o.status === "pending") throw new UserError("일치하는 주문이 없어요", 404);
  return json(req, { order: publicOrder(o) });
}));
