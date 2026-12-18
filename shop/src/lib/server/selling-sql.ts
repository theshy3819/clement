// 판매가를 SQL 로 계산한다 (lib/price-rules.ts sellingPrice 와 같은 값).
// 목록을 DB 에서 가격으로 거르고 정렬하고 쪽을 나누려면 판매가가 SQL 안에 있어야 한다 — 전 상품을 읽어 JS 로 계산하지 않으려는 것.
// 규칙이 바뀌면 price-rules.ts 와 여기를 같이 고친다 (selling-sql.test.ts 가 두 계산이 같은지 실제 DB 로 견준다).
import { sql, type SQL } from "drizzle-orm";
import type { BenefitRule } from "@/lib/price-rules";

/** 바깥 쿼리의 products 컬럼. 서브쿼리·조인 안에서도 헷갈리지 않게 테이블 이름까지 적는다 */
const col = (name: string) => sql`${sql.identifier("products")}.${sql.identifier(name)}`;

const price = col("price");

/** 정수 목록을 int[] 글자 그대로 (숫자만 통과시킨다). 혜택 대상 상품이 수천 개여도 매개변수 수 한도에 걸리지 않게 */
const intArray = (ids: number[]) => sql.raw(`'{${ids.filter((n) => Number.isInteger(n)).join(",")}}'::int[]`);

/** 상품 자체 판매가: 기간 할인이 지금 걸려 있으면 그 값, 아니면 상시 할인가 또는 정가 (effectivePrice) */
export function ownPriceSql(now: Date): SQL<number> {
  const at = sql`${now.toISOString()}::timestamptz`;
  const start = col("sale_start");
  const end = col("sale_end");
  const type = col("sale_type");
  const value = col("sale_value");
  return sql<number>`(case
    when ${type} in ('amount','percent') and ${value} > 0 and (${start} is not null or ${end} is not null)
      and (${start} is null or ${start} <= ${at}) and (${end} is null or ${end} >= ${at})
    then greatest(0, case when ${type} = 'amount' then ${price} - ${value} else round(${price}::numeric * (100 - ${value}) / 100)::int end)
    else coalesce(${col("sale_price")}, ${price}) end)`;
}

/** 혜택 하나의 혜택가 (benefitCalc). 이 상품이 대상이 아니면 null */
function benefitSql(r: BenefitRule): SQL {
  // 정수로 다듬은 값이라 글자 그대로 넣는다 (매개변수로 넣으면 round($1) 처럼 형을 못 정하는 자리가 생긴다)
  const unit = sql.raw(String(Math.max(1, Math.floor(r.unit) || 1)));
  const value = sql.raw(String(Math.max(0, Math.floor(r.value) || 0)));
  const raw = r.type === "amount" ? sql`(${price} - ${value})::numeric` : sql`(${price}::numeric * (100 - ${value}) / 100)`;
  const n = sql`${raw} / ${unit}`;
  const q = r.rounding === "floor" ? sql`floor(${n})` : r.rounding === "ceil" ? sql`ceil(${n})` : sql`round(${n})`;
  const calc = sql`least(${price}, greatest(0, (${q} * ${unit})::int))`;
  const applies = r.mode === "all" ? sql`true` : r.mode === "in" ? sql`${col("id")} = any(${intArray(r.productIds)})` : sql`not (${col("id")} = any(${intArray(r.productIds)}))`;
  return sql`(case when ${price} > 0 and ${applies} then ${calc} end)`;
}

/** 지금 걸려 있는 혜택만 (시작 전·끝난 것은 뺀다) */
const running = (rules: BenefitRule[], now: number) => rules.filter((r) => now >= Date.parse(r.startsAt) && (r.endsAt === null || now <= Date.parse(r.endsAt)));

/**
 * 지금 판매가 = min(자체 판매가, 걸리는 혜택가들). products 를 FROM 한 쿼리의 where · order by · select 에서 쓴다.
 * rules 는 getBenefitRules() 결과 (혜택 제외 상품은 이미 걸러져 있다).
 */
export function sellingPriceSql(rules: BenefitRule[], now: Date = new Date()): SQL<number> {
  const own = ownPriceSql(now);
  const active = running(rules, now.getTime());
  if (!active.length) return own;
  // least 는 null 을 건너뛴다 (대상이 아닌 혜택)
  return sql<number>`least(${own}, ${sql.join(active.map(benefitSql), sql`, `)})`;
}

/** 할인율(%) = 정가 대비 판매가 (lib/format.ts discountRate 와 같은 반올림). 할인이 없으면 0 */
export const discountRateSql = (selling: SQL): SQL<number> =>
  sql<number>`(case when ${price} > 0 and ${selling} > 0 and ${selling} < ${price} then round((${price} - ${selling})::numeric * 100 / ${price})::int else 0 end)`;
