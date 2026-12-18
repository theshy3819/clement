// 관리자 상품 목록의 검색 조건 (주소의 쿼리 값). 검색 화면 · 목록 쿼리 · '수정 뒤 같은 목록으로 돌아오기'가 같이 쓴다.
// 조건을 더하면: FILTER_KEYS · ProductFilter · parseProductFilter · listAdminProducts(lib/server/admin/products.ts) · ProductSearch 화면.
// 상품 종류·배지 목록은 쇼핑몰 설정(productKinds · badges)에 있어, 읽는 쪽이 그 목록을 넘겨 준다.

/** 검색어를 어디서 찾을지. "" 는 통합 (상품명·자체 상품코드·상품번호) */
export const SEARCH_FIELDS = [
  { value: "", label: "통합 검색", hint: "상품명 · 상품코드 · 상품번호" },
  { value: "name", label: "상품명", hint: "띄어 쓴 단어가 모두 들어간 상품" },
  { value: "code", label: "자체 상품코드", hint: "여러 개는 띄어쓰기나 쉼표로 · 숫자는 상품번호로도 찾음" },
  { value: "id", label: "상품번호", hint: "여러 개는 띄어쓰기나 쉼표로" },
  { value: "brand", label: "브랜드", hint: "브랜드 이름 · 브랜드 검색어" },
  { value: "keywords", label: "검색어", hint: "상품에 넣어 둔 검색어" },
  { value: "ext", label: "이전 쇼핑몰 상품번호", hint: "여러 개는 띄어쓰기나 쉼표로" },
] as const;
export type SearchField = (typeof SEARCH_FIELDS)[number]["value"];

/** 상품 종류 id (products.kind). 목록은 쇼핑몰 설정의 productKinds */
export type ProductKind = string;
/** 종류·배지 id 로 쓸 수 있는 글자 (설정의 id 규칙을 모두 덮는다) */
const ID = /^[A-Za-z0-9_-]{1,30}$/;

/** 목록이 읽는 쿼리 이름 전부 (정렬 sort 는 따로) */
export const FILTER_KEYS = ["q", "field", "category", "kind", "status", "badge", "date", "from", "to", "stock", "smin", "smax", "low", "soldout", "pf", "pmin", "pmax"] as const;
export type FilterKey = (typeof FILTER_KEYS)[number];

export type ProductFilter = {
  q: string;
  field: SearchField;
  /** 분류 (하위 분류 포함) */
  category: string;
  kind: "" | ProductKind;
  /** 판매 상태 (products.status 그대로) */
  status: "" | "active" | "soldout" | "hidden";
  badge: string;
  /** 기간을 볼 날짜: 등록일 · 수정일 */
  date: "created" | "updated";
  /** 기간 (한국 날짜 YYYY-MM-DD, 양 끝 포함). 비우면 그쪽은 제한 없음 */
  from: string;
  to: string;
  /** 재고 사용: on 모든 옵션이 재고 사용 · off 재고 사용안함 옵션이 있는 상품 */
  stock: "" | "on" | "off";
  /** 가용재고 합계 범위. 재고 사용안함 상품은 수량이 없어 범위를 주면 빠진다 */
  stockMin: number | null;
  stockMax: number | null;
  /** 재고 부족(통보수량 이하)만 */
  low: boolean;
  /** 쇼핑몰에 품절로 보이는지: 판매 상태가 품절이거나 재고가 0 */
  soldout: "" | "y" | "n";
  /** 가격 범위를 볼 값: 지금 판매가 · 정가 */
  priceField: "selling" | "list";
  priceMin: number | null;
  priceMax: number | null;
};

export const EMPTY_FILTER: ProductFilter = {
  q: "",
  field: "",
  category: "",
  kind: "",
  status: "",
  badge: "",
  date: "created",
  from: "",
  to: "",
  stock: "",
  stockMin: null,
  stockMax: null,
  low: false,
  soldout: "",
  priceField: "selling",
  priceMin: null,
  priceMax: null,
};

type Raw = Record<string, string | string[] | undefined> | URLSearchParams;

