# CLEMENT 셀렉트샵

정적 쇼핑몰 사이트. 빌드 없음. `master`에 푸시하면 GitHub Pages(https://theshy3819.github.io/clement/)에 1~2분 뒤 반영된다.

- 페이지: 루트의 `*.html` / 화면 코드: `js/` (공통 셸 `app.js`) / 스타일: `css/style.css`
- 상품 데이터: `js/products.js` (`window.PRODUCTS` JSON 배열). `real: true`는 실제 상품, 나머지는 디자인 시안용 샘플
- 실제 상품 사진: `assets/products/<ID>/` / 샘플 사진: `assets/mock/`
- 로컬 미리보기: `.claude/launch.json`의 `kleman` (python http.server 5173)
- CSS·JS를 고치면 모든 HTML의 `?v=N`을 함께 올린다. 상품만 추가할 때는 올리지 않는다

## 상품 등록 — 반드시 지킬 것

상품 등록·수정·삭제는 `add-product` 스킬 절차와 `docs/product-rules.md`를 따른다. 요약:

- **자체 브랜드 상품만.** 다른 브랜드의 이름·모델명·로고, 복제품 표현(레플리카, 미러급, 정품급, 1:1, ○○ st 등)이 들어가면 등록하지 않는다. 사진에 다른 브랜드 로고·태그·더스트백이 보여도 등록하지 않는다. 이름을 바꿔 우회하지 않는다.
- **사실은 지어내지 않는다.** 소재·치수·구성·제조국·사이즈·가격은 대표님이 준 정보만. 모르면 묻는다. 리뷰 수·별점·랭킹을 만들어 넣지 않는다.
- 등록은 항상 `python tools/shop.py add`로 하고, 커밋 전에 `python tools/shop.py check`가 통과해야 한다.
- 사이트에 올리기(커밋·푸시) 전에 대표님께 등록 내용을 보여주고 확인을 받는다.
- `inbox/`(원본 사진)는 커밋하지 않는다.

## 관리자 페이지 (`admin.html`)

대표님이 브라우저에서 직접 상품을 등록·수정·숨김·삭제한다. 저장하면 GitHub 토큰으로 `master`에 바로 커밋된다 (`js/admin.js` 화면, `js/admin-core.js` 저장·규칙 검사).

- 그래서 원격 `master`가 로컬보다 앞서 있을 수 있다. **작업 시작 전과 푸시 전에 `git pull --rebase origin master`**.
- 규칙 검사는 `tools/shop.py`와 `js/admin-core.js` 두 곳에 있다. 한쪽 규칙을 고치면 다른 쪽도 맞춘다 (금지어는 `tools/banned_words.txt` 하나를 같이 씀).
- 상품에 `hidden: true`가 있으면 사이트 전체에서 안 보인다 (`js/app.js`가 걸러냄).
