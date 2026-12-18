// 고객 화면 상품 목록(분류 · 검색 · 브랜드)의 정렬·필터·쪽 (주소의 쿼리 값). 서버·클라이언트 공용.
// 주소가 곧 상태다: 정렬·필터를 바꾸면 주소가 바뀌고, 주소를 그대로 공유하거나 뒤로 가기를 해도 같은 목록이 나온다.
// 값이 기본값이면 주소에 싣지 않는다 (주소가 하나로 모이게).

export const STORE_SORTS = [
  { value: "recommend", label: "추천순" },
  { value: "new", label: "신상품순" },
  { value: "price_asc", label: "낮은 가격순" },
  { value: "price_desc", label: "높은 가격순" },
] as const;
export type StoreSort = (typeof STORE_SORTS)[number]["value"];

/** 한 쪽에 보이는 상품 수 (2·4·5열 어느 격자에서도 마지막 줄이 덜 비게 20의 배수) */
export const STORE_PAGE_SIZE = 40;
/** 가격 입력 한도 (원) */
export const STORE_PRICE_MAX = 100_000_000;

export type ProductListState = {
  sort: StoreSort;
  /** 판매가 범위 (원, 양 끝 포함). null 이면 그쪽은 제한 없음 */
  priceMin: number | null;
  priceMax: number | null;
  /** 품절 상품 빼고 보기 */
  inStock: boolean;
  /** 배지 id. "" 이면 전체 */
  badge: string;
  page: number;
};

export const EMPTY_LIST_STATE: ProductListState = { sort: "recommend", priceMin: null, priceMax: null, inStock: false, badge: "", page: 1 };

/** 이 목록이 읽는 쿼리 이름 */
export const LIST_PARAM_KEYS = ["sort", "min", "max", "stock", "badge", "page"] as const;

type Raw = Record<string, string | string[] | undefined> | URLSearchParams;

/** 0 이상의 정수 (쉼표·공백·'원' 은 무시). 숫자가 아니면 null */
export function parsePrice(v: string): number | null {
  const s = v.replace(/[,\s원]/g, "");
  if (!/^\d{1,12}$/.test(s)) return null;
  return Math.min(Number(s), STORE_PRICE_MAX);
}

/**
 * 주소의 쿼리 값 → 목록 상태. 모르는 값은 기본값으로 본다 (오류를 내지 않는다: 주소는 사람이 고칠 수 있다).
 * badgeIds 를 주면 그 목록에 없는 배지는 버린다.
 */
export function parseListState(raw: Raw, badgeIds?: readonly string[]): ProductListState {
  const get = (k: (typeof LIST_PARAM_KEYS)[number]) => {
    const v = raw instanceof URLSearchParams ? raw.get(k) : raw[k];
    return ((Array.isArray(v) ? v[0] : v) ?? "").trim();
  };
  const sort = STORE_SORTS.find((s) => s.value === get("sort"))?.value ?? "recommend";
  let priceMin = parsePrice(get("min"));
  let priceMax = parsePrice(get("max"));
  if (priceMin === 0) priceMin = null;
  if (priceMin !== null && priceMax !== null && priceMin > priceMax) [priceMin, priceMax] = [priceMax, priceMin];
  const badge = get("badge").slice(0, 20);
  const page = /^\d{1,6}$/.test(get("page")) ? Math.max(1, Number(get("page"))) : 1;
  return {
    sort,
    priceMin,
    priceMax,
    inStock: get("stock") === "1",
    badge: badge && (!badgeIds || badgeIds.includes(badge)) ? badge : "",
    page,
  };
}

/**
 * 목록 상태 → 쿼리 글자 (기본값은 싣지 않는다). keep 은 함께 남길 값 (검색어 q 등).
 * 조건이 없으면 "".
 */
export function listStateQuery(s: ProductListState, keep: Record<string, string> = {}): string {
  const out = new URLSearchParams();
  for (const [k, v] of Object.entries(keep)) if (v) out.set(k, v);
  if (s.sort !== "recommend") out.set("sort", s.sort);
  if (s.priceMin !== null && s.priceMin > 0) out.set("min", String(s.priceMin));
  if (s.priceMax !== null) out.set("max", String(s.priceMax));
  if (s.inStock) out.set("stock", "1");
  if (s.badge) out.set("badge", s.badge);
  if (s.page > 1) out.set("page", String(s.page));
  return out.toString();
}

/** 그 상태의 목록 주소 */
export const listStateHref = (pathname: string, s: ProductListState, keep: Record<string, string> = {}) => {
  const qs = listStateQuery(s, keep);
  return qs ? `${pathname}?${qs}` : pathname;
};

/** 켜진 필터 수 (정렬·쪽은 세지 않는다). 가격 범위는 하나로 센다 */
export const activeFilterCount = (s: ProductListState) => [s.priceMin !== null || s.priceMax !== null, s.inStock, !!s.badge].filter(Boolean).length;

/** 필터만 지운 상태 (정렬은 남기고 1쪽으로) */
export const clearFilters = (s: ProductListState): ProductListState => ({ ...EMPTY_LIST_STATE, sort: s.sort });

/** 전체 건수와 쪽 번호 → 쪽 수와 범위 안으로 맞춘 쪽 번호 */
export function pageBounds(total: number, page: number, size = STORE_PAGE_SIZE): { page: number; pages: number } {
  const pages = Math.max(1, Math.ceil(Math.max(0, total) / size));
  return { page: Math.min(Math.max(1, Math.floor(page) || 1), pages), pages };
}

/**
 * 쪽 번호 줄에 보일 번호. 처음·끝은 늘 보이고 지금 쪽 앞뒤로 span 개, 건너뛴 자리는 null.
 * 예) 1 … 4 5 [6] 7 8 … 20
 */
export function pageWindow(page: number, pages: number, span = 2): (number | null)[] {
  const out: (number | null)[] = [];
  let last = 0;
  for (let p = 1; p <= pages; p++) {
    if (p !== 1 && p !== pages && Math.abs(p - page) > span) continue;
    if (p - last > 1) out.push(null);
    out.push(p);
    last = p;
  }
  return out;
}
