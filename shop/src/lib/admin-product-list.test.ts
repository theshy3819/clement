// 관리자 상품 목록: 정렬·쪽·검색 조건이 수정 화면을 다녀와도 그대로인지, 저장 전 떠남 확인이 어느 링크에 걸리는지 (순수 계산)
import { describe, expect, it } from "vitest";
import { leavesPage } from "@/lib/client/useUnsavedGuard";
import { productEditHref, productFilterQuery, productListHref, productListQuery } from "./admin-product-list";
import { nextProductSort, pageOf, parseProductSort, PRODUCT_PAGE_SIZE, sortDirection, sortProducts } from "./admin-product-sort";

const day = (n: number) => new Date(Date.UTC(2026, 0, n));
const row = (id: number, over: Partial<Parameters<typeof sortProducts>[0][number]> = {}) => ({
  id,
  code: null as string | null,
  name: `상품${id}`,
  categoryName: "가" as string | null,
  sellingPrice: 1000 * id,
  totalStock: id,
  status: "active",
  displaySort: 0,
  createdAt: day(id),
  updatedAt: day(id),
  ...over,
});
const ids = (rows: { id: number }[]) => rows.map((r) => r.id);

describe("상품 목록 정렬", () => {
  it("주소 값 읽기: 모르는 값·기본과 같은 값은 기본(최근 등록순), 옛 값도 받는다", () => {
    expect(parseProductSort(undefined)).toBe("");
    expect(parseProductSort("nope")).toBe("");
    expect(parseProductSort("-created")).toBe("");
    expect(parseProductSort("created")).toBe("created");
    expect(parseProductSort("-price")).toBe("-price");
    expect(parseProductSort("price_asc")).toBe("price");
    expect(parseProductSort("stock_desc")).toBe("-stock");
  });

  it("열 제목을 누르면 오름차순, 같은 열을 다시 누르면 내림차순", () => {
    expect(nextProductSort("", "name")).toBe("name");
    expect(nextProductSort("name", "name")).toBe("-name");
    expect(nextProductSort("-name", "name")).toBe("name");
    expect(nextProductSort("price", "name")).toBe("name");
    expect(sortDirection("name", "name")).toBe("ascending");
    expect(sortDirection("-name", "name")).toBe("descending");
    expect(sortDirection("price", "name")).toBe("none");
  });

  it("기본은 받은 순서 그대로, 가격·등록일·수정일은 양방향", () => {
    const rows = [row(3), row(1), row(2, { updatedAt: day(20) })];
    expect(sortProducts(rows, "")).toBe(rows);
    expect(ids(sortProducts(rows, "price"))).toEqual([1, 2, 3]);
    expect(ids(sortProducts(rows, "-price"))).toEqual([3, 2, 1]);
    expect(ids(sortProducts(rows, "created"))).toEqual([1, 2, 3]);
    expect(ids(sortProducts(rows, "-updated"))).toEqual([2, 3, 1]);
    // 원래 배열은 바꾸지 않는다
    expect(ids(rows)).toEqual([3, 1, 2]);
  });

  it("상품코드·분류가 빈 상품은 어느 방향이든 맨 뒤", () => {
    const rows = [row(1), row(2, { code: "B" }), row(3, { code: "A" }), row(4, { categoryName: null, code: "C" })];
    expect(ids(sortProducts(rows, "code"))).toEqual([3, 2, 4, 1]);
    expect(ids(sortProducts(rows, "-code"))).toEqual([4, 2, 3, 1]);
    expect(ids(sortProducts(rows, "category")).at(-1)).toBe(4);
    expect(ids(sortProducts(rows, "-category")).at(-1)).toBe(4);
  });

  it("값이 같으면 받은 순서(최근 등록순)를 지킨다", () => {
    const rows = [row(5, { status: "hidden" }), row(4), row(3, { status: "soldout" }), row(2)];
    expect(ids(sortProducts(rows, "status"))).toEqual([4, 2, 3, 5]);
  });
});

describe("상품 목록 쪽 나누기", () => {
  const rows = Array.from({ length: 120 }, (_, i) => i + 1);
  it("한 쪽에 50개", () => {
    expect(PRODUCT_PAGE_SIZE).toBe(50);
    expect(pageOf(rows, 1)).toMatchObject({ page: 1, pages: 3 });
    expect(pageOf(rows, 1).rows).toHaveLength(50);
    expect(pageOf(rows, 3).rows).toEqual(rows.slice(100));
  });
  it("범위를 넘거나 숫자가 아니면 가까운 쪽으로", () => {
    expect(pageOf(rows, 99).page).toBe(3);
    expect(pageOf(rows, 0).page).toBe(1);
    expect(pageOf(rows, Number.NaN).page).toBe(1);
    expect(pageOf([], 4)).toEqual({ rows: [], page: 1, pages: 1 });
  });
});

describe("목록 조건을 수정 화면까지 들고 갔다 돌아오기", () => {
  it("검색·정렬·쪽만 남기고, 1쪽과 모르는 값은 버린다", () => {
    expect(productListQuery({ q: "토트", sort: "-price", page: "3", evil: "x" })).toBe("q=%ED%86%A0%ED%8A%B8&sort=-price&page=3");
    expect(productListQuery({ q: " ", page: "1" })).toBe("");
    expect(productListQuery("category=bag&page=2&list=zzz")).toBe("category=bag&page=2");
  });
  it("열 제목·쪽 링크용 조건에는 정렬·쪽이 없다", () => {
    expect(productFilterQuery({ q: "a", sort: "name", page: "2", status: "active" })).toBe("q=a&status=active");
  });
  it("수정 주소에 실었다가 그대로 목록 주소로 되돌린다", () => {
    const list = productListQuery({ q: "가방 A&B", sort: "-stock", page: "2" });
    const edit = new URL(productEditHref(7, list), "http://shop.test");
    expect(edit.pathname).toBe("/admin/products/7");
    const back = productListQuery(edit.searchParams.get("list") ?? "");
    expect(back).toBe(list);
    expect(productListHref(back)).toBe(`/admin/products?${list}`);
    expect(productEditHref(7, "")).toBe("/admin/products/7");
    expect(productListHref("")).toBe("/admin/products");
  });
});

describe("저장하지 않고 떠날 때 확인할 링크", () => {
  const here = "http://shop.test/admin/products/7?list=q%3Da";
  it("다른 화면·다른 사이트로 가는 링크는 묻는다", () => {
    expect(leavesPage({ href: "/admin/products" }, here)).toBe(true);
    expect(leavesPage({ href: "/admin/products/7" }, here)).toBe(true);
    expect(leavesPage({ href: "https://example.com/" }, here)).toBe(true);
  });
  it("새 창·내려받기·같은 화면 안 이동·메일 링크는 묻지 않는다", () => {
    expect(leavesPage({ href: "/product/7", target: "_blank" }, here)).toBe(false);
    expect(leavesPage({ href: "/api/file", download: true }, here)).toBe(false);
    expect(leavesPage({ href: "#options" }, here)).toBe(false);
    expect(leavesPage({ href: `${here}#top` }, here)).toBe(false);
    expect(leavesPage({ href: "mailto:a@example.com" }, here)).toBe(false);
    expect(leavesPage({ href: "/admin", target: "_self" }, here)).toBe(true);
  });
});
