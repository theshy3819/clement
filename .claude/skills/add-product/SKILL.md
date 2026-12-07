---
name: add-product
description: CLEMENT 쇼핑몰에 상품을 등록·수정·삭제하고 사이트에 반영한다. 대표님이 사진을 주며 "상품 올려줘", "이거 등록해줘", "가격 바꿔줘", "품절 처리해줘", "상품 내려줘"라고 할 때 사용.
---

# 상품 등록 절차

시작 전에 `docs/product-rules.md`를 읽는다. 규칙이 이 절차보다 우선한다.

대표님이 관리자 페이지(`admin.html`)에서도 직접 저장하므로, **시작할 때와 푸시 전에 `git pull --rebase origin master`** 를 한다.

## 1. 사진 받기
- 대표님 사진을 `inbox/<짧은 영문 폴더명>/`에 모은다 (예: `inbox/tote-black/`). 이미 폴더를 줬으면 그대로 쓴다.
- **사진을 한 장씩 직접 열어 본다.** 다른 브랜드 로고·각인·태그·더스트백·박스가 보이면 등록하지 않고, 어느 사진의 무엇인지 대표님께 알린다. 다른 브랜드 공식 사진으로 보이면 직접 찍은 사진인지 묻는다.
- 대표 사진(첫 장)으로 어떤 사진이 좋을지 정한다. 정면·단색 배경이 우선.

## 2. 정보 모으기
- 대표님이 준 메모·대화에서 필수 항목을 채운다: 상품명, 카테고리, 종류, 컬러, 판매가, 소재·크기·구성(spec), 제조국. 사이즈가 있는 상품이면 사이즈 목록과 품절 사이즈.
- **없는 정보는 지어내지 말고 한 번에 모아서 묻는다.** 사진만 보고 소재·치수·제조국을 추측해 넣지 않는다.
- 상품명·영문명·한 줄 소개·상세 설명·특징 문구는 규칙 4번 형식으로 Claude가 써서 제안한다. 다른 브랜드 이름·모델명·"○○ 느낌" 같은 비유도 쓰지 않는다.
- 대표님이 브랜드 이름이나 복제품 표현을 넣어 달라고 하면, 그 표현은 쓸 수 없다고 설명하고 빼고 진행할지 묻는다.

## 3. 등록
1. `inbox/<폴더>/product.json` 작성 (형식: 규칙 문서 5번)
2. `python tools/shop.py add inbox/<폴더> --dry-run` → 오류가 나면 고치고 다시
3. `python tools/shop.py add inbox/<폴더>`
4. 만들어진 `assets/products/<ID>/*.webp`를 열어 본다. 상품이 잘렸거나 배경 이음새가 거슬리면 `python tools/shop.py remove <ID>` 후 `fit`을 바꿔 다시 등록
5. 미리보기 서버(`kleman`)로 `product.html?id=<ID>`와 `shop.html?cat=<카테고리>`를 열어 확인하고 스크린샷을 남긴다
6. `python tools/shop.py check` 통과 확인

## 4. 수정 · 품절 · 삭제
- 가격·정가·품절 사이즈·문구 수정: `js/products.js`에서 해당 상품만 고친다. 정가를 바꾸면 `off`(할인율 %)도 맞춘다. 그 뒤 `check`
- 상품 전체를 내릴 때: `python tools/shop.py remove <ID>` (사진 폴더도 함께 삭제됨). 삭제 전에 어떤 상품인지 대표님께 확인
- 잠시 내리기만 할 때는 삭제 대신 `"hidden": true`를 넣는다 (사이트 전체에서 안 보임)
- 샘플 상품(`real`이 없는 것)은 대표님이 요청할 때만 지운다

## 5. 사이트에 반영
1. 대표님께 요약을 보여준다: 상품명, 가격, 카테고리, 사진 장수, 상품 페이지 스크린샷. **확인을 받은 뒤에만** 커밋한다
2. 커밋에는 `js/products.js`와 `assets/products/<ID>/`만 넣는다 (`inbox/` 제외)
   - 메시지 예: `상품 등록: 레더 토트백 블랙 (c49)`
3. `git pull --rebase origin master` 후 `git push origin master`
4. 배포 확인: `gh api repos/theshy3819/clement/pages/builds/latest --jq .status` 가 `built`가 될 때까지 기다린 뒤 실제 주소에서 상품 페이지가 열리는지 확인
5. 대표님께 실제 주소 링크를 전한다: `https://theshy3819.github.io/clement/product.html?id=<ID>`
