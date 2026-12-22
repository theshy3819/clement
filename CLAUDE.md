# CLEMENT 셀렉트샵

정적 쇼핑몰 사이트. 빌드 없음. `master`에 푸시하면 GitHub Pages(https://theshy3819.github.io/clement/)에 1~2분 뒤 반영된다.

- 페이지: 루트의 `*.html` / 화면 코드: `js/` (공통 셸 `app.js`) / 스타일: `css/style.css`
- 상품 데이터: `js/products.js` (`window.PRODUCTS` JSON 배열). `real: true`는 실제 상품, 나머지는 디자인 시안용 샘플
- 실제 상품 사진: `assets/products/<ID>/` / 샘플 사진: `assets/mock/`
- 로컬 미리보기: `.claude/launch.json`의 `kleman` (python http.server 5173)
- CSS·JS를 고치면 모든 HTML의 `?v=N`을 함께 올린다. 상품만 추가할 때는 올리지 않는다

## 작업 흐름 — 반드시 지킬 것

이 저장소는 여러 곳에서 고친다: 개발자 PC, 대표님 PC(clone), 관리자 페이지(브라우저에서 바로 커밋). 서로 덮어쓰지 않도록:

1. **작업 시작 전**: `git status`로 로컬 변경을 확인하고 `git pull --rebase origin master`. 커밋 안 한 변경이 있으면 무엇인지 먼저 알리고, 버리거나 덮어쓰지 않는다.
2. **푸시 전**: 다시 `git pull --rebase origin master` → `python tools/shop.py check` 통과 확인 → 푸시.
3. 충돌이 나면 멈추고 무엇이 겹쳤는지 설명한 뒤 어떻게 할지 묻는다. 특히 `js/products.js` 충돌은 관리자 페이지에서 저장한 내용을 지우지 않게 양쪽을 모두 살린다.
4. `--force` 푸시, `reset --hard`, 남의 커밋 되돌리기는 하지 않는다.
5. 커밋 메시지는 **한국어**로, 대표님이 읽고 무엇이 바뀌었는지 알 수 있게 쓴다 (예: `상품 상세 페이지 사진 확대 기능 추가`).
6. 푸시하고 나면 무엇이 바뀌었는지 한두 줄로 알려주고, 사이트 반영은 1~2분 뒤라고 안내한다.

## 상품 등록 — 반드시 지킬 것

상품 등록·수정·삭제는 `add-product` 스킬 절차와 `docs/product-rules.md`를 따른다. 요약:

- **자체 브랜드 상품만.** 다른 브랜드의 이름·모델명·로고, 복제품 표현(레플리카, 미러급, 정품급, 1:1, ○○ st 등)이 들어가면 등록하지 않는다. 사진에 다른 브랜드 로고·태그·더스트백이 보여도 등록하지 않는다. 이름을 바꿔 우회하지 않는다.
- **사실은 지어내지 않는다.** 소재·치수·구성·제조국·사이즈·가격은 대표님이 준 정보만. 모르면 묻는다. 리뷰 수·별점·랭킹을 만들어 넣지 않는다.
- 등록은 항상 `python tools/shop.py add`로 하고, 커밋 전에 `python tools/shop.py check`가 통과해야 한다.
- 사이트에 올리기(커밋·푸시) 전에 대표님께 등록 내용을 보여주고 확인을 받는다.
- `inbox/`(원본 사진)는 커밋하지 않는다.

## 관리자 페이지 (`admin.html`)

대표님이 브라우저에서 직접 상품을 등록·수정·숨김·삭제한다. 저장하면 GitHub 토큰으로 `master`에 바로 커밋된다 (`js/admin.js` 화면, `js/admin-core.js` 저장·데이터 형식 확인).

- 그래서 원격 `master`가 로컬보다 앞서 있을 수 있다. 아래 작업 흐름대로 항상 먼저 받는다.
- 데이터 형식 확인(빠진 값·없는 사진 등)은 `tools/shop.py`와 `js/admin-core.js` 두 곳에 있다. 한쪽을 고치면 다른 쪽도 맞춘다. 금지어·글자 수 자동 검사는 운영 책임자 요청으로 뺐다 (다시 넣지 않는다).
- 상품에 `hidden: true`가 있으면 사이트 전체에서 안 보인다 (`js/app.js`가 걸러냄).

## 쇼핑몰 서버 (회원 · 주문 · 결제)

- 상품 · 배너는 GitHub(`js/products.js`, `js/banners.js`), 회원 · 쿠폰 · 적립금 · 주문은 Supabase. 연결 방법과 구조는 `docs/shop-setup.md`.
- `js/config.js`가 비어 있으면 결제 · 회원 없이 시안으로 동작한다. 여기에는 공개 키만 넣는다 (토스 시크릿 키 · Supabase service role 키는 절대 커밋하지 않는다).
- 결제 금액 규칙은 `js/checkout.js`(화면 표시)와 `supabase/functions/_shared/pricing.ts`(실제 금액) 두 곳에 있다. 한쪽을 고치면 다른 쪽도 맞춘다.
- 배너 형식 확인도 `tools/shop.py`(check_banners)와 `js/admin-core.js`(checkBanners) 두 곳.
