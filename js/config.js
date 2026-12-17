// 쇼핑몰 연결 설정 — 비어 있으면 결제·회원 기능 없이 디자인 시안으로 동작한다.
// 값은 docs/shop-setup.md 순서대로 넣는다. 여기 들어가는 값은 모두 공개돼도 되는 키다 (시크릿 키는 절대 넣지 않는다).
window.SHOP_CONFIG = {
  supabaseUrl: "",       // https://<프로젝트>.supabase.co
  supabaseAnonKey: "",   // Supabase → Project Settings → API → anon public
  tossClientKey: "",     // 토스페이먼츠 결제위젯 클라이언트 키 (test_gck_... / live_gck_...)
};
