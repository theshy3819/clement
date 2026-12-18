import { sql } from "drizzle-orm";

/**
 * 화면에 보일 주문상품 줄 조건 (SQL). lib/exchange-calc.ts 의 isPreExchangeItem · visibleOrderItems 와 같은 규칙:
 * 교환 전 줄(exchange_role 'old')은 빼고, 그 주문에 교환 전 줄밖에 없으면 비지 않게 모두 보인다.
 * alias: order_items 를 부르는 이름 (코드 안의 고정 문자열만 넘길 것)
 */
export const visibleItemSql = (alias: string) => {
  const t = sql.raw(alias);
  return sql`(${t}.exchange_role is distinct from 'old' or not exists (
    select 1 from order_items vi where vi.order_id = ${t}.order_id and vi.exchange_role is distinct from 'old'
  ))`;
};

/** 대표 상품명 ("○○ 외 N건"): 교환 상품 이름을 먼저, 교환 전 줄은 빼고 센다. orders 테이블을 별칭 없이 읽는 쿼리 안에서 쓴다 */
export const itemSummarySql = () => sql<string>`(
  select coalesce(min(si.product_name) filter (where si.exchange_role = 'new'), min(si.product_name))
    || case when count(*) > 1 then ' 외 ' || (count(*) - 1) || '건' else '' end
  from order_items si where si.order_id = orders.id and ${visibleItemSql("si")}
)`;
