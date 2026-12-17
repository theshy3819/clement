# 쇼핑몰 서버 연결 (회원 · 쿠폰 · 적립금 · 주문 · 결제)

상품 · 배너는 지금처럼 GitHub(`js/products.js`, `js/banners.js`)에 있고, 돈과 사람에 관한 것만 Supabase에 둔다.
`js/config.js`가 비어 있으면 사이트는 예전처럼 **디자인 시안**으로 동작한다 (결제 · 회원 없음).

## 구조

| 어디 | 무엇 |
|---|---|
| `supabase/migrations/*.sql` | 회원(profiles) · 쿠폰 · 적립금 내역 · 주문 테이블, 권한(RLS), 가입 혜택, 배송 단계 · 취소 · 매출 함수 |
| `supabase/functions/order-create` | 장바구니 → 서버에서 금액을 다시 계산해 '결제 대기' 주문 저장 |
| `supabase/functions/payment-confirm` | 결제창에서 돌아오면 금액을 맞춰 보고 토스페이먼츠에 승인 요청 → 결제 완료 |
| `supabase/functions/payment-cancel` | 관리자 취소 · 전액 환불 (쿠폰 · 적립금 되돌림) |
| `supabase/functions/order-lookup` | 비회원 주문 조회 (주문번호 + 연락처) |
| `js/config.js` | 공개 키 3개 (Supabase URL · anon key · 토스 클라이언트 키) |
| `js/shop-api.js` | 사이트 ↔ 서버 연결 |
| `js/admin-shop.js` | 관리자: 배너 · 주문/배송 · 매출 |

금액 규칙: 할인가 합계 → 쿠폰(첫 구매 10%) → 적립금(10원 단위, 최소 결제 100원) → 결제.
적립: 결제 금액의 1% + 50만원 이상 5,000원, **배송 완료 때** 지급. 가입하면 쿠폰 1장 + 적립금 10,000원.

## 연결 순서

1. **Supabase 프로젝트 만들기** (대표님 계정, 리전 Seoul `ap-northeast-2`).
2. **DB 만들기**: `supabase/migrations/20261214000000_shop.sql` 적용.
3. **Auth 설정** (Authentication → URL Configuration)
   - Site URL: 사이트 주소 (예: `https://theshy3819.github.io/clement/`)
   - Redirect URLs: `<사이트>/login.html`, `<사이트>/login.html?reset=1`
   - 이메일 확인은 켜 둔다 (가짜 이메일 가입으로 적립금을 받아 가는 것을 막는다).
4. **서버 함수 배포**: `order-create`, `payment-confirm`, `payment-cancel`, `order-lookup` (`supabase/config.toml`대로 JWT 검사 끔 — 함수 안에서 회원 확인).
5. **서버 함수 비밀값** (Edge Functions → Secrets)
   - `TOSS_SECRET_KEY` = 토스 **시크릿 키** (`test_gsk_...` → 계약 후 `live_gsk_...`). 절대 `js/` 에 넣지 않는다.
   - `PRODUCTS_URL` = `<사이트>/js/products.js`
   - `ALLOWED_ORIGINS` = `https://theshy3819.github.io` (사이트 주소의 도메인. 여러 개면 쉼표)
   - `ALLOW_SAMPLES` = `true` (시험 중에만. 샘플 상품도 결제되게. 실제 판매 전 지운다)
6. **`js/config.js` 채우기**: Supabase URL, anon key, 토스 **클라이언트 키**(`test_gck_...`).
7. **관리자 지정**: 대표님이 사이트에서 회원가입 → SQL로 `update profiles set is_admin = true where id = (select id from auth.users where email = '대표님 이메일');`
8. **시험 결제**: 토스 테스트 키로 비회원 · 회원(쿠폰 + 적립금) 주문 → 관리자에서 송장 입력 → 배송 완료(적립 확인) → 취소 · 환불.

## 실제 판매 전에 (대표님)

- 사업자등록, 통신판매업 신고 → 사이트 아래 '사업자정보' 채우기 (`js/app.js` footer)
- 토스페이먼츠 가맹 계약 → 라이브 키로 교체 (`TOSS_SECRET_KEY`, `js/config.js`의 `tossClientKey`)
- 이용약관 · 개인정보처리방침 페이지 (회원가입 · 결제 동의 문구의 링크)
- **호스팅 옮기기**: GitHub Pages는 상업용 쇼핑몰을 허용하지 않는다. Cloudflare Pages / Netlify / Vercel 등으로 같은 파일을 그대로 올리면 된다 (빌드 없음). 옮기면 Auth Redirect URLs · `ALLOWED_ORIGINS` · `PRODUCTS_URL` 도 새 주소로.
- `ALLOW_SAMPLES` 지우기, 샘플 상품 숨기기/삭제

## 운영

- 주문이 들어오면 관리자 → **주문 · 배송** → '보낼 주문'. 택배 접수용 CSV를 받을 수 있다.
- 송장 입력하면 '배송중', 고객이 MY · 주문 조회에서 택배사 · 송장번호를 본다 (알림 문자는 없음).
- 배송 완료로 바꾸면 회원 적립금이 지급된다.
- 취소 · 환불은 전액만. 부분 환불 · 교환 · 반품은 토스페이먼츠 상점관리자에서 처리하고, 주문 상태는 관리자에서 취소로 바꾼다.
- 재고 수량은 관리하지 않는다. 다 팔리면 상품 화면에서 '품절'로 바꾼다.
