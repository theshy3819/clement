# 구조 안내

mallkit(작업 이름)은 상점 하나에 한 번씩 설치하는 범용 쇼핑몰이다. 설치 하나에 상점 하나, DB 하나다(멀티테넌트가 아니다). 상점 이름·색·문구·결제 키는 코드가 아니라 설정에 둔다.

이 문서는 코드에서 확인한 내용만 적었다. 진행 상황과 알려진 결함은 [docs/STATUS.md](docs/STATUS.md), 설치는 [docs/INSTALL.md](docs/INSTALL.md).

## 스택

| 영역 | 쓰는 것 |
|---|---|
| 프레임워크 | Next.js 16.5 (App Router, `cacheComponents: true`), React 19 |
| 언어 | TypeScript |
| DB | Postgres. ORM 은 Drizzle. `DATABASE_URL` 이 있으면 `pg` 풀, 없으면 내장 PGlite(개발·테스트용) |
| 검증 | zod (요청 본문, 설정, 환경변수) |
| 스타일 | Tailwind CSS 4 |
| 이미지 | sharp 로 WebP 여러 크기 변환. 저장은 Supabase Storage 또는 로컬 폴더 |
| 메일 | Resend HTTP API |
| 결제 | 공급자 어댑터 구조. 토스페이먼츠, 데모 결제, 무통장, 선택 어댑터 |
| 테스트 | vitest (메모리 PGlite) |

Next.js 16 은 이전 버전과 규칙이 다르다. 코드를 고치기 전에 `web/AGENTS.md` 와 `web/node_modules/next/dist/docs/` 를 본다. 예를 들어 미들웨어 자리의 파일은 `src/proxy.ts` 다.

## 폴더

```
docs/                    문서. STATUS.md(진행 상황), analysis/(포팅 분석·계획)
web/
  drizzle/               번호 순 마이그레이션(0000_init.sql 부터)과 잠금(lock.json)
  scripts/               DB·이미지 스크립트 (migrate, seed-defaults, create-admin, check-integrity, 데모·목업)
  public/                정적 파일, 데모 상품 사진
  src/
    proxy.ts             렌더링 전에 응답 코드를 정해야 하는 것만: 관리자 로그인 쿠키 확인, 없는 상품·분류에 404
    app/
      (shop)/            고객 화면 (메인, 분류, 상품, 장바구니, 주문서, 결제, 마이페이지, 주문조회 …)
      admin/             관리자 화면. (panel)/ 아래가 로그인 뒤 화면, login/ setup/ exchange/ 는 따로
      api/               Route Handler. admin/ auth/ cart/ orders/ payments/ cron/ me/ …
      uploads/[name]/    로컬 폴더에 저장한 이미지 내려 주기
      sitemap.ts robots.ts sitemaps/ feed/ legacy/ icon.tsx opengraph-image.tsx
    components/          화면 조각. admin/ shop/ product/ home/ layout/ account/ review/ content/
    lib/
      db/                schema.ts(표 전부), index.ts(연결·트랜잭션 추적), ssl.ts
      server/            서버 전용 규칙. 주문·결제·적립금·쿠폰·설정·메일·크론
        admin/           관리자 전용 (인증, 주문 목록, 교환, 상품, 통계, 오픈 전 점검, 설치)
        customer/        고객 전용 (인증, 주소록, 카카오 로그인, 내 주문)
        payments/        결제 공급자 어댑터와 결제 규칙
        mail/            메일 발송·틀
      commerce/          상품 조회 인터페이스. db(기본) 또는 mock
      client/            브라우저 전용 도우미
      *.ts               서버·브라우저가 같이 쓰는 순수 계산 (금액, 배송비, 등급가, 수량 규칙, 권한, 테마 …)
    test/                테스트 공통 설정
```

## 요청이 처리되는 길

**화면** — 서버 컴포넌트가 `lib/server` 나 `lib/commerce` 를 직접 불러 데이터를 읽는다. 상품·설정처럼 자주 읽는 것은 `"use cache"` 로 캐시하고 태그로 무효화한다(`cacheTag`, `revalidateTag`). 로그인 상태처럼 요청마다 달라지는 부분은 `Suspense` 안에서 읽는다.

