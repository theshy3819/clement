// 쿠키·브라우저 저장소 키 이름을 한 곳에 모은다. 서버·클라이언트·proxy 가 같이 쓰므로 다른 모듈을 가져오지 않는다.
// 제품·상점 이름을 키에 넣지 않는다 (상점마다 코드를 고치지 않아도 되게).

const clean = (v: string | undefined) => (v ?? "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 20);

/**
 * (선택) 서버만 읽는 쿠키 이름 앞에 붙는 글자. env COOKIE_PREFIX.
 * 같은 도메인에 쇼핑몰을 여러 개 올릴 때 로그인·장바구니가 섞이지 않게 한다. 바꾸면 기존 로그인이 모두 풀린다
 */
const COOKIE_PREFIX = clean(process.env.COOKIE_PREFIX);
const cookie = (name: string) => (COOKIE_PREFIX ? `${COOKIE_PREFIX}_${name}` : name);

/** 서버만 읽는 쿠키 (httpOnly) */
export const COOKIES = {
  /** 회원 로그인 세션 */
  session: cookie("session"),
  /** 관리자 로그인 세션 */
  admin: cookie("admin"),
  /** 비회원 주문조회 통과 표시 */
  orderAccess: cookie("order_access"),
  /** 장바구니 id */
  cart: cookie("cart"),
  /** 카카오 로그인 state · 가입 진행 토큰 */
  kakaoState: cookie("kakao_state"),
  kakaoSignup: cookie("kakao_signup"),
} as const;

/**
 * 브라우저 스크립트도 읽는 이름 (관리자 표시 쿠키, localStorage·sessionStorage).
 * 빌드 때 양쪽에 같은 값이 들어가야 하므로 NEXT_PUBLIC_STORAGE_PREFIX 를 쓴다 (기본 shop).
 */
const NS = clean(process.env.NEXT_PUBLIC_STORAGE_PREFIX) || "shop";

/** 관리자로 로그인한 브라우저 표시 쿠키 (값은 의미 없고 있는지만 본다. 스크립트가 읽는다) */
export const ADMIN_MARK_COOKIE = NS === "shop" ? "admin_on" : `${NS}_admin_on`;

/** 방문자 측정 동의 여부 쿠키 (1 동의 · 0 거절. 동의를 먼저 받는 상점만 쓴다 — lib/client/track-consent.ts) */
export const TRACK_CONSENT_COOKIE = NS === "shop" ? "track_ok" : `${NS}_track_ok`;

/** localStorage · sessionStorage 키 */
export const STORAGE = {
  /** 팝업 '보지 않기' 기록 */
  popupHide: `${NS}:popup-hide`,
  /** 상단 공지 띠 닫은 시각 */
  announcementHidden: `${NS}:announcement-hidden-until`,
  /** 최근 본 상품 */
  recentProducts: `${NS}:recent-products`,
  /** 방금 넣은 주문 (sessionStorage, 주문 완료 화면용) */
  lastOrder: `${NS}:last-order`,
  /** 쓰던 주문서 (sessionStorage. 새로고침·결제 취소 뒤에도 입력한 주소가 남는다. 주문이 끝나면 지운다) */
  checkoutDraft: `${NS}:checkout-draft`,
  /** 주문 내역에서 결제하러 온 주문 표시 (sessionStorage, 뒤에 주문번호가 붙는다. 결제창에 다녀와도 주문을 취소하지 않는다) */
  payFromList: `${NS}:pay-from-list:`,
  /** 방문자 측정 동의 (yes · no) */
  trackConsent: `${NS}:track-consent`,
  /** 한 번만 보내는 픽셀 이벤트 표시 (뒤에 키가 붙는다) */
  pixelOnce: `${NS}:pixel:`,
  /** 관리자: 입금 확인 바로 처리 */
  adminDepositInstant: `${NS}:admin:deposit-instant`,
  /** 관리자: 상세페이지 빌더 사진함 (뒤에 상품 번호가 붙는다) */
  adminDetailTray: `${NS}:admin:detail-tray:`,
  /** 관리자: 마지막 워터마크 위치 */
  adminWatermarkLast: `${NS}:admin:watermark-last`,
} as const;
