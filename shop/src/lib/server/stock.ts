// 재고 규칙 ('먼저 결제한 주문이 가져간다')
//
// - product_variants.stock 은 '창고재고'. 실제로 줄어드는 건 주문상품이 '배송'으로 바뀔 때(order_items.stock_used = true)다.
// - 가용재고 = 창고재고 − 예약 수량.
//   예약 = 아직 창고재고에서 빼지 않은(stock_used = false) 주문상품 중 상태가 주문·입금·준비인 것의 수량.
//   단, 결제 전 카드 주문은 예약하지 않는다 → 같은 재고에 여러 카드 주문이 생길 수 있고, 먼저 승인 확인된 주문이 가져간다.
// - 무통장 주문은 주문하는 순간 예약되고, 입금기한이 지나면 자동 취소되어 예약이 풀린다.
// - 카드 승인 확인·관리자 입금 처리는 STOCK_LOCK 아래에서 다시 재고를 따진다(동시에 두 주문이 마지막 1개를 가져가지 않게).
// - 재고 사용안함(product_variants.track_stock = false) 옵션은 재고를 따지지 않는다.
//   가용재고를 UNTRACKED_STOCK 으로 쳐서 품절·재고 부족이 되지 않고, 배송·취소 때 창고재고도 건드리지 않는다.
import { and, eq, inArray, sql, type SQL } from "drizzle-orm";
import { db, schema, type Tx } from "@/lib/db";

const { orderItems, productVariants } = schema;
type Conn = Tx | typeof db;

/** 재고를 예약하는 주문상품 상태 */
export const RESERVING_STATUSES = ["pending_payment", "paid", "preparing"] as const;
/** 창고재고에서 빼는 상태 (배송·완료) */
export const SHIPPED_STATUSES = ["shipped", "delivered"] as const;
/** 빠졌던 창고재고를 되돌리는 상태 */
export const RESTOCK_STATUSES = ["pending_payment", "cancelled", "returned", "soldout"] as const;

/** 결제 전 카드 주문 (재고를 잡지 않음) */
const unpaidCard = (o: string) =>
  sql.raw(`(${o}.status = 'pending_payment' AND ${o}.payment_method IN ('card','card_simple','card_manual') AND ${o}.receipt_price = 0)`);

/**
 * 옵션(variant)별 예약 수량. variantCol 은 바깥 쿼리의 variant id 컬럼.
 * excludeOrderId 를 주면 그 주문의 몫은 빼고 센다 (그 주문 자신이 재고를 가져갈 수 있는지 볼 때).
 */
export function reservedSql(variantCol: SQL, excludeOrderId?: number) {
  return sql<number>`coalesce((
    select sum(ri.quantity) from order_items ri join orders ro on ro.id = ri.order_id
    where ri.variant_id = ${variantCol} and ri.stock_used = false
      and ri.status in ('pending_payment','paid','preparing')
      and not ${unpaidCard("ro")}
      ${excludeOrderId ? sql`and ro.id <> ${excludeOrderId}` : sql``}
  ), 0)::int`;
}

// select 절 안의 sql 에서는 컬럼이 테이블 이름 없이 ("id") 렌더링될 수 있어, 서브쿼리 안 order_items.id 로 잘못 읽힌다.
// 그래서 바깥 product_variants 컬럼은 테이블 이름까지 적는다.
const pvId = sql`${sql.identifier("product_variants")}.${sql.identifier("id")}`;
const pvStock = sql`${sql.identifier("product_variants")}.${sql.identifier("stock")}`;

const pvTrack = sql`${sql.identifier("product_variants")}.${sql.identifier("track_stock")}`;

/** 재고 사용안함 옵션의 가용재고로 치는 수 (재고 입력 한도와 같다) */
export const UNTRACKED_STOCK = 99_999;

/** 가용재고 (창고재고 − 예약, 재고 사용안함이면 UNTRACKED_STOCK). product_variants 를 FROM/JOIN 한 쿼리에서 쓴다 */
export const availableSql = (excludeOrderId?: number) =>
  sql<number>`(case when ${pvTrack} then ${pvStock} - ${reservedSql(pvId, excludeOrderId)} else ${sql.raw(String(UNTRACKED_STOCK))} end)`.mapWith(Number);

/** 옵션들의 가용재고 */
export async function availableStock(conn: Conn, variantIds: number[], excludeOrderId?: number) {
  if (!variantIds.length) return new Map<number, number>();
  const rows = await conn
    .select({ id: productVariants.id, available: availableSql(excludeOrderId) })
    .from(productVariants)
    .where(inArray(productVariants.id, variantIds));
  return new Map(rows.map((r) => [r.id, Number(r.available)]));
}

/**
 * 주문을 이행할 재고가 부족한 상품.
 * 이 주문의 '주문' 상태·미차감 상품을 옵션별로 더해, 이 주문을 뺀 가용재고와 비교한다.
 */
export async function stockShortage(conn: Conn, orderId: number) {
  const need = await conn
    .select({
      variantId: orderItems.variantId,
      productName: orderItems.productName,
      optionName: orderItems.optionName,
      qty: sql<number>`sum(${orderItems.quantity})::int`,
    })
    .from(orderItems)
    .where(and(eq(orderItems.orderId, orderId), eq(orderItems.stockUsed, false), inArray(orderItems.status, [...RESERVING_STATUSES])))
    .groupBy(orderItems.variantId, orderItems.productName, orderItems.optionName);
  const avail = await availableStock(
    conn,
    need.map((n) => n.variantId),
    orderId,
  );
  return need.filter((n) => (avail.get(n.variantId) ?? 0) < n.qty);
}

/** 재고 판정을 한 줄로 세우는 잠금. 트랜잭션이 끝나면 풀린다 */
export async function lockStock(tx: Tx) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('stock_paid_first'))`);
}

/** 재고 사용 중인 옵션만 창고재고를 바꾼다 */
const tracked = (variantId: number) => and(eq(productVariants.id, variantId), eq(productVariants.trackStock, true));

/** 창고재고에서 뺀다 (배송 전환). 이미 뺀 상품은 건너뛴다 */
export async function deductStock(tx: Tx, itemIds: number[]) {
  if (!itemIds.length) return;
  const items = await tx
    .update(orderItems)
    .set({ stockUsed: true })
    .where(and(inArray(orderItems.id, itemIds), eq(orderItems.stockUsed, false)))
    .returning({ variantId: orderItems.variantId, quantity: orderItems.quantity });
  for (const it of items) {
    await tx.update(productVariants).set({ stock: sql`${productVariants.stock} - ${it.quantity}` }).where(tracked(it.variantId));
  }
}

/** 뺐던 창고재고를 되돌린다 (배송 후 취소·반품·품절, 주문으로 되돌림) */
export async function restoreStock(tx: Tx, itemIds: number[]) {
  if (!itemIds.length) return;
  const items = await tx
    .update(orderItems)
    .set({ stockUsed: false })
    .where(and(inArray(orderItems.id, itemIds), eq(orderItems.stockUsed, true)))
    .returning({ variantId: orderItems.variantId, quantity: orderItems.quantity });
  for (const it of items) {
    await tx.update(productVariants).set({ stock: sql`${productVariants.stock} + ${it.quantity}` }).where(tracked(it.variantId));
  }
}
