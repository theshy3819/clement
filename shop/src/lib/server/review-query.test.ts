// 후기 거르기 조건이 어떤 SQL 이 되는지 (DB 없이 문장만 본다)
import { and, sql } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { DEFAULT_REVIEW_FILTER, parseReviewFilter } from "@/lib/review-filter";
import { adminReviewOrder, adminReviewWhere, PINNED_BOTTOM_LAST, PRODUCT_REVIEW_ORDER, reviewTabWhere } from "./review-query";

const dialect = new PgDialect();
const NOT_TRASHED = `"reviews"."deleted_at" is null`;
/** 휴지통 조건을 뺀 나머지 조건 */
const where = (q: Record<string, string>, opts?: { member?: boolean }) => {
  const [, ...parts] = adminReviewWhere(parseReviewFilter(q), opts);
  const { sql: text, params } = dialect.sqlToQuery(parts.length === 1 ? parts[0] : and(...parts)!);
  return { sql: text, params };
};
const order = (parts: ReturnType<typeof adminReviewOrder>) => dialect.sqlToQuery(sql.join(parts, sql`, `)).sql;

describe("관리자 후기 목록 조건 → SQL", () => {
  it("조건이 없어도 휴지통에 넣은 후기는 늘 뺀다", () => {
    const parts = adminReviewWhere(DEFAULT_REVIEW_FILTER);
    expect(parts).toHaveLength(1);
    expect(dialect.sqlToQuery(parts[0]).sql).toBe(NOT_TRASHED);
    expect(reviewTabWhere("all")).toBeUndefined();
  });

  it("조건마다 따로 붙는다", () => {
    const q = where({ status: "hidden", replied: "no", pin: "top", best: "yes", rating: "2" });
    expect(q.sql).toBe(`("reviews"."status" = $1 and "reviews"."admin_reply" is null and "reviews"."pin" = $2 and "reviews"."best" = $3 and "reviews"."rating" = $4)`);
    expect(q.params).toEqual(["hidden", 1, true, 2]);
    expect(where({ replied: "yes", pin: "bottom" }).sql).toMatch(/"admin_reply" is not null and "reviews"."pin" = \$1/);
    expect(where({ pin: "bottom" }).params).toEqual([-1]);
    expect(where({ source: "imported" })).toEqual({ sql: `"reviews"."source" = $1`, params: ["imported"] });
    expect(where({ batch: "20261215-143022-a1b2c3" })).toEqual({ sql: `"reviews"."import_batch_id" = $1`, params: ["20261215-143022-a1b2c3"] });
    // 분류는 하위 분류·추가 분류까지
    const cat = where({ category: "bag" });
    expect(cat.sql).toMatch(/"products"."category_id" in \(select "categories"."id" from "categories" where "categories"."id" = \$1 or "categories"."parent_id" = \$2\)/);
    expect(cat.sql).toMatch(/"product_categories"/);
  });

  it("검색 대상에 따라 찾는 열이 달라지고, LIKE 특수문자는 글자로 찾는다", () => {
    const code = where({ field: "code", q: "50%_off" });
    expect(code.sql).toBe(`"products"."code" ilike $1`);
    expect(code.params).toEqual(["%50\\%\\_off%"]);
    expect(where({ field: "product", q: "가방" }).sql).toBe(`"products"."name" ilike $1`);
    expect(where({ field: "author", q: "김" }).sql).toBe(`"reviews"."author_name" ilike $1`);
    expect(where({ field: "content", q: "좋아" }).sql).toBe(`"reviews"."content" ilike $1`);
    expect(where({ field: "member", q: "kim" }).sql).toMatch(/exists \(select 1 from customers c where c.id = "reviews"."customer_id" and \(c.email ilike \$1 or c.nickname ilike \$2\)\)/);
    const all = where({ q: "kim" });
    expect(all.params).toHaveLength(6); // 상품명·코드·작성자·회원(이메일·닉네임)·내용
    expect(all.sql).toMatch(/^\(.* or .* or .* or .* or .*\)$/);
  });

  it("회원 메뉴를 볼 수 없는 관리자는 회원 이메일·닉네임으로 찾지 못한다", () => {
    const all = where({ q: "kim" }, { member: false });
    expect(all.params).toHaveLength(4);
    expect(all.sql).not.toContain("customers");
    expect(where({ field: "member", q: "kim" }, { member: false })).toEqual({ sql: "false", params: [] });
  });

  it("작성 기록: 회원은 번호로, 비회원은 이름이 똑같은 것만", () => {
    expect(where({ customer: "12" })).toEqual({ sql: `"reviews"."customer_id" = $1`, params: [12] });
    expect(where({ author: "홍길동" })).toEqual({ sql: `("reviews"."customer_id" is null and "reviews"."author_name" = $1)`, params: ["홍길동"] });
  });

  it("사진 탭 = 첨부 사진이 있는 후기, 글 탭 = 나머지", () => {
    const photo = dialect.sqlToQuery(reviewTabWhere("photo")!).sql;
    expect(photo).toBe(`(cardinality("reviews"."images") > 0)`);
    expect(dialect.sqlToQuery(reviewTabWhere("text")!).sql).toBe(`not ${photo}`);
  });

  it("관리자 목록 정렬", () => {
    expect(order(adminReviewOrder("new"))).toBe(`"reviews"."created_at" desc, "reviews"."id" desc`);
    expect(order(adminReviewOrder("old"))).toBe(`"reviews"."created_at" asc, "reviews"."id" asc`);
    expect(order(adminReviewOrder("high"))).toBe(`"reviews"."rating" desc, "reviews"."created_at" desc, "reviews"."id" desc`);
    expect(order(adminReviewOrder("low"))).toBe(`"reviews"."rating" asc, "reviews"."created_at" desc, "reviews"."id" desc`);
  });

  it("상품 페이지 순서: 고정(1 → 0 → -1), 베스트, 최신. 여러 상품이 섞이는 목록은 최하단 배치만 뒤로", () => {
    expect(order(PRODUCT_REVIEW_ORDER)).toBe(`"reviews"."pin" desc, "reviews"."best" desc, "reviews"."created_at" desc, "reviews"."id" desc`);
    expect(order([PINNED_BOTTOM_LAST])).toBe(`"reviews"."pin" < 0 asc`);
  });
});
