// 자체 몰 내부 경로.
export const links = {
  cart: "/cart",
  checkout: "/checkout",
  /** 비회원 주문조회. 화면의 '주문조회' 링크는 OrderLookupLink 를 쓴다 (회원은 myOrders 로) */
  orderLookup: "/orders/lookup",
  myOrders: "/mypage#orders",
  mypage: "/mypage", // 로그인하지 않았으면 로그인 화면으로 이동
  login: "/login",
  join: "/join",
  recent: "/recent",
  notice: "/notice",
  faq: "/faq",
  inquiries: "/mypage/inquiries",
  /** 후기 전체보기 (app/(shop)/reviews/page.tsx) */
  review: "/reviews",
};
