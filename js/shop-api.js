/* 쇼핑몰 서버 연결 (Supabase) — 회원 · 쿠폰 · 적립금 · 주문
   js/config.js 가 비어 있으면 SHOP.on = false 이고, 각 화면은 기존 시안 동작을 그대로 쓴다. */
(() => {
  const C = window.SHOP_CONFIG || {};
  const on = !!(C.supabaseUrl && C.supabaseAnonKey && window.supabase);
  const sb = on ? window.supabase.createClient(C.supabaseUrl, C.supabaseAnonKey) : null;

  const STATUS = { pending: "결제 대기", paid: "결제 완료", preparing: "상품 준비중", shipped: "배송중", delivered: "배송 완료", cancelled: "취소", failed: "결제 실패" };
  const STEP = { paid: 0, preparing: 1, shipped: 2, delivered: 3 };
  const trackUrl = (carrier, no) => `https://search.naver.com/search.naver?query=${encodeURIComponent(`${carrier} ${no}`)}`;
  const mask = e => { const [a, b] = String(e || "").split("@"); return b ? `${a.slice(0, 2)}${"*".repeat(Math.max(2, a.length - 2))}@${b}` : ""; };

  async function session() { if (!sb) return null; const { data } = await sb.auth.getSession(); return data.session; }

  // 서버 함수 호출. 로그인했으면 회원으로, 아니면 비회원으로 보낸다
  async function fn(name, body) {
    const s = await session();
    let res;
    try {
      res = await fetch(`${C.supabaseUrl}/functions/v1/${name}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: C.supabaseAnonKey, Authorization: `Bearer ${s ? s.access_token : C.supabaseAnonKey}` },
        body: JSON.stringify(body),
      });
    } catch { throw new Error("서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요."); }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "처리 중 오류가 발생했어요");
    return data;
  }

  // 로그인한 회원 정보 (없으면 null). 화면 위쪽 이름 표시(KL.user)도 맞춰 둔다
  async function me() {
    const s = await session();
    if (!s) { if (window.KL && KL.user.get()) { KL.user.clear(); KL.syncUser && KL.syncUser(); } return null; }
    const { data: p } = await sb.from("profiles").select("*").eq("id", s.user.id).maybeSingle();
    const u = { id: s.user.id, email: s.user.email, name: p?.name || s.user.email.split("@")[0], phone: p?.phone || "", points: p?.points ?? 0, isAdmin: !!p?.is_admin };
    if (window.KL) { KL.user.set({ name: u.name, email: mask(u.email) }); KL.syncUser && KL.syncUser(); }
    return u;
  }

  async function coupons() {
    const s = await session(); if (!s) return [];
    const { data } = await sb.from("user_coupons").select("id, expires_at, used_at, coupons(name, rate, amount, min_order, max_discount, first_order_only)")
      .eq("user_id", s.user.id).is("used_at", null).gt("expires_at", new Date().toISOString()).order("expires_at");
    return (data || []).map(x => ({ id: x.id, expires: x.expires_at, ...x.coupons }));
  }

  async function signOut() { if (sb) await sb.auth.signOut(); if (window.KL) KL.user.clear(); }

  window.SHOP = { on, sb, fn, me, coupons, session, signOut, STATUS, STEP, trackUrl, mask, tossClientKey: C.tossClientKey || "" };
})();