**변경** — 브라우저가 `app/api/**/route.ts` 를 부른다. Route Handler 의 모양은 같다.

1. `handle(async () => …)` 로 감싼다. `AppError(status, code, 한국어 문구)` 와 zod 오류를 `{ error: { code, message, details } }` 로 바꿔 준다(`lib/server/errors.ts`).
2. 인증: 관리자는 `requireAdminApi(req, 메뉴, 단계)`, 고객은 `requireCustomerApi()`.
3. 본문을 zod 로 검사한다.
4. `lib/server` 의 함수를 부른다. 금액·재고·상태 규칙은 Route Handler 가 아니라 그 함수 안에 있다.

**출처 확인** — 쿠키로 로그인을 판단하는 변경 요청은 `Origin` 이 우리 사이트인지 확인한다(`assertSameOrigin`). 다른 출처면 403.

**트랜잭션** — `db.transaction` 안에서는 `currentTx()` 로 지금 트랜잭션을 찾아 같은 연결로 읽는다. 설정 읽기(`getSettings`)가 이 방식을 쓴다. 연결이 하나뿐인 PGlite 나 연결 수가 적은 서버리스에서 서로를 기다리며 멈추는 것을 막기 위해서다. `.prepare()` 는 쓰지 않는다(연결 풀러의 transaction 모드와 맞지 않는다).

**시도 횟수 제한** — 메모리가 아니라 DB 표(`rate_limits`)로 센다. 인스턴스가 여러 개여도 같은 숫자를 본다.

## 데이터 모델

표는 모두 `web/src/lib/db/schema.ts` 에 있다. 금액은 전부 원 단위 정수다.

### 상품

`categories`(2단계까지, 자동 규칙 `auto_rule`) · `products` · `product_categories` · `product_variants`(선택옵션 `option` 과 추가옵션 `supply`) · `product_relations` · `category_pins` · `home_sections` · `benefits`(상품 할인).

DB 제약: 할인가는 정가보다 작아야 한다 · 최소 수량 ≥ 1, 최대 수량은 0(제한 없음)이거나 최소 이상 · 배송 유형은 `default`/`free`/`extra` · 관련상품은 자기 자신을 가리킬 수 없다 · 옵션명은 6단계까지.

상품 종류와 배지는 DB enum 이 아니라 설정의 목록이다. `npm run db:check` 가 목록에 없는 값을 찾는다.

### 장바구니·주문

`carts` · `cart_items` · `orders` · `order_items` · `order_status_history` · `order_exchanges` · `order_exchange_items`.

- 주문 상태: `pending_payment` → `paid` → `preparing` → `shipped` → `delivered`, 그리고 `cancelled`.
- 주문상품 상태: 위 여섯 가지에 `returned`(반품) · `soldout`(품절) · `exchanged`(교환).
- 주문상품은 주문 당시의 이름·단가·배송 유형·등급 할인을 그대로 들고 있다(스냅샷). 운송장도 상품마다 남는다(부분 출고).

DB 제약:

- `orders.total = subtotal + shipping_fee − discount`, `total ≥ 0`
- `orders.discount = coupon_discount + points_used`
- 받은 금액·취소 금액·환불 금액·추가 배송비는 음수가 될 수 없다
- 교환 전 줄(`exchange_role = 'old'`)은 상태가 `exchanged` 여야 한다

`total` 은 주문 당시 결제할 금액이고 바뀌지 않는다. 그 뒤의 변화는 아래 금액 칸이 담는다.

### 결제

`payment_attempts`(결제창을 열 때마다 한 줄, 얼마로 열었는지) · `payments`(승인된 결제) · `payment_cancels`(환불 한 건에 한 줄) · `payment_events`(받은 웹훅, 중복 방지) · `payment_requests`(추가 결제 요청) · `shop_secrets`(암호화한 결제 비밀 키).

DB 제약: `(provider, payment_key)` 는 겹치지 않는다 · 결제 시도 하나에 결제 하나 · `0 ≤ cancelled_amount ≤ amount` · 환불 금액 > 0 · 상태 값 목록 고정.

### 취소·반품·교환 신청

