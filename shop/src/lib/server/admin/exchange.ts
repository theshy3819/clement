// 관리자 교환 처리. 계산식은 lib/exchange-calc.ts (화면과 같은 함수).
//
// 교환접수 (한 트랜잭션):
// - 금액·옵션·재고는 브라우저 값을 믿지 않고 여기서 다시 조회·계산한다
// - 교환 전 주문상품: 지우지 않고 상태 exchanged + exchange_role old. 일부 수량이면 원래 줄 수량을 줄이고 교환 전 줄을 나눈다
// - 교환 상품: 같은 주문에 새 줄 (exchange_role new). 결제 전 주문은 '주문', 그 밖에는 '준비'. 재고는 기존 흐름대로 배송 때 뺀다
// - 주문 상태: 입금·배송·완료 → 준비 (결제 전·준비는 그대로). 교환 상품은 남은 상품 출고(부분 출고)와 같은 길로 새 운송장을 받아 나간다
// - 운송장: 상품별 운송장이 정본이다. 교환 전 줄의 운송장은 그 줄과 접수 기록에 남기고(고객 화면의 출고 묶음에서는 빠진다),
//   주문의 운송장 칸은 '남은 상품 중 가장 최근에 나간 운송장'으로 맞춘다 (나간 상품이 더 없으면 비운다)
// - '돌아온 상품 재고 복원'이면 이미 창고재고에서 뺀 교환 전 줄만 재고를 더하고 stock_used = false.
//   복원하지 않으면 그 수량은 창고재고에서 빠진 채로 남는다 (불량·분실). 아직 안 나간 교환 전 줄은 예약만 풀린다
// - 상품별 쿠폰 몫(order_items.coupon_discount)은 교환 전 줄에서 교환 상품 줄로 옮긴다 (교환 상품 금액을 넘는 몫은 버린다)
// - 교환 배송비는 orders.extra_fee, 교환으로 바뀐 상품금액은 orders.exchange_adjust (배송비 기준 유지)에 더한다
// - 미수금 다시 계산 → 차액(quote.diff)만큼만 바뀐 것을 확인한다. 카드 부분취소·환불·추가 결제 요청은 하지 않는다 (관리자가 직접)
// - 같은 접수 키(request_key)로 다시 보내면 새로 접수하지 않고 처음 접수한 결과를 돌려준다
// - 교환 상품의 가용재고가 모자라면 접수하지 않는다 (409 STOCK_SHORT, 어느 상품이 몇 개 남았는지 알려 준다).
//   관리자가 '재고 부족이어도 접수'(allowShortage)를 켜고 다시 보낸 접수만 받고, 그 사실을 작업 기록에 남긴다
import { and, asc, desc, eq, ilike, inArray, isNotNull, isNull, or, sql, type SQL } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db, schema, type Tx } from "@/lib/db";
import {
  exchangeNote,
  discountShare,
  exchangeQuote,
  isExchangeable,
  restockTargets,
  sameProductUnitPrice,
  splitPlan,
  splitUnit,
  type ExchangeRole,
} from "@/lib/exchange-calc";
import { optionSurcharge, variantUnitPrice } from "@/lib/price-rules";
import type { ItemStatus, OrderStatus } from "@/lib/shop-types";
import { getPricer } from "../benefits";
import { invalidateCatalog } from "../catalog";
import { AppError, badRequest, conflict, notFound } from "../errors";
import { computeAmounts, lockOrder, recalcOrder, returnedPoints } from "../order-flow";
import { recordStatus } from "../records";
import { policyOf, trackUrlFor } from "../settings";
import { shippingCouponOf } from "@/lib/shipping-calc";
import { availableSql, availableStock, lockStock, restoreStock, SHIPPED_STATUSES } from "../stock";
import { audit, type Admin } from "./auth";
import { productThumbUrl } from "../product-thumb";

const { orders, orderItems, products, productVariants, categories, customerCoupons, orderExchanges, orderExchangeItems, adminUsers } = schema;
type Order = typeof orders.$inferSelect;

/** 교환할 수 없는 주문 상태 */
const CLOSED: OrderStatus[] = ["cancelled", "expired", "returned"];
/** 교환하면 '준비'로 되돌리는 주문 상태 */
const BACK_TO_PREPARING: OrderStatus[] = ["paid", "shipped", "delivered"];
/** 이 주문을 교환할 수 없는 이유 (화면 안내와 접수 거절이 같은 문구) */
const blockReason = (order: Pick<Order, "status" | "refundNeeded" | "payIssue">) =>
  CLOSED.includes(order.status)
    ? "취소된 주문은 교환할 수 없습니다."
    : order.refundNeeded || order.payIssue
      ? "'환불 필요'·'결제 확인 필요' 표시를 먼저 정리한 뒤 교환하세요."
      : null;

/** 검색 결과 최대 개수 */
export const EXCHANGE_SEARCH_LIMIT = 50;

