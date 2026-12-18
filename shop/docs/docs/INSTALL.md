# 설치·배포 안내 (개발자용)

쇼핑몰 하나를 상점 하나에 설치하는 사람을 위한 문서다. 설치 한 번 = 상점 하나 = DB 하나다.
여기 적은 명령·환경변수·주소는 모두 코드에서 확인한 것이다. 확인하지 못한 것은 맨 아래 [아직 확인되지 않은 것](#아직-확인되지-않은-것)에 따로 모았다.

명령은 모두 `web/` 폴더에서 실행한다.

## 1. 필요한 것

| 항목 | 내용 |
|---|---|
| Node.js | Next.js 16.5 가 20.9 이상을 요구한다. 다만 DB 스크립트(`db:migrate` 등)가 `--env-file-if-exists` 옵션을 쓰는데 이 옵션은 Node 22.9 부터 있다. 그래서 **22.9 이상**을 쓴다. `package.json` 에 `engines` 선언은 없다. |
| Postgres | 운영에는 Postgres 가 필요하다. 로컬 개발용 도커 이미지는 `postgres:17-alpine` 이다(`compose.yaml`). |
| 도커 | 로컬에서 Postgres 를 띄울 때만. 없으면 내장 DB 로 돌릴 수 있다(아래 주의 참고). |
| 이미지 저장소 | 서버 디스크가 유지되지 않는 호스팅(Vercel 등)에서는 Supabase Storage 공개 버킷이 필요하다. |
| 메일 | Resend 계정과 발송 도메인(운영에서 메일을 보내려면). |

## 2. 로컬에서 실행

```
cd web
npm install
npm run db:migrate
npm run db:seed:defaults
npm run dev
```

브라우저에서 `http://localhost:3000/admin/setup` 을 열어 대표 계정을 만든다.

### DB 고르기

`.env.example` 을 `.env.local` 로 복사해 쓴다. `.env.local` 은 커밋되지 않는다.

- **도커 Postgres (권장)**: `npm run db:up` 으로 띄우고, `.env.local` 에서 `DATABASE_URL` 줄의 주석을 푼다. 컨테이너는 이 PC(127.0.0.1:5435)에서만 접속되고 데이터는 도커 볼륨 `mallkit-pgdata` 에 남는다. 비밀번호는 개발용 고정값이므로 운영에 쓰면 안 된다.
- **내장 DB (PGlite)**: `DATABASE_URL` 을 비워 두면 `.data/pglite` 폴더의 내장 Postgres 를 쓴다(`PGLITE_DIR` 로 폴더 변경).
  - **개발 서버를 강제로 끄면 DB 파일이 깨져 다시 열리지 않는다.** 개발 중 세 번 재발했다. Ctrl+C 처럼 신호가 오는 종료에서는 닫고 나가지만, 작업 관리자 등으로 죽이면 막지 못한다.
  - 깨지면 `.data/<폴더>` 를 지우고 `db:migrate → db:seed:defaults → admin:create` 부터 다시 한다.
  - 한 번에 한 프로세스만 폴더를 열 수 있다. `db:*` 스크립트는 개발 서버를 끄고 실행한다.
  - 운영에는 쓰지 않는다. `NODE_ENV=production` 인데 `DATABASE_URL` 이 없으면 오픈 전 점검에 오류로 뜬다.

### 데모 데이터 (개발용)

```
npm run db:seed -- --yes-demo
```

기존 상품·분류·장바구니·주문을 비우고 데모 상품을 넣는다. `DATABASE_URL` 이 없거나 호스트가 내 PC 일 때만, 그리고 `--yes-demo` 를 붙였을 때만 실행된다(`scripts/lib/demo-guard.ts`). 운영 DB 주소가 `.env.local` 에 있어도 막힌다.
데모 상품 구성은 지금 다른 작업에서 바꾸는 중이라, 들어가는 상품 내용은 `scripts/seed.ts` 를 확인한다.

### 화면만 보기

`COMMERCE_PROVIDER=mock` 이면 상품 조회를 DB 대신 더미 데이터로 한다. 주문·관리자 기능은 DB 가 있어야 한다.

## 3. 환경변수

코드(`web/src`, `web/scripts`, `next.config.ts`)가 실제로 읽는 변수 전부다. 형식 검사는 `src/lib/env.ts` 에 있고, 틀린 값은 관리자 홈의 오픈 전 점검과 `npm run db:check` 에 나온다.
예시 값은 모두 자리표시자다.

### 핵심

| 이름 | 필수 | 하는 일 | 예시 |
|---|---|---|---|
| `DATABASE_URL` | 운영 필수 | Postgres 주소. 비우면 내장 DB. 연결 풀러를 쓰면 앱은 transaction 모드 주소, 마이그레이션은 session 모드 주소로 | `postgres://USER:PASSWORD@HOST:5432/DBNAME` |
| `DATABASE_SSL_CA` | 선택(운영 권장) | DB 서버 CA 인증서(PEM). 넣으면 서버 인증서를 검증한다. 이때 `DATABASE_URL` 에 `sslmode` 를 붙이지 않는다. 줄바꿈을 `\n` 글자로 넣어도 된다 | `-----BEGIN CERTIFICATE-----\n...` |
| `DB_POOL_MAX` | 선택 | 인스턴스당 DB 연결 수. 기본은 Vercel 3, 그 밖 10 | `10` |
| `PGLITE_DIR` | 선택 | 내장 DB 폴더. 기본 `.data/pglite` | `.data/pglite` |
| `SITE_URL` | 운영 필수에 가깝다 | 메일 속 링크, 카카오 로그인 콜백, 검색 노출 주소의 기준. 없으면 Vercel 이 넣어 주는 운영 도메인을 쓰고, 그것도 없으면 운영에서 메일 링크를 만들 때 오류가 난다 | `https://shop.example.com` |
| `CRON_SECRET` | 운영 필수 | 자동 처리 주소(`/api/cron/orders`) 인증 값. 16자 이상. 없으면 그 주소가 503 을 답하고 자동 취소·자동 배송완료가 돌지 않는다 | 임의 문자열 32자 |
| `APP_SECRET` | 결제 키를 관리자 화면에 저장하려면 필수 | 관리자 화면에서 넣는 결제 비밀 키를 암호화하는 키. 32자 이상. **바꾸면 저장해 둔 키가 풀리지 않아 다시 넣어야 한다** | 임의 문자열 48자 |
| `SETUP_TOKEN` | 운영 첫 설치 때 필수 | 관리자 계정이 하나도 없을 때 여는 설치 화면(`/admin/setup`) 보호 값. 16자 이상. 개발 환경에서는 없어도 진행된다 | 임의 문자열 24자 |
| `COOKIE_PREFIX` | 선택 | 서버 쿠키 이름 앞에 붙는 글자. 같은 도메인에 쇼핑몰을 여러 개 올릴 때만. 바꾸면 기존 로그인이 모두 풀린다 | `shopa` |
| `NEXT_PUBLIC_STORAGE_PREFIX` | 선택 | 브라우저 저장소·브라우저가 읽는 쿠키 이름의 앞 글자. 기본 `shop`. **빌드할 때 들어간다** | `shopa` |
| `COMMERCE_PROVIDER` | 선택 | `mock` 이면 상품 조회를 더미 데이터로. 기본은 자체 DB | `mock` |

### 결제

키는 관리자 화면에 넣는 것이 먼저다. 아래 값은 그 칸이 비었을 때만 쓰인다(5장 참고).

| 이름 | 필수 | 하는 일 | 예시 |
|---|---|---|---|
| `TOSS_CLIENT_KEY` | 선택 | 토스페이먼츠 클라이언트 키(브라우저에 공개되는 키) | `test_ck_XXXXXXXX` |
| `TOSS_SECRET_KEY` | 선택 | 토스페이먼츠 시크릿 키. 승인·조회·취소에 쓴다 | `test_sk_XXXXXXXX` |
| `TOSS_WEBHOOK_SECRET` | 선택 | 웹훅 서명을 확인하는 보안 키 | 발급받은 값 |
| `PAYGATE_ENABLED` | 선택 | `1` 이면 선택 결제 어댑터를 켠다. 기본 꺼짐. **실행해 본 적 없는 코드다** | `1` |
| `CARD_GATE_BASE` | 선택 | 선택 결제 어댑터의 서버 주소 | `https://pay-gate.example` |
| `CARD_KSNET_USER_ID` | 선택 | 선택 결제 어댑터의 가맹점 아이디(간편 카드결제) | 발급받은 값 |
| `CARD_MANUAL_USER_ID` | 선택 | 선택 결제 어댑터의 가맹점 아이디(일반 카드결제) | 발급받은 값 |
| `CARD_MANUAL_PREFIX` | 선택 | 선택 결제 어댑터의 주문번호 앞 글자 | `shop` |

### 이미지 저장소

| 이름 | 필수 | 하는 일 | 예시 |
|---|---|---|---|
| `SUPABASE_URL` | Vercel 에서는 필수 | Supabase 프로젝트 주소. `SUPABASE_SERVICE_ROLE_KEY` 와 둘 다 있어야 저장소를 쓴다. `next.config.ts` 도 읽으므로 **빌드 때도 있어야 한다** | `https://PROJECT.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | 위와 같이 | 서버 전용 비밀 키. `NEXT_PUBLIC_` 을 붙이지 않는다 | 발급받은 값 |
| `STORAGE_BUCKET` | 선택 | 공개 버킷 이름. 기본 `products` | `products` |
| `UPLOAD_DIR` | 선택 | 저장소 설정이 없을 때 쓰는 로컬 폴더. 기본 `.data/uploads` | `/var/lib/mallkit/uploads` |

### 메일

| 이름 | 필수 | 하는 일 | 예시 |
|---|---|---|---|
| `RESEND_API_KEY` | 운영에서 메일을 보내려면 필수 | Resend API 키 | `re_XXXXXXXX` |
| `MAIL_FROM` | 위와 같이 | 보내는 주소. Resend 에서 인증한 도메인 | `내 쇼핑몰 <no-reply@example.com>` |
| `MAIL_DEV_DIR` | 선택 | 개발 환경에서 메일을 파일로 남기는 폴더. 기본 `.data/mails` | `.data/mails` |

### 로그인

| 이름 | 필수 | 하는 일 | 예시 |
|---|---|---|---|
| `KAKAO_REST_API_KEY` | 선택 | 카카오 로그인의 REST API 키. 비우면 카카오 로그인 버튼이 꺼진다 | 발급받은 값 |
| `KAKAO_CLIENT_SECRET` | 선택 | 카카오 로그인의 Client Secret | 발급받은 값 |

카카오 개발자 콘솔에 등록할 Redirect URI 는 `{SITE_URL}/api/auth/kakao/callback` 이다.

### 광고

| 이름 | 필수 | 하는 일 | 예시 |
|---|---|---|---|
| `NEXT_PUBLIC_META_PIXEL_ID` | 선택 | 메타 픽셀 ID. 관리자 > 설정 > 외부 서비스 연결의 값이 먼저다. **빌드할 때 들어간다** | `123456789012345` |
| `META_CAPI_TOKEN` | 선택 | 메타 전환 API 토큰. 비밀값이라 환경변수로만 넣는다. 픽셀 ID 도 있어야 한다 | 발급받은 값 |
| `META_CAPI_TEST_EVENT_CODE` | 선택 | 전환 API 테스트 이벤트 코드. 확인 뒤 지운다 | `TEST12345` |

### 스크립트 전용

| 이름 | 필수 | 하는 일 | 예시 |
|---|---|---|---|
| `ADMIN_EMAIL` | `admin:create` 필수 | 만들 관리자 이메일 | `owner@example.com` |
| `ADMIN_PASSWORD` | `admin:create` 필수 | 비밀번호. 10자 이상 | 직접 정한 값 |
| `ADMIN_NAME` | 선택 | 이름. 기본 `관리자` | `홍길동` |
| `ADMIN_ROLE` | 선택 | `owner`(기본) 또는 `staff` | `owner` |
| `MOCK_IMAGE_DIR` | 선택 | 목업 사진 원본 폴더(개발용 `mock:*`, `db:seed:mock`). 기본 `.data/mock-images` | `.data/mock-images` |
| `MOCK_IMAGE_CONCURRENCY` | 선택 | 목업 사진 생성 동시 실행 수(개발용) | `3` |
| `NEXT_DIST_DIR` | 선택 | 빌드 폴더. 기본 `.next`. 브라우저 테스트가 평소 빌드와 겹치지 않게 따로 지정할 때만 쓴다 | `.next-e2e` |

브라우저 테스트(`web/e2e`, `playwright.config.ts`)는 이 문서를 쓰는 동안 추가되는 중이었고 `E2E_DATABASE_URL`, `E2E_PORT`, `CI` 를 읽는다. 뜻과 기본값은 그 파일에서 확인한다.

### 호스팅이 넣어 주는 값 (직접 넣지 않는다)

| 이름 | 쓰임 |
|---|---|
| `NODE_ENV` | `production` 이면 쿠키에 secure, 설치 값 필수, 가입 이메일 도메인 DNS 확인, 메일 파일 저장 끔 |
| `VERCEL` | 있으면 DB 연결 수를 줄이고, 이미지 저장소 없이 올리는 것을 막는다 |
| `VERCEL_PROJECT_PRODUCTION_URL` | `SITE_URL` 이 없을 때 대신 쓰는 운영 도메인 |

이전 쇼핑몰에서 데이터를 옮겨 오는 도구(`web/scripts` 아래 별도 폴더)는 자기 전용 변수 5개를 따로 읽는다. 그 도구는 `package.json` 스크립트에 등록돼 있지 않고 이 문서에서 다루지 않는다.

## 4. DB 준비 (순서대로)

```
npm run db:migrate          # 표 만들기. 여러 번 실행해도 된다
npm run db:seed:defaults    # 기본값 넣기. 운영 DB 에 돌려도 되고 여러 번 실행해도 결과가 같다
npm run admin:create        # 대표 계정 (ADMIN_EMAIL, ADMIN_PASSWORD 필요). 설치 화면으로 만들 거면 건너뛴다
npm run db:check            # 읽기 전용 정합성 점검. 오류가 있으면 종료 코드 1
```

`npm run db:setup` 은 앞의 세 개를 차례로 실행한다.

- `db:migrate` 는 마이그레이션을 올린 뒤 public 스키마의 모든 표에 RLS 를 켜고, `anon`·`authenticated` 역할이 있으면(Supabase) 그 역할의 권한을 걷는다. 이 앱은 서버에서 DB 주소로만 접속한다.
- `db:seed:defaults` 가 넣는 내용은 `src/lib/server/default-data.ts` 에 있다. 스크립트 주석에 따르면 설치 화면도 같은 함수를 부른다.
- 스크립트는 `.env.local` 이 있으면 읽는다. 운영 DB 에 돌릴 때는 `DATABASE_URL` 이 어디를 가리키는지 먼저 확인한다.

### 첫 관리자 만들기

둘 중 하나.

1. **설치 화면**: 관리자 계정이 하나도 없을 때 `/admin/setup` 이 열린다. 운영에서는 화면에 `SETUP_TOKEN` 값을 넣어야 계정이 만들어진다. 값이 서버에 없으면 설치를 시작할 수 없다는 안내가 나온다. 계정이 만들어진 뒤에는 대표로 로그인한 사람만 나머지 단계를 이어 간다. 단계는 대표 계정 → 쇼핑몰 → 사업자 정보 → 배송 → 결제 → 첫 상품, 여섯 개다.
2. **명령**: `ADMIN_EMAIL=... ADMIN_PASSWORD=... npm run admin:create`. 같은 이메일이 있으면 비밀번호·이름·역할을 덮어쓰고 잠금을 푼다. 비밀번호를 잃었을 때 복구용으로도 쓸 수 있다. `ADMIN_ROLE=staff` 로 만든 직원은 메뉴 권한 없이 만들어지므로 대표가 직원·권한 화면에서 권한을 준다.

## 5. 운영 배포

저장소에 있는 배포 관련 파일은 `vercel.json` 하나다. Dockerfile 이나 프로세스 관리 설정은 없다.

### 공통 순서

1. Postgres 를 준비하고 `DATABASE_URL` 로 `npm run db:migrate`, `npm run db:seed:defaults` 를 실행한다. 배포 과정이 마이그레이션을 대신 돌려 주지 않는다(`build` 스크립트는 `next build` 뿐이다).
2. 환경변수를 넣는다. 최소: `DATABASE_URL`, `SITE_URL`, `CRON_SECRET`, `APP_SECRET`, `SETUP_TOKEN`. 메일과 이미지 저장소 값도 넣는다.
3. 빌드하고 띄운다. `DATABASE_URL` 은 빌드 때도 넣는다(`next.config.ts` 가 이 값이 없으면 내장 DB 로 빌드하는 것으로 보고 빌드 작업자를 하나로 줄인다). `NEXT_PUBLIC_*` 값과 `SUPABASE_URL`·`STORAGE_BUCKET` 도 빌드 때 읽는다.
4. `/admin/setup` 에서 대표 계정을 만들고 설치 단계를 마친다.
5. 자동 처리(크론)가 도는지 관리자 홈에서 확인한다.

### Vercel

- `vercel.json`: 리전 `icn1`, 크론 `/api/cron/orders` 를 10분마다(`*/10 * * * *`).
- `.env.example` 주석에 따르면 Vercel Cron 은 `CRON_SECRET` 환경변수 값을 `Authorization: Bearer <값>` 으로 보낸다. 그래서 `CRON_SECRET` 만 넣으면 된다.
- 이미지 저장소가 없으면 업로드가 503(`STORAGE_NOT_CONFIGURED`)으로 막힌다. `SUPABASE_URL` 과 `SUPABASE_SERVICE_ROLE_KEY` 를 넣는다.
- DB 연결 풀러를 쓴다면 앱은 transaction 모드 주소를 쓴다. 이 코드베이스는 이름 붙은 prepared statement 를 쓰지 않는다(`src/lib/db/index.ts` 주석).
- HSTS 는 호스팅이 붙인다고 보고 `next.config.ts` 에서는 붙이지 않는다.

### 직접 운영하는 Node 서버

```
npm ci
npm run build
npm run start
```

- `next start` 로 띄운 상태에서 HTTP 흐름을 확인한 기록이 있다(`docs/STATUS.md`).
- 크론은 직접 걸어야 한다. 10분마다 아래처럼 부른다.
  ```
  curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://shop.example.com/api/cron/orders
  ```
  실패한 작업이 있으면 500 을 답한다. 같은 작업이 겹쳐 돌지 않게 DB 잠금으로 막으므로 여러 번 불러도 된다. 한 번 실행에 최대 120초를 쓴다.
- 이미지 저장소 값이 없으면 `UPLOAD_DIR` 폴더에 저장하고 `/uploads/<파일명>` 으로 내려 준다. 서버를 새로 만들거나 여러 대로 늘리면 사진이 안 보이게 되므로, 그 폴더를 유지되는 디스크에 두고 백업한다. 이 상태는 오픈 전 점검에 '이미지 저장소 연결' 권고로 뜬다.
- TLS 종료, 프록시, HSTS 는 앞단에서 직접 한다. 앱은 `x-forwarded-host` 를 읽어 요청 출처를 확인하므로 프록시가 이 헤더를 올바르게 넘겨야 한다.

### 자동 처리가 하는 일

`/api/cron/orders` 한 주소가 아래 작업을 차례로 돌리고 결과를 `cron_runs` 표에 남긴다.

| 작업 이름 | 하는 일 |
|---|---|
| `orders.card` | 카드 결제 대기 주문의 결제 여부 확인. 기한이 지나면 취소하고 상품을 장바구니로 되돌림 |
| `orders.late-paid` | 취소된 주문에 뒤늦게 들어온 카드 결제 찾기(선택 결제 어댑터를 쓴 주문만 본다) |
| `orders.bank-expire` | 입금 기한이 지난 무통장 주문 자동 취소 |
| `orders.auto-complete` | 송장 입력 뒤 설정한 날수가 지난 주문을 배송완료로 |
| `coupons.issue` | 쿠폰 자동 발급 |
| `grades.recompute` | 회원 등급 다시 산정(하루 한 번) |
| `restock.notify` | 재입고 알림 메일, 오래된 비회원 신청 정리 |
| `points.expire` | 유효기간이 지난 적립금 소멸, 소멸 7일 전 안내 메일 |
| `housekeeping` | 30일 지난 실행 기록, 만료된 관리자 세션·재설정 토큰 삭제 |

## 6. 결제 연결 (상점마다)

결제 계약은 상점마다 다르므로 키는 상점별로 넣는다. 카드결제 공급자는 지금 토스페이먼츠 하나다.

| 값 | 넣는 곳 | 비고 |
|---|---|---|
| 클라이언트 키 | 관리자 > 설정 > 쇼핑몰 설정의 결제수단 | 설정(DB)에 저장. 비어 있으면 `TOSS_CLIENT_KEY` |
| 시크릿 키 | 관리자 > 설정 > 외부 서비스 연결의 결제 연동 키 | `APP_SECRET` 으로 암호화해 `shop_secrets` 표에 저장. 화면에는 끝 4글자만 보인다. 비어 있으면 `TOSS_SECRET_KEY` |
| 웹훅 보안 키(선택) | 같은 화면 | 넣으면 서명이 맞는 웹훅만 받는다. 비어 있으면 `TOSS_WEBHOOK_SECRET` |

- 서버에 `APP_SECRET` 이 없으면 관리자 화면에서 비밀 키를 저장할 수 없다(409). 그때는 환경변수로 넣는다.
- 키는 'API 개별 연동 키'(`test_ck_…`/`test_sk_…`, 운영은 `live_…`)를 쓴다. 클라이언트 키가 `test_` 로 시작하면 관리자 화면이 테스트 연결임을 알린다.
- **웹훅 주소**: 결제사 개발자센터의 웹훅에 `https://<도메인>/api/payments/toss/webhook` 을 등록하고 '결제 상태 변경(PAYMENT_STATUS_CHANGED)' 이벤트를 고른다. 외부 서비스 연결 화면에 복사 버튼이 있다. 웹훅 본문의 금액·상태는 쓰지 않고 결제사에 다시 조회한 값만 반영한다.
- 결제창에서 돌아오는 주소(`/api/payments/toss/success`, `/api/payments/toss/fail`)는 앱이 스스로 넘기므로 등록할 것이 없다.
- **무통장입금**: 쇼핑몰 설정에 입금 계좌를 넣고 켠다. 키가 필요 없다.
- **데모 결제**: 쇼핑몰 설정에서 켜면 카드결제를 실제 승인 없이 화면 안의 연습용 결제창으로 처리한다. 결제 화면과 관리자 주문 상세에 '데모 결제' 표시가 붙는다. 돈을 받지 않고 결제 완료가 되므로 오픈 전에 끈다. 켜져 있으면 오픈 전 점검의 필수 항목에 걸린다.
- 가상계좌, 정기결제(빌링), 에스크로는 없다.

## 7. 메일 연결

- 발송 서비스는 Resend 하나다. `RESEND_API_KEY` 와 `MAIL_FROM` 둘 다 있어야 보낸다. 관리자 화면에서는 넣을 수 없고 환경변수로만 정한다.
- 관리자 > 설정 > 메일 발송 설정에서 상태, 최근 발송 기록 30건, 테스트 메일 보내기(대표만)를 쓸 수 있다.
- 키가 없으면: 개발 환경은 `.data/mails/` 에 HTML 파일로 저장, 운영은 보내지 않고 '안 보냄'으로 기록만 남긴다.
- 메일이 없으면 주문 안내뿐 아니라 **비밀번호 찾기(고객·관리자 모두)** 도 동작하지 않는다.
- 운영 환경의 회원가입은 이메일 도메인을 DNS 로 확인한다. `.test` 같은 주소는 거절된다.

## 8. 백업과 되살리기

### 백업

```
npm run db:backup
```

`DATABASE_URL` 이 가리키는 상점의 DB 와 올린 이미지를 `backups/<날짜-시각>/` 폴더 하나에 담는다.

| 파일 | 내용 |
| --- | --- |
| `db.dump` | DB 전체(`public`·`drizzle` 스키마). 주문·회원·설정·암호화된 결제 키가 모두 들어 있다 |
| `uploads/` | 올린 이미지. 저장소 버킷을 쓰면 버킷에서 내려받고, 아니면 로컬 폴더(`UPLOAD_DIR`)를 복사한다 |
| `manifest.json` | 만든 시각, 표별 건수, 파일 지문. 되살릴 때 맞춰 본다 |

- `-- --out <폴더>`: 다른 위치에 만든다. `-- --keep 14`: 만든 뒤 오래된 백업을 14개만 남긴다. `-- --no-uploads`: DB 만.
- `pg_dump` 가 이 PC 에 없거나 서버보다 낮은 버전이면 Docker 의 `postgres` 이미지로 대신 돌린다. 둘 다 없으면 안내하고 멈춘다.
- **`APP_SECRET` 은 백업에 들어가지 않는다.** 이 값을 잃으면 DB 에 저장한 결제 비밀 키를 풀 수 없다. 백업과 다른 안전한 곳에 따로 둔다.
- 백업 폴더에는 고객 개인정보가 들어 있다. 저장소에 올리지 않고(`.gitignore` 에 있음), 서버 밖 다른 곳에도 한 벌 둔다.
- 날마다 돌리려면 서버의 예약 작업(cron, 작업 스케줄러)에 `npm run db:backup -- --keep 14` 를 건다. 앱 안의 자동 처리(`/api/cron`)는 백업을 하지 않는다.
- 업그레이드(9장) 전에는 반드시 한 번 돌린다.

### 되살리기

```
npm run db:restore -- backups/20261218-153000
```

- **빈 DB 에만** 넣는다. 표가 하나라도 있으면 멈춘다(운영 DB 를 실수로 덮어쓰지 않도록). 새 DB 를 만들고 `DATABASE_URL` 을 그 주소로 두고 실행한 뒤, 상점이 그 DB 를 보게 바꾼다.
- 넣기 전에 백업 파일의 지문을 확인하고, 넣은 뒤 표별 건수를 백업 기록과 맞춰 본다. 다르면 오류로 끝난다.
- 이미지는 `-- --uploads` 를 붙였을 때만 로컬 폴더로 되돌린다(이미 있는 파일은 건드리지 않음). 저장소 버킷을 쓰는 상점은 자동으로 올리지 않으니 `uploads/` 의 파일을 버킷에 같은 경로로 직접 올린다.
- 끝나면 `npm run db:migrate` 를 한 번 돌린다. 권한 설정을 다시 맞추고, 백업이 옛 버전이면 새 마이그레이션을 올린다.

로컬 Docker Postgres 에서 백업 → 빈 DB 에 되살리기 → 건수 일치 → `db:migrate` 까지 한 번 해 봤다. 호스팅 DB(Supabase 등)와 저장소 버킷 내려받기는 아직 실제로 해 보지 않았다.

## 9. 업그레이드

마이그레이션은 번호 순서대로 쌓이고(`drizzle/0000_init.sql`, `0001_…`), 한 번 나간 파일은 고치지 않는다. 그래서 운영 중인 상점은 **DB 백업 → `npm run db:migrate` → 새 코드 배포** 순서로 올린다.

### 상점을 새 버전으로 올릴 때

1. DB 를 백업한다(8장).
2. 새 코드를 받은 폴더에서, 그 상점의 `DATABASE_URL` 로 `npm run db:migrate` 를 돌린다. 올릴 마이그레이션 이름을 먼저 보여 주고, 아직 안 올라간 번호만 순서대로 적용한다. 이미 최신이면 아무것도 하지 않는다. 여러 번 돌려도 된다.
3. 새 코드를 배포한다.

- 마이그레이션 하나는 한 묶음(트랜잭션)으로 들어간다. 중간에 실패하면 그 번호는 들어가지 않은 상태로 남으니, 원인을 고친 뒤 다시 돌린다.
- DB 가 코드보다 새것이면(코드에 없는 마이그레이션 기록이 있으면) `db:migrate` 가 멈춘다. 옛 코드를 새 DB 에 올리는 실수를 막기 위해서다. 되돌려야 하면 코드가 아니라 백업으로 DB 를 되돌린다(내려가는 마이그레이션은 없다).
- 칼럼을 없애거나 이름을 바꾸는 변경은 옛 코드가 도는 동안 오류가 날 수 있다. 그런 버전은 잠깐 점검 시간을 두고 올린다.
- 설정(JSON 한 줄)은 구역별로 읽으므로, 새 버전에서 항목이 늘어도 기본값으로 채워진다. 스키마에 안 맞게 된 구역은 그 구역만 기본값으로 돌아가고 오픈 전 점검에 '읽을 수 없는 설정'으로 뜬다.

### 스키마를 바꿀 때 (개발)

1. `src/lib/db/schema.ts` 를 고친다.
2. `npm run db:generate -- --name <짧은_이름>` 으로 다음 번호의 마이그레이션을 만든다. 만든 파일의 지문이 `drizzle/lock.json` 에 자동으로 적힌다.
3. 만들어진 SQL 을 읽는다. 기존 행을 채워야 하면(새 NOT NULL 칼럼, 값 옮기기) 같은 파일에 `UPDATE` 를 손으로 넣고, `drizzle/lock.json` 에서 그 번호 줄을 지운 뒤 `npm run db:lock` 으로 다시 잠근다. 아직 어느 상점에도 나가지 않은 번호만 이렇게 고친다.
4. `npm run db:migrate` 로 개발 DB 에 올리고 테스트한다.

지키는 장치:

- `npm run db:lock -- --check`: 이미 잠근 마이그레이션이 바뀌었는지, 잠그지 않은 번호가 있는지 본다. 테스트(`migration-lock.test.ts`)와 CI, 그리고 `db:migrate` 자신도 같은 검사를 한다.
- `npm run db:drift`: 스키마만 고치고 마이그레이션을 안 만든 경우를 잡는다(CI).
- `0000_init.sql` 은 2026-12-18 에 고정했다. 그 전에 만든 개발 DB 는 기록이 맞지 않아 `db:migrate` 가 멈추므로 새로 만든다.

데이터가 들어 있는 DB 에 새 번호를 올리는 과정은 임시 DB 로 한 번 예행연습했다(상품 24개 유지, 새 칼럼·표 추가, 두 번 돌려도 한 번만 적용). 실제 운영 DB(Supabase 등)에서 해 본 적은 아직 없다.

## 10. 오픈 전 보안 점검

관리자 홈(쇼핑몰 현황)에 대표에게만 보이는 **오픈 전 점검** 목록이 있다(`src/lib/server/admin/launch-check.ts`). 필수 항목: 쇼핑몰 이름, 사업자 정보, 결제수단, 데모 결제 끄기, 배송비 확인, 약관·개인정보처리방침, 분류, 첫 상품, 자동 처리, 환경변수 오류. 권고 항목: 이미지 저장소, 메일, 사이트 주소, 테스트 주문, 로고, 검색 노출.

그 목록에 더해 직접 확인할 것:

- [ ] `APP_SECRET`, `CRON_SECRET`, `SETUP_TOKEN` 은 상점마다 새로 만든 임의 값이다. 다른 상점과 같은 값을 쓰지 않는다.
- [ ] 대표 계정을 만든 뒤 `SETUP_TOKEN` 을 지운다. 관리자가 있으면 설치 화면에서 계정을 더 만들 수 없지만 값은 남겨 둘 이유가 없다.
- [ ] 개발용 DB 비밀번호(`compose.yaml` 의 고정값)를 운영에 쓰지 않았다.
- [ ] `SUPABASE_SERVICE_ROLE_KEY`, `META_CAPI_TOKEN`, 결제 시크릿 키에 `NEXT_PUBLIC_` 을 붙이지 않았다.
- [ ] 결제 키가 `live_` 키다. 데모 결제가 꺼져 있다.
- [ ] 웹훅 주소를 등록했다.
- [ ] 관리자 계정: 대표 비밀번호가 설치 때 쓴 임시 값이 아니다. 테스트로 만든 직원 계정을 지우거나 사용 중지했다. 직원 권한은 필요한 메뉴만 준다.
- [ ] 관리자 > 설정 > 검색 노출의 '검색엔진에 노출하지 않기'가 꺼져 있다(켜져 있으면 sitemap 이 비고 robots 가 전체 차단이다).
- [ ] `DATABASE_SSL_CA` 를 넣었거나, 넣지 않은 이유를 안다(없으면 암호화는 하지만 서버 인증서는 검증하지 않는다).
- [ ] 크론이 10분마다 돌고 관리자 홈의 '자동 처리'가 '정상'이다.
- [ ] 테스트 메일이 실제로 도착한다.
- [ ] 데모 상품·테스트 주문·테스트 회원이 운영 DB 에 없다(데모 시드는 내 PC 의 DB 에서만 실행되지만, 손으로 넣은 것은 직접 지워야 한다).
- [ ] `npm run db:check` 오류 0.
- [ ] DB 백업이 걸려 있다.

## 점검 명령

```
npm run typecheck
npm run lint
npm test
npm run db:check
npm run test:e2e
```

`test:e2e`(브라우저 자동 테스트)는 이 문서를 쓰는 동안 추가되는 중이었다. `web/package.json` 에 스크립트가 있는지 먼저 확인한다.

## 아직 확인되지 않은 것

- **토스페이먼츠 실제 호출**: 실제 키(테스트 키 포함)로 한 번도 호출하지 않았다. 테스트는 가짜 공급자와 데모 결제로만 돌렸다. `src/lib/server/payments/` 에 `[미확인]` 주석이 6곳 있다.
  - 웹훅 보안 키의 형식(문자열 그대로인지 hex 인지. 둘 다 받게 해 둠)과, 일반 결제 상점에 보안 키가 발급되는지
  - 오류 응답 본문의 모양, 없는 주문 조회의 오류 코드
  - `PAYMENT_STATUS_CHANGED` 에 고유 번호가 없어 본문 해시를 중복 방지 키로 쓰는 것이 맞는지
  - 결제창 실패 코드 목록
  - 부분 취소가 결제사에 실제로 반영되는지, 같은 멱등 키 재전송
  - 결제창 SDK 를 불러 승인까지 가는 전 구간
- **실제 메일 발송**: Resend 키로 보내 본 적이 없다. 개발 환경의 파일 저장으로만 내용을 확인했다.
- **선택 결제 어댑터**(`PAYGATE_ENABLED`): 타입 검사만 통과했고 실행해 보지 않았다.
- **Node 버전**: 이 PC 에서는 Node 26 으로만 돌렸다. 22.9 가 하한이라는 것은 스크립트 옵션에서 따진 것이고 22 에서 직접 돌려 보지는 않았다.
- **Vercel 배포**: `vercel.json` 과 코드 주석은 그 구성을 전제로 하지만, 이 저장소 상태로 실제 배포해 크론·저장소·연결 풀러가 도는 것을 확인한 기록은 없다.
- **운영 Postgres 로 빌드**: 빌드가 DB 를 읽는다는 것은 `next.config.ts` 주석에서 따진 것이다. 운영 DB 를 붙인 빌드를 따로 확인한 기록은 없다.
- **카카오 로그인**: 실제 키로 확인한 기록이 없다.
- **백업·복구, 업그레이드**: 절차를 실행해 본 적이 없다. 업그레이드 경로는 아직 없다(9장).
- **아이콘·공유 이미지의 한글**: 한글 이름을 그릴 때 외부에서 글꼴을 받는다. 서버에서 바깥 접속이 막혀 있으면 글자가 깨질 수 있다.
- **상품정보제공고시 틀 7종**: 항목을 법적으로 검증하지 않았다.
