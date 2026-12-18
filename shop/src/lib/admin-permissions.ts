/**
 * 관리자 메뉴별 권한. 서버·화면 공용.
 * 대표(owner)는 모두 관리. 직원(staff)은 메뉴마다 없음 / 보기(read) / 관리(write).
 * 돈과 같은 작업(환불 금액 확정, 적립금·쿠폰 지급, 쇼핑몰 설정 저장)은 권한과 상관없이 대표만 한다.
 */
export type PermissionLevel = "read" | "write";

export const ADMIN_MENUS = {
  orders: { label: "주문", desc: "주문 조회·입금·배송 처리·송장, 상품별 취소·반품·품절·교환, 주문 엑셀(개인정보 포함)", levels: ["read", "write"] },
  products: { label: "상품·분류", desc: "상품 등록·수정·재고, 분류, 이미지 올리기", levels: ["read", "write"] },
  display: { label: "메인 진열", desc: "메인 화면 상품 묶음", levels: ["read", "write"] },
  members: { label: "회원", desc: "회원 조회·관리자 메모·로그인 잠금 풀기 (적립금·쿠폰 지급은 대표만)", levels: ["read", "write"] },
  coupons: { label: "쿠폰", desc: "쿠폰 보기 (만들기·지급·회수는 대표만)", levels: ["read"] },
  content: { label: "배너·팝업·공지·FAQ·약관", desc: "메인 배너, 팝업, 공지사항, 자주 묻는 질문, 이용약관·개인정보처리방침·안내문, 상세 공통 이미지", levels: ["read", "write"] },
  reviews: { label: "후기·상품문의", desc: "후기 승인·숨김·베스트·답글·가져오기·연결, 문의 답변", levels: ["read", "write"] },
  stats: { label: "매출 통계", desc: "매출 보기·CSV", levels: ["read"] },
  settings: { label: "쇼핑몰 설정", desc: "설정·배송비 구간 보기 (바꾸기는 대표만)", levels: ["read"] },
} as const satisfies Record<string, { label: string; desc: string; levels: readonly PermissionLevel[] }>;

export type AdminMenu = keyof typeof ADMIN_MENUS;
export type Permissions = Partial<Record<AdminMenu, PermissionLevel>>;
export const MENU_KEYS = Object.keys(ADMIN_MENUS) as AdminMenu[];

/** 메뉴마다 올릴 수 있는 가장 높은 단계 */
export const FULL_PERMISSIONS: Permissions = Object.fromEntries(
  MENU_KEYS.map((k) => [k, (ADMIN_MENUS[k].levels as readonly PermissionLevel[]).includes("write") ? "write" : "read"]),
) as Permissions;

/** DB 값(jsonb)을 믿지 않고 아는 메뉴·단계만 남긴다 */
export function normalizePermissions(raw: unknown): Permissions {
  const out: Permissions = {};
  if (!raw || typeof raw !== "object") return out;
  for (const k of MENU_KEYS) {
    const v = (raw as Record<string, unknown>)[k];
    if (v === "write" && (ADMIN_MENUS[k].levels as readonly string[]).includes("write")) out[k] = "write";
    else if (v === "read" || v === "write") out[k] = "read";
  }
  return out;
}

type Who = { role: "owner" | "staff"; permissions: Permissions };

export function can(admin: Who, menu: AdminMenu, level: PermissionLevel = "read") {
  if (admin.role === "owner") return true;
  const have = admin.permissions[menu];
  return level === "read" ? !!have : have === "write";
}

/**
 * 왼쪽 메뉴. 업무 흐름 기준 9묶음. 권한 키(menu)와 주소는 화면 파일과 맞춘다.
 */
export const NAV_GROUPS = ["홈", "주문", "상품", "고객", "마케팅", "꾸미기", "게시판", "통계", "설정"] as const;
export type NavGroup = (typeof NAV_GROUPS)[number];

export type NavItem = {
  href: string;
  label: string;
  group: NavGroup;
  /** 필요한 권한. null 이면 관리자 누구나 */
  menu: AdminMenu | null;
  exact?: boolean;
  ownerOnly?: boolean;
  /** 이 메뉴에 딸린 다른 주소 (그 화면에서도 이 메뉴를 강조한다) */
  also?: string[];
};

