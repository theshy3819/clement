import { sql } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import type { StoreSort } from "@/lib/product-list";
import { shopListOrder, SOLD_OUT_COLUMN } from "./list-order";

const dialect = new PgDialect();
const selling = sql`sell_price`;
const pin = sql`pin_sort asc nulls last`;
const render = (sort?: StoreSort, base: Parameters<typeof shopListOrder>[2] = []) => dialect.sqlToQuery(sql.join(shopListOrder(sort, selling, base), sql`, `)).sql.split(", ");
const soldOut = `"${SOLD_OUT_COLUMN}" asc`;

describe("shopListOrder", () => {
  it("추천순: 품절 맨 뒤 → 기본 진열 순서 → 상품번호", () => {
    expect(render()).toEqual([soldOut, `"products"."sort" asc`, `"products"."id" asc`]);
    expect(render("recommend")).toEqual(render());
  });

  it("분류 목록: 품절 맨 뒤가 진열 고정보다 먼저 (고정한 품절 상품도 뒤로)", () => {
    expect(render("recommend", [pin])).toEqual([soldOut, "pin_sort asc nulls last", `"products"."sort" asc`, `"products"."id" asc`]);
  });

  it("신상품순·가격순도 품절이 맨 뒤, 진열 고정 순서는 쓰지 않는다", () => {
    expect(render("new", [pin])).toEqual([soldOut, `"products"."id" desc`]);
    expect(render("price_asc", [pin])).toEqual([soldOut, "sell_price asc", `"products"."sort" asc`, `"products"."id" asc`]);
    expect(render("price_desc", [pin])).toEqual([soldOut, "sell_price desc", `"products"."sort" asc`, `"products"."id" asc`]);
  });

  it("ORDER BY 는 SELECT 의 품절 열 이름만 쓴다 (가용재고 서브쿼리를 다시 계산하지 않게)", () => {
    // Postgres 는 ORDER BY 에서 SELECT 열 별칭을 '그 이름 하나만' 쓸 때만 알아본다. 식 안에 넣으면 안 된다
    for (const sort of ["recommend", "new", "price_asc", "price_desc"] as const) expect(render(sort)[0]).toBe(soldOut);
  });
});
