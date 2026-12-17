/* 메인 배너 — 관리자 페이지 '배너' 탭에서 고친다. 규칙 검사: tools/shop.py check · js/admin-core.js checkBanners
   img: 배너 사진(정사각형) / id: 상품 사진을 그대로 쓸 때 상품 ID / eye: 작은 제목 / h: 큰 제목 / p: 설명 / to: 누르면 갈 페이지 / hidden: 숨김 */
window.BANNERS = [
  {
    "img": "assets/mock/hero-01.webp",
    "eye": "NEW SEASON",
    "h": "가방과 로퍼, 이 계절의 기본",
    "p": "레더 백 · 로퍼 컬렉션 모아보기",
    "to": "shop.html?cat=가방"
  },
  {
    "img": "assets/mock/hero-02.webp",
    "eye": "OUTER",
    "h": "코트 한 벌로 끝내는 겨울",
    "p": "울 코트 · 다운 재킷 · 부츠",
    "to": "shop.html?cat=의류"
  },
  {
    "id": "c06",
    "eye": "HOT DEAL",
    "h": "핫딜 최대 35%",
    "p": "수량 한정 · 품절 시 종료",
    "to": "shop.html?deal=1"
  },
  {
    "img": "assets/mock/hero-03.webp",
    "eye": "WATCH & JEWELRY",
    "h": "작은 것으로 완성하는 룩",
    "p": "시계 · 뱅글 · 선글라스",
    "to": "shop.html?cat=시계·주얼리"
  }
];