export const NAV_ITEMS: NavItem[] = [
  // 홈
  { href: "/admin", label: "쇼핑몰 현황", group: "홈", menu: null, exact: true },
  { href: "/admin/manual", label: "사용 설명서", group: "홈", menu: null },
  // 주문
  // 교환 처리 창(/admin/exchange/<주문번호>)은 메뉴 없이 주문 상세에서 연다. 주문 메뉴의 권한(관리)을 따른다
  { href: "/admin/orders", label: "전체 주문", group: "주문", menu: "orders", also: ["/admin/exchange"] },
  { href: "/admin/orders/wait", label: "입금 전", group: "주문", menu: "orders" },
  { href: "/admin/orders/ready", label: "배송 준비중", group: "주문", menu: "orders", also: ["/admin/orders/tracking"] },
  { href: "/admin/orders/shipping", label: "배송중", group: "주문", menu: "orders" },
  { href: "/admin/orders/done", label: "배송 완료", group: "주문", menu: "orders" },
  { href: "/admin/orders/cancel", label: "취소·교환·반품·환불", group: "주문", menu: "orders" },
  // 고객이 낸 취소·반품·교환 신청의 처리 대기열
  { href: "/admin/claims", label: "취소·반품 신청", group: "주문", menu: "orders" },
  { href: "/admin/orders/items", label: "주문상품 목록", group: "주문", menu: "orders", also: ["/admin/orders/list"] },
  { href: "/admin/orders/print", label: "주문내역 출력", group: "주문", menu: "orders" },
  // 상품
  { href: "/admin/products", label: "상품 관리", group: "상품", menu: "products" },
  { href: "/admin/categories", label: "분류 관리", group: "상품", menu: "products" },
  { href: "/admin/products/item-stock", label: "상품 재고", group: "상품", menu: "products" },
  { href: "/admin/products/stock", label: "옵션 재고", group: "상품", menu: "products" },
  { href: "/admin/products/keywords", label: "상품 검색어 일괄 설정", group: "상품", menu: "products" },
  { href: "/admin/display-order", label: "상품 진열 순서", group: "상품", menu: "display" },
  { href: "/admin/brands", label: "브랜드 관리", group: "상품", menu: "display" },
  { href: "/admin/trash", label: "휴지통", group: "상품", menu: null },
  // 고객
  { href: "/admin/members", label: "회원 관리", group: "고객", menu: "members" },
  { href: "/admin/members/grades", label: "회원 등급", group: "고객", menu: "members" },
  { href: "/admin/inquiries", label: "1:1 문의", group: "고객", menu: "reviews" },
  { href: "/admin/questions", label: "상품 문의", group: "고객", menu: "reviews" },
  // 마케팅
  { href: "/admin/coupons", label: "쿠폰 발급·조회", group: "마케팅", menu: "coupons" },
  { href: "/admin/coupons/new", label: "쿠폰 만들기", group: "마케팅", menu: "coupons", ownerOnly: true },
  { href: "/admin/coupons/give", label: "쿠폰 지급", group: "마케팅", menu: null, ownerOnly: true },
  { href: "/admin/benefits", label: "고객 혜택", group: "마케팅", menu: "products" },
  { href: "/admin/points", label: "적립금 관리", group: "마케팅", menu: "members" },
  { href: "/admin/points/bulk", label: "적립금 일괄 지급", group: "마케팅", menu: null, ownerOnly: true },
  { href: "/admin/keywords", label: "추천 검색어", group: "마케팅", menu: "display" },
  // 꾸미기
  { href: "/admin/banners", label: "메인 슬라이드", group: "꾸미기", menu: "content" },
  { href: "/admin/banners/fixed", label: "배너 관리", group: "꾸미기", menu: "content" },
  { href: "/admin/popups", label: "팝업 관리", group: "꾸미기", menu: "content" },
  { href: "/admin/home-sections", label: "메인 진열", group: "꾸미기", menu: "display" },
  { href: "/admin/detail-blocks", label: "상세 안내 이미지", group: "꾸미기", menu: "content" },
  { href: "/admin/settings/badges", label: "상품 배지 · 종류", group: "꾸미기", menu: "settings" },
  { href: "/admin/settings/design", label: "디자인 (로고·색)", group: "꾸미기", menu: "settings" },
  // 게시판
  { href: "/admin/notices", label: "공지사항", group: "게시판", menu: "content" },
  { href: "/admin/faqs", label: "자주 묻는 질문", group: "게시판", menu: "content" },
  { href: "/admin/reviews", label: "구매 후기", group: "게시판", menu: "reviews" },
  { href: "/admin/reviews/import", label: "이전 후기 가져오기", group: "게시판", menu: "reviews" },
  { href: "/admin/reviews/links", label: "후기 연결 설정", group: "게시판", menu: "reviews" },
  { href: "/admin/pages", label: "약관·안내문", group: "게시판", menu: "content" },
  // 통계
  { href: "/admin/stats", label: "매출 현황", group: "통계", menu: "stats" },
  { href: "/admin/stats/products", label: "상품 판매 순위", group: "통계", menu: "stats" },
  { href: "/admin/stats/wishlist", label: "보관함 현황", group: "통계", menu: "stats" },
  // 설정
  { href: "/admin/settings/basic", label: "기본 설정", group: "설정", menu: "settings" },
  { href: "/admin/settings", label: "쇼핑몰 설정", group: "설정", menu: "settings", also: ["/admin/settings/shipping"] },
  { href: "/admin/settings/mail", label: "메일 발송 설정", group: "설정", menu: "settings" },
  { href: "/admin/settings/sns", label: "SNS 링크", group: "설정", menu: "settings" },
  { href: "/admin/settings/review-points", label: "후기 적립금", group: "설정", menu: "settings" },
  { href: "/admin/settings/point-limit", label: "적립금 사용 한도", group: "설정", menu: "settings" },
  { href: "/admin/staff", label: "직원·권한", group: "설정", menu: null, ownerOnly: true },
  { href: "/admin/settings/seo", label: "검색 노출", group: "설정", menu: "settings" },
  { href: "/admin/settings/integrations", label: "외부 서비스 연결", group: "설정", menu: "settings" },
  { href: "/admin/logs", label: "작업 기록", group: "설정", menu: null, ownerOnly: true },
  { href: "/admin/account", label: "내 계정", group: "설정", menu: null },
];

/** 주소가 이 메뉴에 속하는지 */
export const navMatches = (pathname: string, it: NavItem) =>
  it.exact ? pathname === it.href : [it.href, ...(it.also ?? [])].some((h) => pathname === h || pathname.startsWith(`${h}/`));

/** 지금 주소의 메뉴 (가장 길게 맞는 것) */
export function currentNavItem(pathname: string, items: NavItem[] = NAV_ITEMS) {
  const len = (it: NavItem) => Math.max(...[it.href, ...(it.also ?? [])].filter((h) => pathname === h || pathname.startsWith(`${h}/`)).map((h) => h.length), 0);
  return items.filter((it) => navMatches(pathname, it)).sort((a, b) => len(b) - len(a))[0];
}