`claims`(종류 `cancel`/`return`/`exchange`, 상태 `requested`/`approved`/`rejected`/`completed`/`withdrawn`) · `claim_items`.

신청은 요청을 기록할 뿐이다. 승인·완료는 관리자 주문 상세와 같은 `changeItemStatus` 를 부르고, 금액 로직을 따로 갖지 않는다. 환불도 따로 실행한다.

### 회원·적립금·쿠폰·등급

`customers` · `customer_sessions` · `social_signups` · `customer_addresses` · `customer_grades` · `point_ledger` · `coupons` · `coupon_products` · `customer_coupons` · `wishlists` · `restock_alerts`.

- **적립금은 원장이다.** 잔액은 칼럼이 아니라 `available_at` 이 지난 행의 `delta` 합계다. `delta` 는 0 이 될 수 없다. 같은 일로 두 번 주지 않게 `ref` 키를 쓴다(후기 `rv:{상품}`, 구매 `buy:{주문}`, 소멸 `exp:{적립 행}`). 회수는 같은 키의 음수 행이다.
- **쿠폰** 종류는 `amount`/`percent`/`shipping`. 비율 쿠폰은 99 이하, 발급 방식·조건·기간 값이 CHECK 로 묶여 있다.
- **등급**은 누적 구매액과 배송완료 횟수로 자동 산정한다. 관리자가 직접 지정한 회원(`grade_locked`)은 자동으로 바뀌지 않는다.

### 운영

`admin_users`(역할 `owner`/`staff`, 메뉴별 권한 jsonb) · `admin_sessions` · `admin_logs`(작업 기록) · `admin_password_reset_tokens` · `shop_settings`(한 줄만: `id = 1` CHECK) · `cron_runs` · `job_locks` · `mail_logs` · `rate_limits`.

### 콘텐츠

`banners` · `popups` · `faqs` · `notices` · `content_pages`(약관 등) · `detail_blocks` · `detail_templates` · `detail_stickers` · `reviews`(출처 `purchase`/`imported`, 별점 1~5) · `product_questions` · `inquiries` · `search_keywords` · `search_logs` · `shipping_zones`.

DB 제약으로 못 막는, 여러 표에 걸친 규칙은 `scripts/check-integrity.ts`(`npm run db:check`)가 읽기 전용으로 확인한다.

## 돈의 흐름

### 주문할 때

`createOrder`(`lib/server/orders.ts`)가 서버에서 다시 계산한다. 브라우저가 보낸 금액은 쓰지 않는다.

1. 판매가에 상품 할인(고객 혜택)을 적용한다.
2. 회원 등급 할인을 주문상품 단가에 넣는다. 그래서 `subtotal` 은 등급 할인 뒤 금액이다. 고객 혜택으로 이미 할인된 상품은 제외한다.
3. 배송비: `lib/shipping-calc.ts` 한 곳에서 계산한다. 기본 배송비 + 상품별 개별 배송비 + 도서산간 추가. 무료배송 기준은 등급 할인 전 금액으로 따진다.
4. 쿠폰, 그다음 적립금.

주문 당시의 배송비 정책은 주문에 남긴다(`shipping_policy`). 나중에 정책이 바뀌어도 그 주문의 재계산은 당시 기준이다.

### 주문이 바뀔 때 (재계산)

주문의 금액 칸은 다섯 개다.

| 칸 | 뜻 |
|---|---|
| `receipt_price` | 받은 금액 |
| `cancel_price` | 취소·반품·품절 상품 금액 |
| `refund_price` | 환불한 금액 |
| `extra_fee` | 추가 배송비(교환 배송비 등, 고객 부담) |
| `misu` | 미수금. 양수면 더 받을 돈, 음수면 돌려줄 돈 |

상품 상태·수량·교환·입금·환불 가운데 무엇이 바뀌든 `recalcOrder`(`lib/server/order-flow.ts`)가 금액을 다시 계산해 저장한다. 계산식은 `lib/exchange-calc.ts` 의 `orderAmounts` 하나이고, 교환 처리 창도 같은 함수를 쓴다.

```
미수금 = (정상 상품 금액 + 지금 배송비 + 추가 배송비) − 지금 쿠폰 할인
        − (받은 금액 + 쓴 적립금 − 돌려준 적립금 − 환불액)
```

