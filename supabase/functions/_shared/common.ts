// 서버 함수 공통: CORS · 응답 · Supabase 관리자 클라이언트 · 로그인한 회원 확인
import { createClient, SupabaseClient } from "npm:@supabase/supabase-js@2.45.4";

const ALLOWED = (Deno.env.get("ALLOWED_ORIGINS") || "").split(",").map(s => s.trim()).filter(Boolean);

export function cors(req: Request): Record<string, string> {
  const origin = req.headers.get("Origin") || "";
  const ok = !ALLOWED.length || ALLOWED.includes(origin);
  return {
    "Access-Control-Allow-Origin": ok ? origin || "*" : ALLOWED[0],
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

export const json = (req: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(req), "Content-Type": "application/json; charset=utf-8" } });

// 사용자에게 그대로 보여줄 수 있는 오류
export class UserError extends Error { status: number; constructor(msg: string, status = 400) { super(msg); this.status = status; } }

export function handler(fn: (req: Request) => Promise<Response>) {
  return async (req: Request) => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
    if (req.method !== "POST") return json(req, { error: "POST only" }, 405);
    try { return await fn(req); }
    catch (e) {
      if (e instanceof UserError) return json(req, { error: e.message }, e.status);
      console.error(e);
      return json(req, { error: "처리 중 오류가 발생했어요. 잠시 뒤 다시 시도해 주세요." }, 500);
    }
  };
}

export const admin: SupabaseClient = createClient(
  Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

// 요청을 보낸 회원 (비회원이면 null)
export async function userOf(req: Request): Promise<{ id: string; email?: string } | null> {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data } = await admin.auth.getUser(token);
  return data?.user ? { id: data.user.id, email: data.user.email } : null;
}

export async function requireAdmin(req: Request) {
  const u = await userOf(req);
  if (!u) throw new UserError("관리자 로그인이 필요해요", 401);
  const { data } = await admin.from("profiles").select("is_admin").eq("id", u.id).single();
  if (!data?.is_admin) throw new UserError("관리자만 할 수 있어요", 403);
  return u;
}

// 토스페이먼츠 API (시크릿 키는 서버에만)
export async function toss(path: string, body: unknown, idempotencyKey?: string) {
  const secret = Deno.env.get("TOSS_SECRET_KEY");
  if (!secret) throw new Error("TOSS_SECRET_KEY 가 설정되지 않았습니다");
  const res = await fetch("https://api.tosspayments.com" + path, {
    method: "POST",
    headers: {
      Authorization: "Basic " + btoa(secret + ":"),
      "Content-Type": "application/json",
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
    },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

// 고객에게 돌려줄 주문 정보 (내부 값 제외, 연락처 가림)
export function publicOrder(o: Record<string, any>) {
  const { user_id: _u, payment_key: _k, user_coupon_id: _c, ...rest } = o;
  return { ...rest, phone: String(o.phone || "").replace(/^(\d{3})-?(\d{3,4})-?(\d{4})$/, "$1-****-$3") };
}