/** 이 주문에 쓴 상품 쿠폰 할인 (상품 id → 금액) */
async function productDiscounts(conn: Tx | typeof db, orderId: number) {
  const rows = await conn
    .select({ productId: customerCoupons.usedProductId, d: sql<number>`sum(${customerCoupons.usedDiscount})::int` })
    .from(customerCoupons)
    .where(and(eq(customerCoupons.usedOrderId, orderId), isNotNull(customerCoupons.usedProductId)))
    .groupBy(customerCoupons.usedProductId);
  return Object.fromEntries(rows.map((r) => [Number(r.productId), Number(r.d)])) as Record<number, number>;
}

// ---------------------------------------------------------------- 화면 데이터

/** 교환 처리 창: 주문 정보·주문상품(판매가·품목추가금액·할인)·금액 계산 재료 */
export async function getExchangeContext(orderNo: string) {
  const [order] = await db.select().from(orders).where(eq(orders.orderNo, orderNo));
  if (!order) return null;
  const pricer = await getPricer();
  const [rows, discounts, returned, policy, amounts] = await Promise.all([
    db
      .select({
        id: orderItems.id,
        productId: orderItems.productId,
        variantId: orderItems.variantId,
        productName: orderItems.productName,
        optionName: orderItems.optionName,
        unitPrice: orderItems.unitPrice,
        gradeDiscount: orderItems.gradeDiscount,
        optionPrice: orderItems.optionPrice,
        quantity: orderItems.quantity,
        status: orderItems.status,
        stockUsed: orderItems.stockUsed,
        exchangeRole: orderItems.exchangeRole,
        shippingType: orderItems.shippingType,
        shippingExtra: orderItems.shippingExtra,
        carrier: orderItems.carrier,
        trackingNo: orderItems.trackingNo,
        kind: productVariants.kind,
        priceDelta: productVariants.priceDelta,
        image: productThumbUrl,
        p: {
          id: products.id,
          price: products.price,
          salePrice: products.salePrice,
          saleType: products.saleType,
          saleValue: products.saleValue,
          saleStart: products.saleStart,
          saleEnd: products.saleEnd,
        },
      })
      .from(orderItems)
      .leftJoin(productVariants, eq(productVariants.id, orderItems.variantId))
      .leftJoin(products, eq(products.id, orderItems.productId))
      .where(eq(orderItems.orderId, order.id))
      .orderBy(asc(orderItems.id)),
    productDiscounts(db, order.id),
    returnedPoints(db, order.id),
    policyOf(order),
    computeAmounts(db, order),
  ]);
  const blocked = blockReason(order);
  const items = rows.map(({ p, ...r }) => {
    const now = p?.id != null && r.kind ? { kind: r.kind, listPrice: p.price, sellingPrice: pricer(p).price, delta: r.priceDelta ?? 0 } : null;
    const split = splitUnit(r.unitPrice, r.optionPrice, now);
    return {
      ...r,
      kind: (r.kind ?? "option") as "option" | "supply",
      exchangeRole: r.exchangeRole as ExchangeRole | null,
      exchangeable: isExchangeable(r) && !blocked,
      base: split.base,
      surcharge: split.surcharge,
      estimated: split.estimated,
      /** 지금 판매가 (참고용, 상품이 없으면 null) */
      sellingNow: now ? now.sellingPrice + (r.kind === "supply" ? 0 : optionSurcharge(now.listPrice, now.sellingPrice, now.delta)) : null,
    };
  });
  return {
    order: {
      orderNo: order.orderNo,
      status: order.status,
      createdAt: order.createdAt.toISOString(),
      ordererName: order.ordererName,
      paymentMethod: order.paymentMethod,
      total: order.total,
      receiptPrice: order.receiptPrice,
      misu: amounts.misu,
      carrier: order.carrier,
      trackingNo: order.trackingNo,
    },
    calc: {
      order: {
        couponDiscount: order.couponDiscount,
        remoteFee: order.remoteFee,
        pointsUsed: order.pointsUsed,
        receiptPrice: order.receiptPrice,
        refundPrice: order.refundPrice,
        extraFee: order.extraFee,
        exchangeAdjust: order.exchangeAdjust,
      },
      policy: { baseFee: policy.baseFee, freeThreshold: policy.freeThreshold, shippingCoupon: shippingCouponOf(order) },
      pointsReturnedRaw: returned,
      discounts,
    },
    items,
    /** 이 주문을 교환할 수 없는 이유. null 이면 접수할 수 있다 */
    blocked,
    /** 일회용 접수 키 (같은 창에서 두 번 눌러도 한 번만 접수) */
    requestKey: randomUUID(),
  };
}

export type ExchangeContext = NonNullable<Awaited<ReturnType<typeof getExchangeContext>>>;

