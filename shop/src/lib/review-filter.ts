// 관리자 구매 후기(카드형) 화면의 거르기 조건. URL 쿼리(searchParams) ↔ 조건 객체.
// 서버(목록 쿼리)와 화면(링크·폼)이 같이 쓰므로 DB 를 모르는 순수 함수만 둔다. SQL 로 바꾸는 건 server/review-query.ts.

export const REVIEW_TABS = [
  { key: "all", label: "전체" },
  { key: "photo", label: "사진 후기" },
  { key: "text", label: "글 후기" },
] as const;
export type ReviewTab = (typeof REVIEW_TABS)[number]["key"];

export const REVIEW_SORTS = [
  { key: "new", label: "최신순" },
  { key: "old", label: "오래된순" },
  { key: "high", label: "별점 높은순" },
  { key: "low", label: "별점 낮은순" },
] as const;
export type ReviewSort = (typeof REVIEW_SORTS)[number]["key"];

/** 검색 대상. all 은 모두 찾는다 */
export const REVIEW_FIELDS = [
  { key: "all", label: "전체" },
  { key: "product", label: "상품명" },
  { key: "code", label: "상품코드" },
  { key: "author", label: "작성자" },
  { key: "member", label: "회원 이메일·닉네임" },
  { key: "content", label: "후기 내용" },
] as const;
export type ReviewField = (typeof REVIEW_FIELDS)[number]["key"];

export type ReviewStatusFilter = "" | "visible" | "hidden" | "pending";

export type ReviewFilter = {
  tab: ReviewTab;
  /** 분류 id (하위 분류·추가 분류 포함) */
  category: string;
  status: ReviewStatusFilter;
  /** 답변: no 안 함 / yes 함 */
  replied: "" | "yes" | "no";
  /** 고정: top 최상단 / bottom 최하단 */
  pin: "" | "top" | "bottom";
  best: boolean;
  /** 별점 (1~5, 0 이면 전체) */
  rating: number;
  /** 출처: purchase 구매 후기 / imported 이전 쇼핑몰에서 가져온 후기 */
  source: "" | "purchase" | "imported";
  /** 가져오기 한 묶음만 (묶음 번호) */
  batch: string;
  sort: ReviewSort;
  field: ReviewField;
  q: string;
  /** 작성 기록: 이 회원의 후기만 */
  customer: number;
  /** 작성 기록 (비회원): 이 이름으로 쓴 비회원 후기만 */
  author: string;
  page: number;
};

export const DEFAULT_REVIEW_FILTER: ReviewFilter = {
  tab: "all",
  category: "",
  status: "",
  replied: "",
  pin: "",
  best: false,
  rating: 0,
  source: "",
  batch: "",
  sort: "new",
  field: "all",
  q: "",
  customer: 0,
  author: "",
  page: 1,
};

type Params = Record<string, string | string[] | undefined> | URLSearchParams;

const pick = <T extends string>(v: string, allowed: readonly T[], fallback: T): T => ((allowed as readonly string[]).includes(v) ? (v as T) : fallback);
const posInt = (v: string) => (/^\d{1,9}$/.test(v) ? Number(v) : 0);

/** 가져오기 묶음 번호 형식 (server/admin/review-import.ts 의 번호 규칙과 같다) */
const BATCH_RE = /^\d{8}-\d{6}-[a-f0-9]{6}$/;

/** URL 쿼리 → 조건. 모르는 값은 기본값으로 */
export function parseReviewFilter(sp: Params): ReviewFilter {
  const one = (k: string) => {
    const v = sp instanceof URLSearchParams ? sp.get(k) : sp[k];
    return ((Array.isArray(v) ? v[0] : v) ?? "").trim();
  };
  const rating = posInt(one("rating"));
  const batch = one("batch");
  return {
    tab: pick(one("tab"), REVIEW_TABS.map((t) => t.key), "all"),
    category: one("category").slice(0, 60),
    status: pick(one("status"), ["", "visible", "hidden", "pending"] as const, ""),
    replied: pick(one("replied"), ["", "yes", "no"] as const, ""),
    pin: pick(one("pin"), ["", "top", "bottom"] as const, ""),
    best: one("best") === "yes",
    rating: rating >= 1 && rating <= 5 ? rating : 0,
    source: pick(one("source"), ["", "purchase", "imported"] as const, ""),
    batch: BATCH_RE.test(batch) ? batch : "",
    sort: pick(one("sort"), REVIEW_SORTS.map((s) => s.key), "new"),
    field: pick(one("field"), REVIEW_FIELDS.map((f) => f.key), "all"),
    q: one("q").slice(0, 100),
    customer: posInt(one("customer")),
    author: one("author").slice(0, 50),
    page: Math.max(1, Math.min(100_000, posInt(one("page")) || 1)),
  };
}

/** 조건 → 주소 (기본값은 빼서 주소를 짧게). over 로 일부만 바꾼다. 조건이 바뀌면 page 는 1 로 */
export function reviewFilterHref(f: ReviewFilter, over: Partial<ReviewFilter> = {}, base = "/admin/reviews") {
  const next = { ...f, ...over };
  if (!("page" in over)) next.page = 1;
  const qs = new URLSearchParams();
  if (next.tab !== "all") qs.set("tab", next.tab);
  if (next.category) qs.set("category", next.category);
  if (next.status) qs.set("status", next.status);
  if (next.replied) qs.set("replied", next.replied);
  if (next.pin) qs.set("pin", next.pin);
  if (next.best) qs.set("best", "yes");
  if (next.rating) qs.set("rating", String(next.rating));
  if (next.source) qs.set("source", next.source);
  if (next.batch) qs.set("batch", next.batch);
  if (next.sort !== "new") qs.set("sort", next.sort);
  if (next.q) {
    if (next.field !== "all") qs.set("field", next.field);
    qs.set("q", next.q);
  }
  if (next.customer) qs.set("customer", String(next.customer));
  else if (next.author) qs.set("author", next.author);
  if (next.page > 1) qs.set("page", String(next.page));
  const s = qs.toString();
  return s ? `${base}?${s}` : base;
}

/** 탭·쪽을 뺀 거르기 조건이 하나라도 있는지 ('조건 초기화' 링크용) */
export const hasReviewFilter = (f: ReviewFilter) =>
  !!(f.category || f.status || f.replied || f.pin || f.best || f.rating || f.source || f.batch || f.q || f.customer || f.author || f.sort !== "new");

// ---------------------------------------------------------------- 답변

/** 선택 처리 한 번에 최대 */
export const REVIEW_BULK_MAX = 500;

export const REPLY_MAX = 2000;

/** HTML 태그·주석 (글자로 시작하는 <...> 만. '<10만원>' 같은 글은 남긴다) */
const TAG_RE = /<!--[\s\S]*?-->|<\/?[a-z][^>]*>/gi;

/** 답변으로 저장할 글: 태그를 빼고 앞뒤 공백 제거 (화면에서는 글자로만 보여 준다) */
export const plainReply = (text: string) =>
  text
    .replace(TAG_RE, "")
    .replace(/\r\n?/g, "\n")
    .trim();

/** 답변 문구의 {이름} 바꾸기 */
export const fillReplyTemplate = (template: string, name: string) => template.replace(/\{이름\}/g, name);
