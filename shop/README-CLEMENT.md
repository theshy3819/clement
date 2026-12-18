# CLEMENT 쇼핑몰 (베이직)

`C:\shy\shopingmall`의 mallkit(커밋 67e4d2e `web/`)을 복사해 **상품 올리기 · 판매 · 배송 · 매출**만 남기고 줄인 버전이다.
루트의 정적 사이트(`*.html`, GitHub Pages)와는 별개로, 이 `shop/` 폴더가 새 쇼핑몰이다.

## 남긴 기능

- 상품 · 분류 · 옵션 · 재고, 휴지통
- 배너(메인 슬라이드 · 띠 배너), 메인 진열, 공지사항, 약관 · 안내문
- 장바구니 · 주문 (회원 · 비회원), 카드(토스) · 무통장입금
- 주문 관리: 입금 확인, 송장 등록, 취소 · 환불
- 회원, 가입 쿠폰 · 쿠폰 · 적립금
- 매출 통계, 로고 · 색상, 사업자 정보, 카카오 로그인

## 뺀 기능 (화면 · API 삭제)

부분 출고 화면의 교환 버튼, 고객 취소 · 교환 · 반품 신청, 추가 결제 요청, 회원 등급, 후기 · 상품문의 · 1:1 문의, 룩북 · 팝업 · FAQ, 브랜드 페이지, 상세페이지 빌더(사진 목록만 남김), 직원 권한, 관련상품 편집, 검색어 · 엑셀 일괄 등록, 배지 설정, 재입고 알림.

- **DB 표는 그대로 둔다.** 기존 마이그레이션은 고치지 않는다. 안 쓰는 표가 남아 있을 뿐 동작에는 영향이 없다.
- 교환은 고객센터로 받아 반품 처리 후 새로 주문하는 방식이다. 이 안내가 주문 화면에 적혀 있다.

## 로컬 실행

```
cd shop
npm install
npm run db:setup      # 마이그레이션 → 기본값 → CLEMENT 분류 5개 → 관리자 계정 (.env.local 의 ADMIN_*)
npm run dev
```

`.env.local`이 없으면 내장 DB(PGlite, `.data/`)를 쓴다. Claude 미리보기 설정 이름은 `clement-shop`이다.

## 배포 (Vercel + Supabase)

1. Supabase 프로젝트를 만든다. DB 주소(transaction 풀러)와 이미지용 Storage 공개 버킷을 준비한다.
2. Vercel에서 이 저장소를 가져오고 Root Directory를 `shop`으로 정한다.
3. 환경변수를 넣는다. 목록과 설명은 `docs/docs/INSTALL.md`에 있다.
   - 필수: `DATABASE_URL`, `APP_SECRET`, `SITE_URL`, Storage 관련 값.
   - 결제를 쓸 때: 토스 키.
4. 운영 DB에 `npm run db:migrate && npm run db:seed:defaults && npm run db:seed:clement`(session 풀러 주소로) 실행 후 `npm run admin:create`.
5. `/admin` 로그인 → 오픈 전 점검의 항목을 채운다: 상호, 사업자 정보, 결제수단, 배송비, 약관.

비밀 값(`.env*`, 토스 시크릿 키, Supabase service role 키)은 절대 커밋하지 않는다.