/** 옵션 한 줄 (교환 품목 선택 · 주문 상품 선택 창) */
export type ExchangeVariant = {
  id: number;
  kind: "option" | "supply";
  optionName: string;
  sku: string | null;
  priceDelta: number;
  /** 지금 판매가 기준 품목추가금액 (할인 반영) */
  surcharge: number;
  stock: number;
  available: number;
  trackStock: boolean;
  active: boolean;
};

const variantCols = {
  id: productVariants.id,
  productId: productVariants.productId,
  kind: productVariants.kind,
  optionName: productVariants.optionName,
  sku: productVariants.sku,
  priceDelta: productVariants.priceDelta,
  stock: productVariants.stock,
  available: availableSql(),
  trackStock: productVariants.trackStock,
  active: productVariants.active,
  sort: productVariants.sort,
};

const productCols = {
  id: products.id,
  name: products.name,
  code: products.code,
  imageUrl: productThumbUrl,
  status: products.status,
  price: products.price,
  salePrice: products.salePrice,
  saleType: products.saleType,
  saleValue: products.saleValue,
  saleStart: products.saleStart,
  saleEnd: products.saleEnd,
  createdAt: products.createdAt,
};

type ProductRow = { [K in Exclude<keyof typeof productCols, "imageUrl">]: (typeof products.$inferSelect)[K] } & { imageUrl: string | null };
type VariantRow = { id: number; productId: number; kind: string; optionName: string; sku: string | null; priceDelta: number; stock: number; available: number; trackStock: boolean; active: boolean };

function toVariant(v: VariantRow, price: number, selling: number): ExchangeVariant {
  const kind = v.kind === "supply" ? "supply" : "option";
  return {
    id: v.id,
    kind,
    optionName: v.optionName,
    sku: v.sku,
    priceDelta: v.priceDelta,
    surcharge: kind === "supply" ? v.priceDelta : optionSurcharge(price, selling, v.priceDelta),
    stock: v.stock,
    available: Number(v.available),
    trackStock: v.trackStock,
    active: v.active,
  };
}

function toProduct(p: ProductRow, selling: number, variants: ExchangeVariant[]) {
  return {
    id: p.id,
    name: p.name,
    code: p.code,
    imageUrl: p.imageUrl,
    status: p.status,
    price: p.price,
    selling,
    createdAt: p.createdAt.toISOString(),
    variants,
  };
}

export type ExchangeProduct = ReturnType<typeof toProduct>;

/** 교환 품목 선택: 그 상품의 옵션 전체 (선택옵션·추가옵션, 사용 안 함 포함) */
export async function exchangeProductVariants(productId: number) {
  const [p] = await db.select(productCols).from(products).where(eq(products.id, productId));
  if (!p) return null;
  const pricer = await getPricer();
  const selling = pricer(p).price;
  const vs = await db.select(variantCols).from(productVariants).where(and(eq(productVariants.productId, productId), isNull(productVariants.deletedAt))).orderBy(asc(productVariants.kind), asc(productVariants.sort), asc(productVariants.id));
  return toProduct(p, selling, vs.map((v) => toVariant(v, p.price, selling)));
}

export const exchangeSearchSchema = z.object({
  q: z.string().trim().max(100).default(""),
  field: z.enum(["name", "code"]).default("name"),
  category: z.string().trim().max(60).default(""),
});

/** 주문 상품 선택 창: 검색어(상품명/상품코드) + 분류(하위·추가 분류 포함), 최대 50개. 선택옵션만 */
export async function searchExchangeProducts(input: z.infer<typeof exchangeSearchSchema>) {
  const where: SQL[] = [isNull(products.deletedAt)];
  const q = input.q;
  if (q) where.push(input.field === "code" ? ilike(products.code, `%${q}%`) : sql`replace(${products.name}, ' ', '') ilike ${`%${q.replace(/\s+/g, "")}%`}`);
  if (input.category) {
    where.push(
      or(
        sql`${products.categoryId} in (select id from categories where id = ${input.category} or parent_id = ${input.category})`,
        sql`exists (select 1 from product_categories pc join categories c on c.id = pc.category_id where pc.product_id = ${products.id} and (c.id = ${input.category} or c.parent_id = ${input.category}))`,
      )!,
    );
  }
  const rows = await db
    .select(productCols)
    .from(products)
    .where(and(...where))
    .orderBy(desc(products.createdAt), desc(products.id))
    .limit(EXCHANGE_SEARCH_LIMIT + 1);
  const more = rows.length > EXCHANGE_SEARCH_LIMIT;
  const list = rows.slice(0, EXCHANGE_SEARCH_LIMIT);
  const pricer = await getPricer();
  const vs = list.length
    ? await db
        .select(variantCols)
        .from(productVariants)
        .where(and(inArray(productVariants.productId, list.map((p) => p.id)), eq(productVariants.kind, "option"), isNull(productVariants.deletedAt)))
        .orderBy(asc(productVariants.sort), asc(productVariants.id))
    : [];
  return {
    more,
    products: list.map((p) => {
      const selling = pricer(p).price;
      return toProduct(
        p,
        selling,
        vs.filter((v) => v.productId === p.id).map((v) => toVariant(v, p.price, selling)),
      );
    }),
  };
}