const pick = <T extends string>(v: string, allowed: readonly T[], fallback: T): T => ((allowed as readonly string[]).includes(v) ? (v as T) : fallback);
const day = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00+09:00`)) ? v : "");
/** 0 이상의 정수. 숫자가 아니면 null (쉼표는 무시) */
const int = (v: string) => {
  const s = v.replace(/[,\s]/g, "");
  return /^\d{1,10}$/.test(s) ? Math.min(Number(s), 2_000_000_000) : null;
};

/**
 * 주소의 쿼리 값 → 검색 조건. 모르는 값은 조건 없음으로 본다.
 * known 을 주면 설정의 목록에 없는 상품 종류·배지는 버린다 (안 주면 id 모양만 본다).
 */
export function parseProductFilter(raw: Raw, known: { kinds?: readonly string[]; badges?: readonly string[] } = {}): ProductFilter {
  const idOf = (v: string, list?: readonly string[]) => (ID.test(v) && (!list || list.includes(v)) ? v : "");
  const get = (k: FilterKey) => {
    const v = raw instanceof URLSearchParams ? raw.get(k) : raw[k];
    return ((Array.isArray(v) ? v[0] : v) ?? "").trim();
  };
  let from = day(get("from"));
  let to = day(get("to"));
  if (from && to && from > to) [from, to] = [to, from];
  let stockMin = int(get("smin"));
  let stockMax = int(get("smax"));
  if (stockMin !== null && stockMax !== null && stockMin > stockMax) [stockMin, stockMax] = [stockMax, stockMin];
  let priceMin = int(get("pmin"));
  let priceMax = int(get("pmax"));
  if (priceMin !== null && priceMax !== null && priceMin > priceMax) [priceMin, priceMax] = [priceMax, priceMin];
  return {
    q: get("q").slice(0, 200),
    field: pick(get("field"), SEARCH_FIELDS.map((f) => f.value), ""),
    category: get("category"),
    kind: idOf(get("kind"), known.kinds),
    status: pick(get("status"), ["", "active", "soldout", "hidden"], ""),
    badge: idOf(get("badge"), known.badges),
    date: pick(get("date"), ["created", "updated"], "created"),
    from,
    to,
    stock: pick(get("stock"), ["", "on", "off"], ""),
    stockMin,
    stockMax,
    low: get("low") === "1",
    soldout: pick(get("soldout"), ["", "y", "n"], ""),
    priceField: pick(get("pf"), ["selling", "list"], "selling"),
    priceMin,
    priceMax,
  };
}

/** 상세 검색 칸에서 켜진 조건 수 (접힌 상세 검색 버튼에 보여 준다). 검색어 · 분류 · 판매 상태 · 상품유형은 늘 보이는 칸이라 세지 않는다 */
export function detailFilterCount(f: ProductFilter): number {
  return [f.kind, f.from || f.to, f.stock, f.stockMin !== null || f.stockMax !== null, f.low, f.soldout, f.priceMin !== null || f.priceMax !== null].filter(Boolean).length;
}

/** 한국 날짜(YYYY-MM-DD)의 0시 */
export const kstDayStart = (d: string) => new Date(`${d}T00:00:00+09:00`);
/** 그 다음 날 0시 (기간의 끝은 이 시각 '미만') */
export const kstDayEnd = (d: string) => new Date(kstDayStart(d).getTime() + 24 * 60 * 60 * 1000);
/** 한국 날짜로 오늘에서 days 일, months 달 전 */
export function kstDateAgo({ days = 0, months = 0 }: { days?: number; months?: number }, now = Date.now()): string {
  const d = new Date(now + 9 * 60 * 60 * 1000);
  if (months) {
    const date = d.getUTCDate();
    d.setUTCMonth(d.getUTCMonth() - months);
    // 5월 31일의 한 달 전처럼 그 날짜가 없는 달이면 다음 달로 넘어간다 → 그 달 말일로
    if (d.getUTCDate() !== date) d.setUTCDate(0);
  }
  if (days) d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}