- 정상 상품 금액은 상태가 정상인 주문상품만 더한다. 교환 전 줄은 빼고 교환 상품 줄을 더한다.
- 부분 취소로 상품 금액이 줄면 배송비와 쿠폰 몫도 다시 따진다. 배송비 무료 쿠폰 몫은 지금 기본 배송비까지만 인정해 결제 금액이 음수가 되지 않게 한다.
- 회원 주문이면 재계산 끝에 구매 적립과 회원 등급도 맞춘다(`syncOrderBenefits`).

주문을 바꾸는 함수는 먼저 주문 행을 잠근다(`lockOrder`, `withOrder`). 잠금 순서는 주문 → 결제다.

### 결제

규칙은 전부 `lib/server/payments/service.ts` 에 있다. 공급자 어댑터는 바깥과 주고받는 일만 한다.

| 단계 | 함수 | 지키는 것 |
|---|---|---|
| 결제창 열기 | `startPayment` | `payment_attempts` 에 금액을 남긴다 |
| 승인 | `confirmPayment` | 요청 금액 = 결제창 금액 = 지금 받을 금액일 때만 승인을 요청한다. 승인 결과의 금액·주문번호가 다시 맞을 때만 입금 처리한다 |
| 뒤늦은 확인 | `reconcileOrder` | 승인 응답을 못 받은 결제를 공급자 조회로 마무리한다(결제 화면과 크론) |
| 환불 | `refundPayment` | `payment_cancels` 에 한 건씩. 진행 중 + 완료 합계가 결제 금액을 넘지 않는다. 멱등 키로 중복을 막는다 |
| 웹훅 | `handleWebhook` | `payment_events` 로 중복을 거른다. 본문은 믿지 않고 공급자에 다시 조회한다 |
| 추가 결제 | `startExtraPayment` | 결제창 금액 = min(요청 금액, 지금 미수금). 승인되면 결제가 한 줄 더 생긴다 |

승인은 됐는데 주문에 반영할 수 없으면(그 사이 품절·취소·금액 변경) 바로 전액 취소한다. 그 취소도 실패하면 주문에 `refund_needed` 또는 `pay_issue` 를 남겨 사람이 보게 한다.

공급자 호출의 실패는 두 가지로 가른다. `definite: true` 는 분명한 거절(돈이 움직이지 않음), `false` 는 결과를 모름(통신 오류·시간 초과). 모르는 채로 주문을 취소하지 않는다.

공급자(`ProviderId`): `bank`(무통장. 사람이 확인하고 기록만) · `mock`(데모 결제) · `toss` · `paygate`(선택 어댑터, 환경변수로만 켜짐). 카드 수단은 설정에 따라 `toss` 또는 `mock` 이 맡는다.

### 재고

`lib/server/stock.ts`. `product_variants.stock` 은 창고재고이고 주문상품이 '배송'으로 바뀔 때 줄어든다. 가용재고 = 창고재고 − 예약. 무통장 주문은 주문 즉시 예약하고, 결제 전 카드 주문은 예약하지 않는다(먼저 결제가 확인된 주문이 가져간다). 카드 승인 확인과 관리자 입금 처리는 잠금 아래에서 재고를 다시 따진다.

## 설정

`shop_settings` 표의 한 줄(jsonb)이다(`lib/server/settings.ts`).

- 최상위 키 하나가 한 **구역**이다(`pay`, `shipping`, `points`, `company`, `branding`, `theme`, `seo`, `integrations`, `checkout`, `claims` …). 구역마다 zod 스키마가 있다.
- **읽을 때** 구역별로 따로 검사한다. 한 구역이 스키마에 안 맞으면 그 구역만 기본값으로 돌아가고 나머지는 저장된 값을 쓴다. 깨진 구역은 오픈 전 점검에 뜬다.
- **저장할 때** 보낸 구역만 바꾼다. 구역마다 저장 시각을 두고, 화면이 읽은 뒤 다른 창이 같은 구역을 저장했으면 409(`SETTINGS_CONFLICT`)다.
- 평소에는 캐시한 값을 주고, 트랜잭션 안에서는 그 트랜잭션으로 바로 읽는다.
- 기본값(`DEFAULT_SETTINGS`)에는 상호·연락처·문구를 넣지 않는다. 상점이 직접 채운다.
- 비밀 값은 설정에 두지 않는다. `shop_secrets` 에 `APP_SECRET` 으로 암호화(AES-256-GCM)해 넣고, 화면에는 끝 4글자만 보여 준다. 관리자 화면 값이 먼저, 없으면 환경변수다.
- 환경변수는 `lib/env.ts` 가 형식을 검사한다.