/** 분류 목록 (검색 조건) */
export async function exchangeCategories() {
  const rows = await db.select({ id: categories.id, name: categories.name, parentId: categories.parentId, sort: categories.sort }).from(categories).orderBy(asc(categories.sort), asc(categories.id));
  const tops = rows.filter((c) => !c.parentId);
  return tops.flatMap((t) => [{ id: t.id, name: t.name }, ...rows.filter((c) => c.parentId === t.id).map((c) => ({ id: c.id, name: `${t.name} > ${c.name}` }))]);
}

// ---------------------------------------------------------------- 교환 내역 (주문 상세)

export async function listOrderExchanges(orderId: number) {
  const ex = await db
    .select({
      id: orderExchanges.id,
      mode: orderExchanges.mode,
      beforeAmount: orderExchanges.beforeAmount,
      afterAmount: orderExchanges.afterAmount,
      discountMoved: orderExchanges.discountMoved,
      discountLost: orderExchanges.discountLost,
      fee: orderExchanges.fee,
      diff: orderExchanges.diff,
      restock: orderExchanges.restock,
      prevCarrier: orderExchanges.prevCarrier,
      prevTrackingNo: orderExchanges.prevTrackingNo,
      memo: orderExchanges.memo,
      createdAt: orderExchanges.createdAt,
      adminName: adminUsers.name,
    })
    .from(orderExchanges)
    .leftJoin(adminUsers, eq(adminUsers.id, orderExchanges.adminId))
    .where(eq(orderExchanges.orderId, orderId))
    .orderBy(asc(orderExchanges.createdAt), asc(orderExchanges.id));
  if (!ex.length) return [];
  const lines = await db
    .select()
    .from(orderExchangeItems)
    .where(
      inArray(
        orderExchangeItems.exchangeId,
        ex.map((e) => e.id),
      ),
    )
    .orderBy(asc(orderExchangeItems.id));
  return ex.map((e) => ({
    ...e,
    prevTrackUrl: trackUrlFor(e.prevCarrier, e.prevTrackingNo),
    olds: lines.filter((l) => l.exchangeId === e.id && l.role === "old"),
    news: lines.filter((l) => l.exchangeId === e.id && l.role === "new"),
  }));
}

export type OrderExchangeRecord = Awaited<ReturnType<typeof listOrderExchanges>>[number];

// ---------------------------------------------------------------- 교환접수

export const exchangeSubmitSchema = z.object({
  requestKey: z.string().uuid("교환 처리 창을 새로고침한 뒤 다시 접수하세요."),
  olds: z
    .array(z.object({ itemId: z.coerce.number().int().positive(), qty: z.coerce.number().int().min(1, "교환수량은 1개 이상이어야 합니다.").max(1000) }))
    .min(1, "교환할 주문 상품을 선택하세요.")
    .max(100),
  news: z
    .array(
      z.object({
        /** 동일상품 교환이면 어느 주문상품에서 나왔는지 */
        fromItemId: z.coerce.number().int().positive().nullable().default(null),
        productId: z.coerce.number().int().positive(),
        variantId: z.coerce.number().int().positive(),
        quantity: z.coerce.number().int().min(1, "교환 상품 수량은 1개 이상이어야 합니다.").max(1000),
      }),
    )
    .min(1, "교환 상품을 추가하세요.")
    .max(100),
  fee: z.coerce.number().int().min(0, "교환 배송비는 0원 이상이어야 합니다.").max(1_000_000).default(0),
  restock: z.boolean().default(false),
  /** 재고 부족이어도 접수 (부족하다는 안내를 본 뒤에만 켠다. 작업 기록에 남는다) */
  allowShortage: z.boolean().default(false),
  memo: z.string().trim().max(1000).default(""),
});

export type ExchangeSubmit = z.infer<typeof exchangeSubmitSchema>;

const isUniqueViolation = (e: unknown) => {
  const err = e as { code?: string; cause?: { code?: string } };
  return err?.code === "23505" || err?.cause?.code === "23505";
};

export type ExchangeResult = { diff: number; misu: number; exchangeId: number; /** 같은 접수 키로 이미 접수한 교환 (새로 접수하지 않음) */ duplicate: boolean };

/** 재고가 모자란 교환 상품 (옵션별). available 은 교환 전 상품의 예약·재고 복원을 반영한 가용재고 */
export type ExchangeShortage = { variantId: number; productName: string; optionName: string; requested: number; available: number };

const shortageName = (s: Pick<ExchangeShortage, "productName" | "optionName">) => `${s.productName}${s.optionName && s.optionName !== "기본" ? ` [${s.optionName}]` : ""}`;

