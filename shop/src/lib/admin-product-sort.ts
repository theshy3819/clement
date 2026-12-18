// 관리자 상품 목록 정렬 (주소의 ?sort= 값). 열 제목 링크 · 정렬 선택 상자 · 서버가 같이 쓴다.
// 값은 "name" = 오름차순, "-name" = 내림차순. "" 는 기본(최근 등록순).

/** 정렬할 수 있는 기준 */
export const SORT_KEYS = ["code", "category", "name", "price", "stock", "status", "created", "updated", "display"] as const;
export type SortKey = (typeof SORT_KEYS)[number];
export type ProductSort = "" | SortKey | `-${SortKey}`;

/**
 * 선택 상자에 보이는 정렬. 묶음(null)은 구분선으로 그린다.
 * 열 제목으로 고를 수 없는 것(등록일·수정일·진열 순서)까지 여기서 고른다.
 */
export const PRODUCT_SORTS: readonly ({ value: ProductSort; label: string } | null)[] = [
  { value: "", label: "최근 등록순 (기본)" },
  { value: "created", label: "오래된 등록순" },
  null,
  { value: "-updated", label: "최근 수정순" },
  { value: "updated", label: "오래된 수정순" },
  null,
  { value: "display", label: "진열 순서" },
  null,
  { value: "name", label: "상품명 가나다순" },
  { value: "-name", label: "상품명 역순" },
  null,
  { value: "-price", label: "판매가 높은 순" },
  { value: "price", label: "판매가 낮은 순" },
  null,
  { value: "-stock", label: "재고 많은 순" },
  { value: "stock", label: "재고 적은 순" },
  null,
  { value: "code", label: "상품코드순" },
  { value: "category", label: "분류순" },
  { value: "status", label: "상태순 (판매중 → 품절 → 숨김)" },
];

/** 예전 주소(?sort=created_desc 같은 값)로 들어와도 같은 정렬로 읽는다 */
const OLD: Record<string, ProductSort> = {
  created_desc: "",
  created_asc: "created",
  updated_desc: "-updated",
  updated_asc: "updated",
  name_asc: "name",
  name_desc: "-name",
  price_desc: "-price",
  price_asc: "price",
  stock_desc: "-stock",
  stock_asc: "stock",
};

/** 주소의 값 → 정렬. 모르는 값은 기본. "-created" 는 기본과 같아 "" 로 맞춘다 */
export function parseProductSort(v: string | undefined | null): ProductSort {
  const raw = (v ?? "").trim();
  if (raw in OLD) return OLD[raw];
  const key = raw.startsWith("-") ? raw.slice(1) : raw;
  if (!(SORT_KEYS as readonly string[]).includes(key)) return "";
  return raw === "-created" ? "" : (raw as ProductSort);
}

/** 열 제목을 눌렀을 때의 다음 정렬: 같은 열이면 방향을 뒤집는다 */
export function nextProductSort(current: ProductSort, key: SortKey): ProductSort {
  return current === key ? `-${key}` : key;
}

/** 지금 정렬이 이 열 기준인지, 방향은 무엇인지 (aria-sort 값) */
export function sortDirection(current: ProductSort, key: SortKey): "ascending" | "descending" | "none" {
  if (current === key) return "ascending";
  if (current === `-${key}`) return "descending";
  return "none";
}

type Sortable = {
  id: number;
  code: string | null;
  name: string;
  categoryName: string | null;
  sellingPrice: number;
  totalStock: number;
  status: string;
  displaySort: number;
  createdAt: Date;
  updatedAt: Date;
};

const STATUS_ORDER: Record<string, number> = { active: 0, soldout: 1, hidden: 2 };
const time = (d: Date) => new Date(d).getTime();
/** 빈 값은 방향과 상관없이 맨 뒤로 */
const LAST = "￿";

const ASC: Record<SortKey, (a: Sortable, b: Sortable) => number> = {
  code: (a, b) => (a.code || LAST).localeCompare(b.code || LAST),
  category: (a, b) => (a.categoryName ?? LAST).localeCompare(b.categoryName ?? LAST, "ko"),
  name: (a, b) => a.name.localeCompare(b.name, "ko"),
  price: (a, b) => a.sellingPrice - b.sellingPrice,
  stock: (a, b) => a.totalStock - b.totalStock,
  status: (a, b) => (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9),
  created: (a, b) => time(a.createdAt) - time(b.createdAt) || a.id - b.id,
  updated: (a, b) => time(a.updatedAt) - time(b.updatedAt),
  display: (a, b) => a.displaySort - b.displaySort || b.id - a.id,
};

/**
 * 목록을 고른 기준으로 정렬한 새 배열. 값이 같으면 받은 순서(최근 등록순)를 지킨다. 기본("")이면 그대로.
 * 상품코드·분류가 빈 상품은 어느 방향이든 맨 뒤에 둔다.
 */
export function sortProducts<T extends Sortable>(rows: T[], sort: ProductSort): T[] {
  if (sort === "") return rows;
  const desc = sort.startsWith("-");
  const key = (desc ? sort.slice(1) : sort) as SortKey;
  const cmp = ASC[key];
  const blank = (r: T) => (key === "code" ? !r.code : key === "category" ? r.categoryName == null : false);
  return [...rows].sort((a, b) => {
    const ba = blank(a);
    const bb = blank(b);
    if (ba !== bb) return ba ? 1 : -1;
    return desc ? -cmp(a, b) : cmp(a, b);
  });
}

/** 한 쪽에 보이는 상품 수 */
export const PRODUCT_PAGE_SIZE = 50;

/** 정렬된 목록에서 한 쪽을 잘라 낸다. 쪽 번호가 범위를 넘으면 마지막 쪽으로 맞춘다 */
export function pageOf<T>(rows: T[], page: number, size = PRODUCT_PAGE_SIZE): { rows: T[]; page: number; pages: number } {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const p = Math.min(Math.max(1, Math.floor(page) || 1), pages);
  return { rows: rows.slice((p - 1) * size, p * size), page: p, pages };
}