## 로그인과 권한

**관리자** (`lib/server/admin/auth.ts`)

- 비밀번호는 scrypt 해시. 세션은 임의 토큰을 쿠키에 넣고 DB 에는 해시만 둔다. 12시간. 쿠키는 httpOnly, SameSite=Strict.
- 로그인 잠금은 계정이 있든 없든 같은 규칙으로 센다(잠금 응답으로 이메일이 맞는지 알 수 없게).
- 역할은 대표(`owner`)와 직원(`staff`). 직원은 메뉴마다 없음/보기/관리(`lib/admin-permissions.ts`). 메뉴 목록(`NAV_ITEMS`)과 권한 키가 화면·서버 공용이다.
- 환불 금액 확정, 적립금·쿠폰 지급, 설정 저장 같은 돈과 직결된 일은 권한과 상관없이 대표만 한다.
- 변경 작업은 `admin_logs` 에 남긴다(`audit`).
- `proxy.ts` 는 쿠키가 있는지만 보고, 진짜 검사는 각 화면의 `requireAdmin()` 과 API 의 `requireAdminApi()` 가 한다.
- 관리자가 하나도 없을 때만 `/admin/setup` 에서 첫 대표를 만든다. 운영에서는 `SETUP_TOKEN` 이 맞아야 한다.

**고객** (`lib/server/customer/auth.ts`)

- 이메일·비밀번호 또는 카카오 로그인. 세션 30일.
- 비회원 주문은 주문번호와 휴대폰 번호로 조회한다(`lib/server/order-access.ts`).

쿠키·브라우저 저장소 키 이름은 `lib/app-keys.ts` 한 곳에 있고 상점·제품 이름을 넣지 않는다.

## 백그라운드 작업

상주 작업자는 없다. 두 가지 방식만 쓴다.

1. **크론** — 스케줄러가 `GET /api/cron/orders` 를 10분마다 부른다(`Authorization: Bearer <CRON_SECRET>`). 작업마다 따로 돌려 하나가 실패해도 나머지는 끝까지 간다(`lib/server/cron.ts`). `job_locks` 로 겹침을 막고 `cron_runs` 에 결과를 남긴다. 여러 번 불러도 결과가 같게 만들었다. 작업: 카드 결제 확인, 뒤늦은 결제 찾기, 무통장 만료, 자동 배송완료, 쿠폰 자동 발급, 등급 산정, 재입고 알림, 적립금 소멸, 기록 정리.
2. **응답 뒤 실행** — 메일은 `after()` 로 응답을 보낸 뒤 보낸다(`queueMail`). 실패해도 주문·결제를 막지 않고 `mail_logs` 에 남긴다.

## 테스트

| 층 | 명령 | 내용 |
|---|---|---|
| 타입 | `npm run typecheck` | `tsc --noEmit` |
| 린트 | `npm run lint` | eslint |
| 단위·통합 | `npm test` | vitest. 테스트 파일마다 메모리 안의 PGlite 에 실제 마이그레이션을 올린다. 환경에 Postgres 주소가 있어도 쓰지 않는다. 결제는 공급자를 바꿔 끼워 돌린다 |
| 데이터 점검 | `npm run db:check` | DB 제약으로 못 막는 규칙을 SQL 로 확인. 읽기 전용이라 운영 DB 에 돌려도 된다 |
| 브라우저 | `npm run test:e2e` | 가입 → 주문 → 출고를 도는 자동 테스트. 이 문서를 쓰는 동안 추가되는 중이었다. `web/package.json` 을 확인한다 |

## 지키는 규칙