/** 교환 상품 수량(옵션별 합계)이 가용재고를 넘는 것. 재고를 따지지 않는 옵션은 빠진다 */
export function exchangeShortages(
  news: { variantId: number; productName: string; optionName: string; trackStock: boolean; quantity: number }[],
  available: Map<number, number>,
): ExchangeShortage[] {
  const need = new Map<number, ExchangeShortage>();
  for (const n of news) {
    if (!n.trackStock) continue;
    const cur = need.get(n.variantId);
    if (cur) cur.requested += n.quantity;
    else need.set(n.variantId, { variantId: n.variantId, productName: n.productName, optionName: n.optionName, requested: n.quantity, available: Math.max(0, available.get(n.variantId) ?? 0) });
  }
  return [...need.values()].filter((s) => s.requested > s.available);
}

/** 금액 몫을 줄 금액 비율로 나눈다 (각 줄 금액을 넘지 않게, 남는 몫은 버린다) */
function spreadShare(total: number, lines: number[]) {
  const sum = lines.reduce((a, b) => a + b, 0);
  let left = Math.max(0, Math.min(total, sum));
  return lines.map((amt, k) => {
    const part = k === lines.length - 1 ? left : Math.min(left, sum > 0 ? Math.floor((Math.min(total, sum) * amt) / sum) : 0);
    const give = Math.min(part, amt);
    left -= give;
    return give;
  });
}