- **나간 마이그레이션은 고치지 않는다.** 스키마를 바꾸면 `npm run db:generate -- --name <이름>` 으로 다음 번호를 만든다. `0000_init.sql` 은 고정이고 `drizzle/lock.json` 의 지문으로 지킨다([INSTALL.md 9장](docs/INSTALL.md#9-업그레이드)).
- **금액은 원 단위 정수.** 소수를 쓰지 않는다. 비율은 1/100 % 정수(`point_rate_bp`)로 둔다.
- **금액 계산은 한 곳.** 주문 금액은 `orderAmounts`, 배송비는 `shipping-calc`, 등급가는 `grade-calc`. 화면과 서버가 같은 함수를 쓴다.
- **브라우저가 보낸 금액·상태를 믿지 않는다.** 서버에서 다시 계산한다. 웹훅 본문도 믿지 않는다.
- **시간대는 한국 시간.** 화면 표시와 날짜 경계는 Asia/Seoul 기준이다.
- **화면 문구는 한국어.** 오류는 `AppError` 에 고객이 읽을 문장을 넣는다. 조사는 `lib/josa.ts` 로 붙인다. 결제사가 준 문구나 주소에 실린 글을 화면에 그대로 옮기지 않고 정해진 코드로만 안내한다.
- **상점·브랜드 이름을 코드에 넣지 않는다.** 이름·색·문구·연락처는 설정, 쿠키·저장소 키는 중립 이름이다.
- **상점마다 다른 것은 설정으로.** 배지, 상품 종류, 문의 유형, 테마, 비회원 주문 방식 등.
- **줄바꿈은 LF** (`.gitattributes`).

## 일부러 넣지 않은 것

포팅 계획(`docs/analysis/00-port-plan.md` 6장)에서 넣지 않기로 한 것들이다.

| 넣지 않은 것 | 대신 |
|---|---|
| 관리자가 작성자명·작성일을 마음대로 정해 후기를 만드는 기능, 고객 별점 수정 | 없음. 이전 쇼핑몰 후기는 출처가 표시되는 가져오기로만 |
| 샘플 후기를 넣는 시드 | 없음 |
| 다른 서비스의 후기 위젯을 긁어 오는 스크립트 | 없음 |
| 인증창 + 수기결제 링크 방식 결제의 기본 탑재 | 꺼진 선택 어댑터로 격리. 기본은 정식 결제 공급자 |
| 입금 전 주문을 구매 전환으로 광고 도구에 전송 | 입금(결제 확정) 시점에만 |
| 결제 전 취소 주문을 고객 주문 내역에서 숨김 | 거래 기록은 감추지 않는다 |
| 푸터에서 사업자 정보를 빼는 것 | 필수 표시. 비어 있으면 관리자 화면에 경고 |
| 근거 없는 보장 문구 | 상점이 직접 입력하는 구매 안내 |
| 사진 없는 후기에 상품 사진을 대신 까는 것 | 사진 후기만 사진으로 |
| 실제 전화번호·도메인·가맹점 식별값을 기본값이나 문서에 두는 것 | 자리표시자 |
| 특정 상점의 카탈로그 데이터 | 업종 중립 데모 데이터(교체 작업 중) |
| PC 메신저 화면을 읽어 문의를 모으는 수집기 | 없음 |

아직 만들지 않은 것(제외가 아니라 미구현): 알림톡·문자, 네이버 로그인, 비과세 상품, 가상계좌·정기결제·에스크로, 주문의 동의 시각 기록.

## 아직 확인되지 않은 것

- 결제 공급자(토스페이먼츠)를 실제 키로 호출한 적이 없다. 어댑터에 `[미확인]` 주석이 6곳 있다(`payments/toss.ts` 5, `return-url.ts` 1).
- 선택 결제 어댑터(`payments/paygate.ts`)는 실행해 본 적이 없다.
- 실제 메일 서비스로 보낸 적이 없다.
- 운영 Postgres 와 서버리스 배포에서의 동작(연결 풀러, 크론, 저장소)을 이 저장소 상태로 확인한 기록이 없다.
- 가격 범위마다 캐시 키가 늘어나는 `"use cache"` 동작을 오래 띄워 두고 본 적이 없다.