export async function submitExchange(admin: Admin, orderNo: string, input: ExchangeSubmit): Promise<ExchangeResult> {
  if (new Set(input.olds.map((o) => o.itemId)).size !== input.olds.length) throw badRequest("같은 주문 상품을 두 번 고를 수 없습니다.");
  let result: ExchangeResult;
  /** 재고 부족을 알고도 접수한 상품 (작업 기록용) */
  let overridden: ExchangeShortage[] = [];
  try {
    result = await db.transaction(async (tx) => {
      const order = await lockOrder(tx, { orderNo });
      // 같은 접수 키: 이미 접수했으면 그 결과를 그대로 돌려준다 (두 번 눌러도, 응답을 못 받아 다시 보내도 한 번만 접수)
      const [dup] = await tx
        .select({ id: orderExchanges.id, orderId: orderExchanges.orderId, diff: orderExchanges.diff })
        .from(orderExchanges)
        .where(eq(orderExchanges.requestKey, input.requestKey));
      if (dup) {
        if (dup.orderId !== order.id) throw conflict("ALREADY_SUBMITTED", "다른 주문에 쓴 접수 키입니다. 교환 처리 창을 새로고침한 뒤 다시 접수하세요.");
        return { diff: dup.diff, misu: order.misu, exchangeId: dup.id, duplicate: true };
      }
      const blocked = blockReason(order);
      if (blocked) throw conflict(CLOSED.includes(order.status) ? "ORDER_CLOSED" : "ORDER_PAY_ISSUE", blocked);
      // 재고 판정과 줄을 세운다 (교환 상품 줄은 넣는 순간 예약으로 잡힌다)
      await lockStock(tx);

      const items = await tx.select().from(orderItems).where(eq(orderItems.orderId, order.id)).orderBy(asc(orderItems.id)).for("update");
      const byId = new Map(items.map((i) => [i.id, i]));
      const olds = input.olds.map((o) => {
        const it = byId.get(o.itemId);
        if (!it) throw badRequest("이 주문의 상품이 아닙니다. 새로고침 후 다시 시도해 주세요.");
        if (!isExchangeable(it)) throw conflict("NOT_EXCHANGEABLE", `${it.productName}: 주문·입금·준비·배송·완료 상태의 상품만 교환할 수 있습니다.`);
        try {
          splitPlan(it.quantity, o.qty);
        } catch {
          throw badRequest(`${it.productName}: 교환수량은 1 ~ ${it.quantity}개 사이여야 합니다.`);
        }
        return { item: it, qty: o.qty };
      });

      // 교환 상품: 상품·옵션·금액을 DB 에서 다시 읽는다
      const variantIds = [...new Set([...input.news.map((n) => n.variantId), ...olds.map((o) => o.item.variantId)])];
      const productIds = [...new Set([...input.news.map((n) => n.productId), ...olds.map((o) => o.item.productId)])];
      const vs = await tx.select().from(productVariants).where(inArray(productVariants.id, variantIds));
      const ps = await tx.select().from(products).where(inArray(products.id, productIds));
      const pricer = await getPricer();
      const vById = new Map(vs.map((v) => [v.id, v]));
      const pById = new Map(ps.map((p) => [p.id, p]));
      const oldIds = new Set(olds.map((o) => o.item.id));
      const news = input.news.map((n) => {
        const v = vById.get(n.variantId);
        const p = pById.get(n.productId);
        if (!v || !p || v.productId !== p.id) throw badRequest("교환 상품의 옵션을 찾을 수 없습니다. 새로고침 후 다시 시도해 주세요.");
        const selling = pricer(p).price;
        if (n.fromItemId != null) {
          // 동일상품: 주문 당시 판매가 기준, 옵션 추가금 차이만
          if (!oldIds.has(n.fromItemId)) throw badRequest("동일상품 교환의 원래 상품이 교환할 상품에 없습니다.");
          const from = byId.get(n.fromItemId)!;
          if (from.productId !== p.id) throw badRequest(`${from.productName}: 동일상품 교환은 같은 상품의 옵션으로만 바꿀 수 있습니다.`);
          const oldV = vById.get(from.variantId);
          const kind = oldV?.kind ?? "option";
          if (v.kind !== kind) throw badRequest(`${from.productName}: 선택옵션은 선택옵션으로, 추가옵션은 추가옵션으로만 바꿀 수 있습니다.`);
          const same = v.id === from.variantId;
          if (!same && (!v.active || v.deletedAt)) throw badRequest(`${p.name} [${v.optionName}]: 사용 안 함 옵션은 고를 수 없습니다.`);
          const old = splitUnit(from.unitPrice, from.optionPrice, oldV ? { kind, listPrice: p.price, sellingPrice: selling, delta: oldV.priceDelta } : null);
          const u = sameProductUnitPrice({ oldUnit: from.unitPrice, oldBase: old.base, sameVariant: same, kind, listPrice: p.price, newDelta: v.priceDelta });
          return { p, v, quantity: n.quantity, unitPrice: u.unitPrice, optionPrice: kind === "supply" ? 0 : u.surcharge, same: true };
        }
        // 다른 상품: 지금 판매가 + 지금 옵션 추가금 (장바구니와 같은 계산)
        if (p.deletedAt) throw badRequest(`${p.name}: 휴지통에 있는 상품은 고를 수 없습니다.`);
        if (v.kind !== "option") throw badRequest(`${p.name}: 다른 상품 교환은 선택옵션만 고를 수 있습니다.`);
        if (!v.active || v.deletedAt) throw badRequest(`${p.name} [${v.optionName}]: 사용 안 함 옵션은 고를 수 없습니다.`);
        const unitPrice = variantUnitPrice("option", p.price, selling, v.priceDelta);
        return { p, v, quantity: n.quantity, unitPrice, optionPrice: unitPrice - selling, same: false };
      });

      const mode = news.every((n) => n.same) ? "same" : news.some((n) => n.same) ? "mixed" : "other";
      const discounts = await productDiscounts(tx, order.id);
      const returned = await returnedPoints(tx, order.id);
      const policy = { ...(await policyOf(order)), shippingCoupon: shippingCouponOf(order) };
      const before = await computeAmounts(tx, order);
      const quote = exchangeQuote({
        items: items.map((i) => ({ id: i.id, productId: i.productId, unitPrice: i.unitPrice, quantity: i.quantity, status: i.status, exchangeRole: i.exchangeRole, gradeDiscount: i.gradeDiscount, shippingType: i.shippingType, shippingExtra: i.shippingExtra })),
        order,
        policy,
        pointsReturnedRaw: returned,
        olds: olds.map((o) => ({ itemId: o.item.id, qty: o.qty })),
        news: news.map((n) => ({ unitPrice: n.unitPrice, quantity: n.quantity })),
        fee: input.fee,
        discounts,
      });

      // 교환 전 상품이 나갔던 운송장 (가장 최근 것). 상품에 운송장이 없는 주문은 주문의 운송장
      const wasSent = (i: (typeof items)[number]) => (SHIPPED_STATUSES as readonly string[]).includes(i.status);
      const trackOf = (i: (typeof items)[number]) =>
        !wasSent(i) ? null : i.trackingNo ? { carrier: i.carrier, trackingNo: i.trackingNo, at: i.shippedAt } : order.trackingNo ? { carrier: order.carrier, trackingNo: order.trackingNo, at: order.shippedAt } : null;
      const prev = olds
        .map((o) => trackOf(o.item))
        .filter((t) => t != null)
        .sort((a, b) => (b.at?.getTime() ?? 0) - (a.at?.getTime() ?? 0))[0];

      const [ex] = await tx
        .insert(orderExchanges)
        .values({
          orderId: order.id,
          requestKey: input.requestKey,
          mode,
          beforeAmount: quote.beforeAmount,
          afterAmount: quote.afterAmount,
          discountMoved: quote.discountMoved,
          discountLost: quote.discountLost,
          fee: quote.fee,
          diff: quote.diff,
          restock: false,
          prevCarrier: prev?.carrier ?? null,
          prevTrackingNo: prev?.trackingNo ?? null,
          memo: input.memo,
          adminId: admin.id,
        })
        .returning({ id: orderExchanges.id });

      // 교환 전 줄: 전부면 그 줄을, 일부면 나눈 줄을 교환 전으로. 나간 운송장·재고 차감 표시는 그 줄에 그대로 남긴다
      const oldRows: { id: number; stockUsed: boolean; item: (typeof items)[number]; qty: number }[] = [];
      /** 교환 전 줄에서 떼어 교환 상품으로 옮길 쿠폰 몫 */
      let couponShare = 0;
      for (const o of olds) {
        const plan = splitPlan(o.item.quantity, o.qty);
        const share = discountShare(o.item.couponDiscount, o.item.quantity, o.qty);
        couponShare += share;
        if (plan.whole) {
          await tx.update(orderItems).set({ status: "exchanged", exchangeRole: "old", exchangeId: ex.id, couponDiscount: 0 }).where(eq(orderItems.id, o.item.id));
          oldRows.push({ id: o.item.id, stockUsed: o.item.stockUsed, item: o.item, qty: o.qty });
        } else {
          await tx
            .update(orderItems)
            .set({ quantity: plan.keepQty, lineTotal: o.item.unitPrice * plan.keepQty, couponDiscount: o.item.couponDiscount - share })
            .where(eq(orderItems.id, o.item.id));
          const [row] = await tx
            .insert(orderItems)
            .values({
              orderId: order.id,
              productId: o.item.productId,
              variantId: o.item.variantId,
              productName: o.item.productName,
              optionName: o.item.optionName,
              unitPrice: o.item.unitPrice,
              gradeDiscount: o.item.gradeDiscount,
              optionPrice: o.item.optionPrice,
              // 배송비 방식은 원래 줄과 같게 남긴다. 개별 배송비는 원래 줄에 한 번만 (여기는 0)
              shippingType: o.item.shippingType,
              quantity: plan.moveQty,
              lineTotal: o.item.unitPrice * plan.moveQty,
              status: "exchanged",
              stockUsed: o.item.stockUsed,
              carrier: o.item.carrier,
              trackingNo: o.item.trackingNo,
              shippedAt: o.item.shippedAt,
              exchangeId: ex.id,
              exchangeRole: "old",
            })
            .returning({ id: orderItems.id });
          oldRows.push({ id: row.id, stockUsed: o.item.stockUsed, item: o.item, qty: o.qty });
        }
      }
      const restocked = restockTargets(oldRows, input.restock);
      if (restocked.length) await restoreStock(tx, restocked.map((r) => r.id));

      // 재고 확인: 교환 전 상품의 예약이 풀리고 돌아온 재고를 더한 지금의 가용재고로 따진다 (STOCK_LOCK 아래, 교환 상품 줄을 넣기 전)
      const short = exchangeShortages(
        news.map((n) => ({ variantId: n.v.id, productName: n.p.name, optionName: n.v.optionName, trackStock: n.v.trackStock, quantity: n.quantity })),
        await availableStock(tx, [...new Set(news.map((n) => n.v.id))]),
      );
      if (short.length && !input.allowShortage) {
        throw conflict(
          "STOCK_SHORT",
          `재고가 부족해 접수하지 않았습니다: ${short.map((s) => `${shortageName(s)} ${s.requested}개 (남은 재고 ${s.available}개)`).join(", ")}.`,
          { shortages: short },
        );
      }
      overridden = short;

      // 교환 상품 줄 (운송장 없이 들어간다 → 출고할 때 새 운송장을 받는다)
      const newStatus: ItemStatus = order.status === "pending_payment" ? "pending_payment" : "preparing";
      const shares = spreadShare(couponShare, news.map((n) => n.unitPrice * n.quantity));
      const newRows = await tx
        .insert(orderItems)
        .values(
          news.map((n, k) => ({
            orderId: order.id,
            productId: n.p.id,
            variantId: n.v.id,
            productName: n.p.name,
            optionName: n.v.optionName,
            unitPrice: n.unitPrice,
            optionPrice: n.optionPrice,
            quantity: n.quantity,
            lineTotal: n.unitPrice * n.quantity,
            status: newStatus,
            couponDiscount: shares[k],
            exchangeId: ex.id,
            exchangeRole: "new",
          })),
        )
        .returning({ id: orderItems.id });

      await tx.insert(orderExchangeItems).values([
        ...oldRows.map((r) => {
          const t = trackOf(r.item);
          return {
            exchangeId: ex.id,
            role: "old",
            orderItemId: r.id,
            productId: r.item.productId,
            variantId: r.item.variantId,
            productName: r.item.productName,
            optionName: r.item.optionName,
            unitPrice: r.item.unitPrice,
            quantity: r.qty,
            carrier: t?.carrier ?? null,
            trackingNo: t?.trackingNo ?? null,
          };
        }),
        ...news.map((n, k) => ({
          exchangeId: ex.id,
          role: "new",
          orderItemId: newRows[k].id,
          productId: n.p.id,
          variantId: n.v.id,
          productName: n.p.name,
          optionName: n.v.optionName,
          unitPrice: n.unitPrice,
          quantity: n.quantity,
          sameProduct: n.same,
        })),
      ]);
      if (restocked.length) await tx.update(orderExchanges).set({ restock: true }).where(eq(orderExchanges.id, ex.id));

      // 주문: 추가 배송비·배송비 기준, 상태 '준비'(결제 전·준비는 그대로)
      const toStatus: OrderStatus = BACK_TO_PREPARING.includes(order.status) ? "preparing" : order.status;
      // '입금' 주문이 '준비'가 되면 남은 입금 상품도 준비로 (입금 → 준비 처리와 같게)
      if (order.status === "paid") await tx.update(orderItems).set({ status: "preparing" }).where(and(eq(orderItems.orderId, order.id), eq(orderItems.status, "paid")));
      // 주문의 운송장 칸 = 남은 상품 중 가장 최근에 나간 운송장. 나간 상품이 더 없으면 비운다 (교환 상품은 새 운송장으로 보낸다).
      // 상품에 운송장이 없는 주문(주문의 운송장만 있는 주문)은 나간 상품이 남아 있으면 그대로 둔다
      const sentLeft = await tx
        .select({ carrier: orderItems.carrier, trackingNo: orderItems.trackingNo, shippedAt: orderItems.shippedAt })
        .from(orderItems)
        .where(and(eq(orderItems.orderId, order.id), inArray(orderItems.status, [...SHIPPED_STATUSES])))
        .orderBy(desc(orderItems.shippedAt), desc(orderItems.id));
      const lastSent = sentLeft.find((r) => r.trackingNo);
      const track =
        order.status === "pending_payment" || (sentLeft.length && !lastSent)
          ? {}
          : lastSent
            ? { carrier: lastSent.carrier, trackingNo: lastSent.trackingNo, shippedAt: lastSent.shippedAt }
            : { carrier: null, trackingNo: null, shippedAt: null };
      const updated = await tx
        .update(orders)
        .set({
          status: toStatus,
          extraFee: order.extraFee + quote.fee,
          exchangeAdjust: order.exchangeAdjust + quote.adjust,
          ...track,
        })
        .where(and(eq(orders.id, order.id), eq(orders.status, order.status)))
        .returning({ id: orders.id });
      if (!updated.length) throw conflict("ORDER_CHANGED", "다른 곳에서 주문 상태가 바뀌었습니다. 새로고침 후 다시 시도해 주세요.");

      const note = exchangeNote({
        at: new Date(),
        adminName: admin.name,
        mode,
        olds: oldRows.map((r) => ({ productName: r.item.productName, optionName: r.item.optionName, quantity: r.qty })),
        news: news.map((n) => ({ productName: n.p.name, optionName: n.v.optionName, quantity: n.quantity })),
        diff: quote.diff,
        fee: quote.fee,
        restocked: restocked.length > 0,
      });
      const shortNote = short.length ? ` · 재고 부족 확인 후 접수: ${short.map((s) => `${shortageName(s)} ${s.requested}개 (남은 재고 ${s.available}개)`).join(", ")}` : "";
      await recordStatus(tx, [{ orderId: order.id, from: order.status }], toStatus, { type: "admin", adminId: admin.id }, note + shortNote);

      // 미수금 다시 계산: 화면의 차액과 똑같이 바뀌었는지 확인 (다르면 전부 되돌린다)
      const fresh = await recalcOrder(tx, order.id);
      if (fresh.misu - before.misu !== quote.diff) {
        throw new AppError(500, "EXCHANGE_MISMATCH", `교환 차액 계산이 맞지 않아 접수하지 않았습니다 (예상 ${quote.diff}원, 실제 ${fresh.misu - before.misu}원).`);
      }
      return { diff: quote.diff, misu: fresh.misu, exchangeId: ex.id, duplicate: false };
    });
  } catch (e) {
    // 같은 키로 동시에 들어온 두 번째 요청 (주문 잠금 밖에서 겹친 경우)
    if (isUniqueViolation(e)) throw conflict("ALREADY_SUBMITTED", "이미 접수한 교환입니다. 주문 상세에서 교환 내역을 확인하세요.");
    throw e;
  }
  if (result.duplicate) return result;
  invalidateCatalog();
  await audit(admin.id, "order.exchange", `order:${orderNo}`, { exchangeId: result.exchangeId, ...input });
  // 재고 부족을 알고도 접수한 것은 따로 남긴다 (누가 어느 상품을 몇 개 모자란 채로 접수했는지)
  if (overridden.length) await audit(admin.id, "order.exchange.stock_override", `order:${orderNo}`, { exchangeId: result.exchangeId, shortages: overridden });
  return result;
}

/** 이 주문을 찾을 수 없으면 404 */
export async function assertOrder(orderNo: string) {
  const [o] = await db.select({ id: orders.id }).from(orders).where(eq(orders.orderNo, orderNo));
  if (!o) throw notFound("주문");
  return o as Pick<Order, "id">;
}
