// 관리자 주문: 단계별 화면 + 일괄 처리 + 주문 상세 + 주문상품 목록.
// 부분 출고(상품별 운송장)·취소 철회·옵션 변경은 각각 order-flow.ts · order-withdraw.ts · order-option.ts 의 규칙을 그대로 부른다.
import { and, asc, count, desc, eq, gt, gte, ilike, inArray, isNotNull, lt, ne, or, sql, sum, type SQL } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { adminStatusLabel, ALL_PAYMENT_METHODS, isCard, type ItemStatus, type OrderStatus } from "@/lib/shop-types";
import { invalidateCatalog } from "../catalog";
import { AppError, badRequest, conflict } from "../errors";
import { confirmCardPayment, hasCardAttempt, normalizePhone } from "../orders";
import {
  appendMemo,
  cancelUnpaid,
  changeItemStatus,
  completeOrder,
  completeShippedItems,
  computeAmounts,
  depositOrder,
  lockOrder,
  prepareOrder,
  saveReceipt,
  shipItems,
  shipOrder,
} from "../order-flow";
import { changeItemOption, OPTION_CHANGE_NOTE, optionChoices } from "../order-option";
import { planWithdraw, withdrawCancel } from "../order-withdraw";
import { hasProviderPayment, providerPaymentTotals, unrefundedOrphanAmount } from "../payments/service";
import { recordStatus } from "../records";
import { getSettings } from "../settings";
import { productThumbSql, productThumbUrl } from "../product-thumb";
import { availableSql } from "../stock";
import { audit, type Admin } from "./auth";
import { listOrderExchanges } from "./exchange";
import { itemSummarySql, visibleItemSql } from "../visible-items";
import type { OrderAction, OrderBulk } from "./validation";

const { orders, orderItems, payments, orderStatusHistory, adminLogs, adminUsers, productVariants, products } = schema;

export const ORDER_PAGE_SIZE = 50;

/** 단계별 화면 */
export const ORDER_TABS = [
  { key: "all", label: "전체" },
  { key: "wait", label: "입금전" },
  { key: "ready", label: "배송준비중" },
  { key: "shipping", label: "배송중" },
  { key: "done", label: "배송완료" },
  { key: "cancel", label: "취소·교환·반품·환불" },
] as const;
export type OrderTab = (typeof ORDER_TABS)[number]["key"];

const tabWhere = (tab: OrderTab): SQL | undefined => {
  switch (tab) {
    case "wait":
      return eq(orders.status, "pending_payment");
    case "ready":
      return inArray(orders.status, ["paid", "preparing"]);
    case "shipping":
      // 상품 일부만 나간 주문(주문은 입금·준비)도 배송중 관리에 보인다 (부분 출고). 같은 주문이 배송준비중에도 남는다
      return or(
        eq(orders.status, "shipped"),
        and(inArray(orders.status, ["paid", "preparing"]), sql`exists (select 1 from order_items x where x.order_id = ${orders.id} and x.status = 'shipped')`),
      );
    case "done":
      return eq(orders.status, "delivered");
    case "cancel":
      return or(
        inArray(orders.status, ["cancelled", "expired"]),
        gt(orders.cancelPrice, 0),
        gt(orders.refundPrice, 0),
        eq(orders.refundNeeded, true),
        isNotNull(orders.payIssue),
        sql`exists (select 1 from order_items x where x.order_id = ${orders.id} and x.status in ('exchanged','returned','soldout','cancelled'))`,
      );
    default:
      return undefined;
  }
};

export type OrderListOpts = {
  tab?: string;
  q?: string;
  /** 검색 대상 (ORDER_SEARCH_FIELDS). 비우면 모든 칸에서 찾는다 */
  field?: string;
  from?: string;
  to?: string;
  method?: string;
  page?: number;
  // ---- 주문 상세목록 조건 ----
  /** 주문상태 (ORDER_ST) */
  st?: string;
  /** "1" 이면 미수금 있는 주문만 */
  misu?: string;
  /** "1" 이면 취소금액 있는 주문만 */
  cancel?: string;
  /** "1" 이면 환불금액 있는 주문만 */
  refund?: string;
  /** "1" 이면 적립금 쓴 주문만 */
  point?: string;
  /** "1" 이면 쿠폰 쓴 주문만 */
  coupon?: string;
  sort?: string;
  dir?: string;
};

/** 주소(쿼리)로 주고받는 조건 이름. 화면·엑셀이 같이 쓴다 */
export const ORDER_LIST_KEYS = ["tab", "q", "field", "from", "to", "method", "st", "misu", "cancel", "refund", "point", "coupon", "sort", "dir"] as const;

export function readOrderListOpts(get: (key: string) => string | null | undefined): OrderListOpts {
  return Object.fromEntries(ORDER_LIST_KEYS.map((k) => [k, (get(k) ?? "").trim()])) as OrderListOpts;
}

/** 검색 대상. 고르지 않으면 모든 칸에서 찾는다 */
export const ORDER_SEARCH_FIELDS = [
  { key: "orderNo", label: "주문번호" },
  { key: "member", label: "아이디(이메일)" },
  { key: "orderer", label: "주문자명" },
  { key: "recipient", label: "수령자명" },
  { key: "ordererPhone", label: "주문자 휴대폰" },
  { key: "recipientPhone", label: "수령자 휴대폰" },
  { key: "tracking", label: "운송장번호" },
  { key: "depositor", label: "입금자명" },
  { key: "product", label: "상품명·브랜드" },
] as const;
export type OrderSearchField = (typeof ORDER_SEARCH_FIELDS)[number]["key"];

/** ilike 패턴에 넣을 값: 검색어의 %, _ 는 글자 그대로 찾는다 */
const like = (v: string) => `%${v.replace(/[\\%_]/g, "\\$&")}%`;

/** 운송장번호 검색: 주문의 운송장과 상품별(부분 출고) 운송장에서 찾는다. 하이픈은 무시한다 */
const trackingLike = (v: string) => {
  const p = like(v.replace(/[\s-]/g, ""));
  return or(
    sql`replace(coalesce(${orders.trackingNo}, ''), '-', '') ilike ${p}`,
    sql`exists (select 1 from order_items x where x.order_id = ${orders.id} and replace(coalesce(x.tracking_no, ''), '-', '') ilike ${p})`,
  );
};

/** 상품 검색에서 따로 보는 낱말 수 (그 뒤의 낱말은 버린다) */
const PRODUCT_WORDS = 5;

/**
 * 상품 검색: 검색어를 띄어쓰기로 나눈 낱말(최대 5개)이 모두, 주문에 담긴 한 상품의
 * 주문 당시 이름·지금 상품 이름·상품코드·브랜드(달리 부르는 말 포함) 중 어딘가에 들어 있으면 찾는다.
 * 낱말마다 맞는 칸은 달라도 된다 ("브랜드 상품명" 처럼 섞어 넣어도 된다). 이름 안의 띄어쓰기는 무시한다.
 */
const productLike = (v: string) => {
  const words = v.split(/\s+/).filter(Boolean).slice(0, PRODUCT_WORDS);
  if (!words.length) return undefined;
  const each = words.map((w) => {
    const p = like(w);
    return sql`(replace(si.product_name, ' ', '') ilike ${p} or replace(coalesce(sp.name, ''), ' ', '') ilike ${p} or replace(coalesce(sp.code, ''), ' ', '') ilike ${p} or replace(coalesce(sp.brand, ''), ' ', '') ilike ${p} or replace(coalesce(sp.brand_keywords, ''), ' ', '') ilike ${p})`;
  });
  return sql`exists (select 1 from order_items si left join products sp on sp.id = si.product_id where si.order_id = ${orders.id} and ${sql.join(each, sql` and `)})`;
};

/** 주문 상세목록의 주문상태 고르기 */
export const ORDER_ST = [
  { key: "pending_payment", label: "주문" },
  { key: "paid", label: "입금" },
  { key: "preparing", label: "준비" },
  { key: "shipped", label: "배송" },
  { key: "delivered", label: "완료" },
  { key: "cancel_all", label: "전체취소" },
  { key: "cancel_part", label: "부분취소" },
] as const;

const ACTIVE: OrderStatus[] = ["pending_payment", "paid", "preparing", "shipped", "delivered"];

const stWhere = (st: string | undefined): SQL | undefined => {
  switch (st) {
    case "cancel_all":
      return inArray(orders.status, ["cancelled", "expired"]);
    case "cancel_part":
      return and(inArray(orders.status, ACTIVE), gt(orders.cancelPrice, 0));
    default:
      return (ACTIVE as string[]).includes(st ?? "") ? eq(orders.status, st as OrderStatus) : undefined;
  }
};

/** 정렬할 수 있는 칸 (주문 상세목록의 머리글) */
const ORDER_SORTS = {
  created: orders.createdAt,
  total: orders.total,
  receipt: orders.receiptPrice,
  cancel: orders.cancelPrice,
  misu: orders.misu,
  paid: orders.paidAt,
  shipped: orders.shippedAt,
} as const;
export type OrderSort = keyof typeof ORDER_SORTS;

/** 정렬을 고르지 않았으면 입금 건은 입금일시, 배송 건은 배송일시 최근 순 */
export function orderListSort(opts: OrderListOpts) {
  const key: OrderSort =
    opts.sort && opts.sort in ORDER_SORTS ? (opts.sort as OrderSort) : opts.st === "paid" ? "paid" : opts.st === "shipped" ? "shipped" : "created";
  const dir = opts.dir === "asc" ? ("asc" as const) : ("desc" as const);
  const col = ORDER_SORTS[key];
  return { key, dir, by: [dir === "asc" ? asc(col) : desc(col), desc(orders.id)] };
}

const kstStart = (d: string) => new Date(`${d}T00:00:00+09:00`);

/** 목록·엑셀 공용 조건 */
export function orderListWhere(opts: OrderListOpts) {
  const tab = (ORDER_TABS.some((t) => t.key === opts.tab) ? opts.tab : "all") as OrderTab;
  const where: SQL[] = [];
  const tw = tabWhere(tab);
  if (tw) where.push(tw);
  const q = opts.q?.trim();
  if (q) {
    // 검색어 정리: 전화·주문번호는 숫자만, 이름·아이디는 띄어쓰기 무시
    const digits = normalizePhone(q);
    const noSpace = q.replace(/\s+/g, "");
    // 회원 아이디(이메일·닉네임) 일부만 넣어도 찾는다. 탈퇴 회원은 뺀다
    const member = sql`exists (select 1 from customers mc where mc.id = orders.customer_id and mc.withdrawn_at is null and (mc.email ilike ${like(noSpace)} or mc.nickname ilike ${like(noSpace)}))`;
    // 검색 대상을 골랐으면 그 칸에서만 찾는다 (주문이 많을 때 통합검색의 엉뚱한 결과를 줄인다)
    const one: Record<OrderSearchField, SQL | undefined> = {
      // 하이픈은 있든 없든 같게 본다 (숫자만 뽑아 비교하면 날짜가 같은 주문이 전부 걸린다)
      orderNo: sql`replace(${orders.orderNo}, '-', '') ilike ${like(q.replace(/[\s-]/g, ""))}`,
      member,
      orderer: sql`replace(${orders.ordererName}, ' ', '') ilike ${like(noSpace)}`,
      recipient: sql`replace(${orders.recipientName}, ' ', '') ilike ${like(noSpace)}`,
      ordererPhone: ilike(orders.ordererPhone, like(digits || q)),
      recipientPhone: ilike(orders.recipientPhone, like(digits || q)),
      tracking: trackingLike(q),
      depositor: sql`replace(coalesce(${orders.depositorName}, ''), ' ', '') ilike ${like(noSpace)}`,
      product: productLike(q),
    };
    const picked = ORDER_SEARCH_FIELDS.some((f) => f.key === opts.field) ? one[opts.field as OrderSearchField] : undefined;
    if (picked) where.push(picked);
    else
      where.push(
        or(
          ilike(orders.orderNo, like(q)),
          digits.length >= 6 ? sql`replace(${orders.orderNo}, '-', '') ilike ${like(digits)}` : undefined,
          one.orderer,
          one.recipient,
          one.depositor,
          digits.length >= 4 ? ilike(orders.ordererPhone, like(digits)) : undefined,
          digits.length >= 4 ? ilike(orders.recipientPhone, like(digits)) : undefined,
          digits.length >= 6 ? trackingLike(digits) : undefined,
          noSpace.length >= 2 ? member : undefined,
          noSpace.length >= 2 ? one.product : undefined,
        )!,
      );
  }
  if (opts.from && /^\d{4}-\d{2}-\d{2}$/.test(opts.from)) where.push(gte(orders.createdAt, kstStart(opts.from)));
  if (opts.to && /^\d{4}-\d{2}-\d{2}$/.test(opts.to)) where.push(lt(orders.createdAt, new Date(kstStart(opts.to).getTime() + 86_400_000)));
  if (opts.method && (ALL_PAYMENT_METHODS as readonly string[]).includes(opts.method)) where.push(eq(orders.paymentMethod, opts.method));
  const sw = stWhere(opts.st);
  if (sw) where.push(sw);
  if (opts.misu === "1") where.push(ne(orders.misu, 0));
  if (opts.cancel === "1") where.push(ne(orders.cancelPrice, 0));
  if (opts.refund === "1") where.push(ne(orders.refundPrice, 0));
  if (opts.point === "1") where.push(ne(orders.pointsUsed, 0));
  if (opts.coupon === "1") where.push(gt(orders.couponDiscount, 0));
  return { tab, cond: where.length ? and(...where) : undefined };
}

/**
 * 목록 한 줄에 같이 보여 주는 주문상품.
 * carrier·trackingNo·shippedAt 은 상품별 운송장 (부분 출고). 주문 전체가 한 번에 나갔어도 상품마다 적힌다.
 * shippedAt 은 json 으로 묶여 오므로 문자열(ISO)이다
 */
export type OrderRowItem = {
  id: number;
  name: string;
  option: string;
  qty: number;
  status: string;
  image: string | null;
  carrier: string | null;
  trackingNo: string | null;
  shippedAt: string | null;
  /** new = 교환 처리 창으로 들어온 교환 상품 (교환 전 줄은 목록에 내려보내지 않는다) */
  role: "old" | "new" | null;
};

export async function listAdminOrders(opts: OrderListOpts) {
  const { tab, cond } = orderListWhere(opts);
  const sort = orderListSort(opts);
  const page = Math.max(1, opts.page ?? 1);

  const [rows, [{ total, sumTotal, sumReceipt, sumMisu, sumCancel, sumCoupon }]] = await Promise.all([
    db
      .select({
        id: orders.id,
        orderNo: orders.orderNo,
        status: orders.status,
        customerId: orders.customerId,
        // 회원 아이디 (비회원 주문은 null)
        memberLabel: sql<string | null>`(
          select case when mc.withdrawn_at is not null then '탈퇴 회원' else coalesce(mc.email, mc.nickname, '회원 #' || mc.id) end
          from customers mc where mc.id = orders.customer_id
        )`,
        // 이 회원의 누적 주문 수 (비회원은 0)
        orderCount: sql<number>`(
          case when orders.customer_id is null then 0
          else (select count(*)::int from orders o2 where o2.customer_id = orders.customer_id) end
        )`,
        ordererName: orders.ordererName,
        ordererPhone: orders.ordererPhone,
        recipientName: orders.recipientName,
        recipientPhone: orders.recipientPhone,
        zipcode: orders.zipcode,
        address1: orders.address1,
        address2: orders.address2,
        deliveryMemo: orders.deliveryMemo,
        customsCode: orders.customsCode,
        paymentMethod: orders.paymentMethod,
        depositorName: orders.depositorName,
        bankAccount: orders.bankAccount,
        total: orders.total,
        couponDiscount: orders.couponDiscount,
        pointsUsed: orders.pointsUsed,
        receiptPrice: orders.receiptPrice,
        cancelPrice: orders.cancelPrice,
        refundPrice: orders.refundPrice,
        misu: orders.misu,
        refundNeeded: orders.refundNeeded,
        payIssue: orders.payIssue,
        carrier: orders.carrier,
        trackingNo: orders.trackingNo,
        createdAt: orders.createdAt,
        paidAt: orders.paidAt,
        shippedAt: orders.shippedAt,
        expiresAt: orders.expiresAt,
        itemSummary: itemSummarySql(),
        // 교환 전 줄은 수량 합계에서도 뺀다 (화면에 보이는 줄과 같은 조건)
        itemCount: sql<number>`(select coalesce(sum(ci.quantity), 0)::int from order_items ci where ci.order_id = orders.id and ${visibleItemSql("ci")})`,
        // 주문상품 (상품명·옵션·수량·상품별 상태·대표 사진·상품별 운송장). 모든 목록에서 교환 전 줄은 숨긴다 — 내용은 주문 상세의 교환 내역에
        items: sql<OrderRowItem[]>`(
          select coalesce(
            json_agg(json_build_object(
              'id', oi.id, 'name', oi.product_name, 'option', oi.option_name, 'qty', oi.quantity, 'status', oi.status, 'image', ${productThumbSql("op")},
              'carrier', oi.carrier, 'trackingNo', oi.tracking_no, 'shippedAt', oi.shipped_at, 'role', oi.exchange_role
            ) order by oi.id),
            '[]'::json
          )
          from order_items oi left join products op on op.id = oi.product_id
          where oi.order_id = orders.id and ${visibleItemSql("oi")}
        )`,
        /** 고객·관리자가 옵션을 바꾼 적이 있는 주문 (출고 전에 알아볼 수 있게) */
        optionChanged: sql<boolean>`exists (select 1 from order_status_history h where h.order_id = orders.id and h.note like ${OPTION_CHANGE_NOTE + "%"})`,
      })
      .from(orders)
      .where(cond)
      .orderBy(...sort.by)
      .limit(ORDER_PAGE_SIZE)
      .offset((page - 1) * ORDER_PAGE_SIZE),
    db
      .select({
        total: count(),
        sumTotal: sum(orders.total),
        sumReceipt: sum(orders.receiptPrice),
        sumMisu: sum(orders.misu),
        sumCancel: sum(orders.cancelPrice),
        sumCoupon: sum(orders.couponDiscount),
      })
      .from(orders)
      .where(cond),
  ]);
  return {
    tab,
    sort: { key: sort.key, dir: sort.dir },
    rows,
    total,
    sums: {
      total: Number(sumTotal ?? 0),
      receipt: Number(sumReceipt ?? 0),
      misu: Number(sumMisu ?? 0),
      cancel: Number(sumCancel ?? 0),
      coupon: Number(sumCoupon ?? 0),
    },
    page,
    pages: Math.max(1, Math.ceil(total / ORDER_PAGE_SIZE)),
  };
}

export type AdminOrderRow = Awaited<ReturnType<typeof listAdminOrders>>["rows"][number];

/** 탭별 건수 */
export async function orderTabCounts() {
  const entries = await Promise.all(
    ORDER_TABS.map(async (t) => {
      const [r] = await db.select({ n: count() }).from(orders).where(tabWhere(t.key));
      return [t.key, r.n] as const;
    }),
  );
  return Object.fromEntries(entries) as Record<OrderTab, number>;
}

export async function getAdminOrder(orderNo: string) {
  const [order] = await db.select().from(orders).where(eq(orders.orderNo, orderNo));
  if (!order) return null;
  const [items, pays, logs, history, amounts, exchanges] = await Promise.all([
    db
      .select({
        id: orderItems.id,
        productId: orderItems.productId,
        variantId: orderItems.variantId,
        productName: orderItems.productName,
        optionName: orderItems.optionName,
        unitPrice: orderItems.unitPrice,
        quantity: orderItems.quantity,
        status: orderItems.status,
        stockUsed: orderItems.stockUsed,
        carrier: orderItems.carrier,
        trackingNo: orderItems.trackingNo,
        shippedAt: orderItems.shippedAt,
        exchangeRole: orderItems.exchangeRole,
        stock: productVariants.stock,
        trackStock: productVariants.trackStock,
        available: availableSql(),
      })
      .from(orderItems)
      .leftJoin(productVariants, eq(productVariants.id, orderItems.variantId))
      .where(eq(orderItems.orderId, order.id))
      .orderBy(asc(orderItems.id)),
    db
      .select({ id: payments.id, provider: payments.provider, method: payments.method, amount: payments.amount, status: payments.status, approvedAt: payments.approvedAt })
      .from(payments)
      .where(eq(payments.orderId, order.id))
      .orderBy(desc(payments.createdAt)),
    db
      .select({ action: adminLogs.action, detail: adminLogs.detail, createdAt: adminLogs.createdAt, adminName: adminUsers.name })
      .from(adminLogs)
      .leftJoin(adminUsers, eq(adminUsers.id, adminLogs.adminId))
      .where(eq(adminLogs.target, `order:${orderNo}`))
      .orderBy(desc(adminLogs.createdAt)),
    db
      .select({
        from: orderStatusHistory.fromStatus,
        to: orderStatusHistory.toStatus,
        actor: orderStatusHistory.actor,
        note: orderStatusHistory.note,
        createdAt: orderStatusHistory.createdAt,
        adminName: adminUsers.name,
      })
      .from(orderStatusHistory)
      .leftJoin(adminUsers, eq(adminUsers.id, orderStatusHistory.adminId))
      .where(eq(orderStatusHistory.orderId, order.id))
      .orderBy(asc(orderStatusHistory.createdAt), asc(orderStatusHistory.id)),
    computeAmounts(db, order),
    listOrderExchanges(order.id),
  ]);
  return { ...order, items, payments: pays, history, logs, amounts, exchanges };
}

export type AdminOrder = NonNullable<Awaited<ReturnType<typeof getAdminOrder>>>;

const adminActor = (admin: Admin) => ({ type: "admin" as const, adminId: admin.id });

/** 승인됐지만 주문에 반영하지 못한 결제가 아직 환불되지 않았으면 '환불 완료'로 정리하지 못하게 한다 (결제만 남고 주문이 닫히지 않게) */
async function assertOrphanRefunded(tx: Parameters<typeof hasProviderPayment>[0], orderId: number) {
  const left = await unrefundedOrphanAmount(tx, orderId);
  if (left > 0) {
    throw conflict("REFUND_FIRST", `아직 취소하지 않은 결제가 ${left.toLocaleString()}원 있습니다. 결제상세의 '환불'에서 먼저 결제를 취소해 주세요.`);
  }
}

/** 주문 상세에서 하는 일 */
export async function applyOrderAction(admin: Admin, orderNo: string, a: OrderAction) {
  await db.transaction(async (tx) => {
    const order = await lockOrder(tx, { orderNo });
    switch (a.action) {
      case "items": {
        const quantities = a.quantities ? Object.fromEntries(Object.entries(a.quantities).map(([k, v]) => [Number(k), v])) : undefined;
        await changeItemStatus(tx, order, { itemIds: a.itemIds, to: a.to, quantities, shipment: a.to === "shipped" ? a.shipment : undefined }, adminActor(admin));
        break;
      }
      case "receipt":
        // 환불 금액 확정은 메뉴 권한과 상관없이 대표만 한다 (admin-permissions.ts). 직원은 환불액을 그대로 둔 채로만 저장할 수 있다
        if (admin.role !== "owner" && a.refundPrice !== order.refundPrice) {
          throw new AppError(403, "OWNER_ONLY", "환불액은 대표 관리자만 바꿀 수 있습니다.");
        }
        // 결제사로 받은 결제의 환불은 숫자를 고쳐 적지 않는다. 주문 상세의 '환불'이 결제사에 취소를 요청하고 환불액을 맞춘다
        if (a.refundPrice !== order.refundPrice && (await hasProviderPayment(tx, order.id))) {
          // 카드와 직접 받은 돈(무통장)이 섞인 주문(추가 결제 등): 직접 받은 금액만큼은 환불액을 손으로 적을 수 있다.
          // 결제사로 환불한 금액보다 적게, 또는 직접 받은 금액보다 많이 적을 수는 없다
          const pg = await providerPaymentTotals(tx, order.id);
          const direct = Math.max(0, a.receiptPrice - pg.received);
          if (direct === 0) {
            throw badRequest("결제사로 결제한 주문의 환불액은 직접 고치지 않습니다. 결제상세의 '환불'에서 결제를 취소하면 환불액이 함께 바뀝니다.");
          }
          if (a.refundPrice < pg.refunded || a.refundPrice > pg.refunded + direct) {
            throw badRequest(
              `환불액은 ${pg.refunded.toLocaleString()}원(결제사로 환불한 금액)부터 ${(pg.refunded + direct).toLocaleString()}원(직접 받은 ${direct.toLocaleString()}원을 모두 돌려준 경우)까지 적을 수 있습니다. 결제사로 받은 결제는 결제상세의 '환불'에서 취소해 주세요.`,
            );
          }
        }
        await saveReceipt(tx, order, a, adminActor(admin));
        break;
      case "memo":
        await tx.update(orders).set({ adminMemo: a.memo }).where(eq(orders.id, order.id));
        break;
      case "address":
        await tx
          .update(orders)
          .set({
            ordererName: a.ordererName,
            ordererPhone: normalizePhone(a.ordererPhone),
            ordererEmail: a.ordererEmail || null,
            recipientName: a.recipientName,
            recipientPhone: normalizePhone(a.recipientPhone),
            zipcode: a.zipcode,
            address1: a.address1,
            address2: a.address2,
            deliveryMemo: a.deliveryMemo,
            customsCode: a.customsCode,
          })
          .where(eq(orders.id, order.id));
        break;
      case "refund_done": {
        if (!order.refundNeeded) throw badRequest("환불 필요 표시가 없는 주문입니다.");
        await assertOrphanRefunded(tx, order.id);
        // 결제 대기로 남겨 두면 결제 조회가 계속 '결제됨'이라고 할 때 다시 입금 처리될 수 있다. 환불을 마친 주문은 여기서 취소까지 한다
        if (order.status === "pending_payment") await cancelUnpaid(tx, order, adminActor(admin), "재고 부족 — 카드 결제 취소(환불) 완료");
        const now = await lockOrder(tx, { id: order.id });
        await tx
          .update(orders)
          .set({
            refundNeeded: false,
            cardAttempts: { ...(now.cardAttempts ?? {}), closed: true },
            adminMemo: appendMemo(now.adminMemo, `[환불확인 완료] ${admin.name}`),
          })
          .where(eq(orders.id, order.id));
        await recordStatus(tx, [{ orderId: order.id, from: now.status }], now.status, adminActor(admin), "환불 필요 표시 해제");
        break;
      }
      case "pay_issue": {
        if (!order.payIssue) throw badRequest("결제 확인 필요 표시가 없는 주문입니다.");
        if (a.resolve === "deposit") {
          // 관리자가 결제사 화면에서 금액을 확인했다: 입금 처리 (표시는 입금 처리에서 지워진다)
          const o = await depositOrder(tx, order, adminActor(admin), "결제 확인 후 입금 처리");
          await tx
            .update(orders)
            .set({ adminMemo: appendMemo(o.adminMemo, `[결제 확인 완료 — 입금 처리] ${admin.name}`) })
            .where(eq(orders.id, order.id));
          break;
        }
        await assertOrphanRefunded(tx, order.id);
        if (a.resolve === "cancel") {
          if (order.status !== "pending_payment") throw conflict("NOT_PENDING", "입금 전 주문만 취소할 수 있습니다.");
          await cancelUnpaid(tx, order, adminActor(admin), "결제 확인 후 취소 (결제사에서 결제 취소)");
        } else if (order.status === "pending_payment") {
          throw conflict("STILL_PENDING", "입금 전 주문은 '입금 처리' 또는 '주문 취소'로 정리하세요.");
        }
        const now = await lockOrder(tx, { id: order.id });
        await tx
          .update(orders)
          .set({
            payIssue: null,
            // 정리를 끝낸 주문은 결제 조회 결과를 더 보지 않는다 (결제 취소 뒤에도 '결제됨'으로 나올 수 있다)
            cardAttempts: { ...(now.cardAttempts ?? {}), closed: true },
            adminMemo: appendMemo(now.adminMemo, `[결제 확인 완료 — ${a.resolve === "cancel" ? "주문 취소" : "표시 해제"}] ${admin.name}`),
          })
          .where(eq(orders.id, order.id));
        await recordStatus(tx, [{ orderId: order.id, from: now.status }], now.status, adminActor(admin), "결제 확인 필요 표시 해제");
        break;
      }
    }
  });
  if (a.action === "items" || a.action === "receipt" || a.action === "refund_done" || a.action === "pay_issue") invalidateCatalog();
  await audit(admin.id, `order.${a.action}`, `order:${orderNo}`, a.action === "memo" ? undefined : a);
}

/** 취소 철회 미리보기: 무엇이 되돌아가는지, 막히면 왜인지, 알고 눌러야 할 것(warnings) (확인창용). 없는 주문이면 null */
export async function previewCancelWithdraw(orderNo: string) {
  const [order] = await db.select().from(orders).where(eq(orders.orderNo, orderNo));
  if (!order) return null;
  return planWithdraw(db, order);
}

/** 취소된 주문을 취소 직전 상태로 되돌린다 (재고 재예약·재차감, 적립금·쿠폰 다시 사용, 입금 전이면 기한 새로) */
export async function withdrawOrderCancel(admin: Admin, orderNo: string) {
  // 설정은 트랜잭션 밖에서 읽는다
  const { pay } = await getSettings();
  const plan = await db.transaction(async (tx) => withdrawCancel(tx, await lockOrder(tx, { orderNo }), adminActor(admin), admin.name, pay.bankDeadlineHours));
  invalidateCatalog();
  await audit(admin.id, "order.cancel_withdraw", `order:${orderNo}`, {
    to: plan.toStatus,
    exact: plan.exact,
    items: plan.items.map((i) => ({ id: i.id, to: i.to })),
    points: plan.points,
    coupons: plan.coupons.map((c) => c.id),
    expiresAt: plan.expiresAt,
  });
  return plan;
}

/** 옵션 변경: 이 상품을 어떤 옵션으로 바꿀 수 있는지. 없는 주문이면 null */
export async function previewOrderItemOption(orderNo: string, itemId: number) {
  const [order] = await db.select().from(orders).where(eq(orders.orderNo, orderNo));
  if (!order) return null;
  return optionChoices(db, order, itemId, true);
}

/** 옵션 변경 (배송 전). 가격이 다른 옵션이면 미수금이 다시 계산된다 */
export async function changeOrderItemOption(admin: Admin, orderNo: string, input: { itemId: number; fromVariantId: number; toVariantId: number }) {
  const r = await db.transaction(async (tx) => changeItemOption(tx, await lockOrder(tx, { orderNo }), input, adminActor(admin), admin.name));
  invalidateCatalog();
  await audit(admin.id, "order.option_change", `order:${orderNo}`, { ...input, priceDiff: r.priceDiff, line: r.line });
  return r;
}

/** 일괄 처리에서 바꿀 수 있는 '지금 상태' */
const BULK_FROM: Record<OrderBulk["to"], OrderStatus[]> = {
  cancelled: ["pending_payment"],
  paid: ["pending_payment"],
  preparing: ["paid"],
  shipped: ["paid", "preparing"],
  // 입금·준비: 부분 출고 주문에서 이미 나간 상품만 완료
  delivered: ["shipped", "paid", "preparing"],
};

/**
 * 입금전 주문을 취소하기 직전에 카드 결제 여부를 한 번 더 묻는다 (방금 결제된 주문을 취소하지 않게).
 * 결제됐으면 입금 처리(또는 환불 필요·결제 확인 필요 표시)가 되고 취소는 하지 않는다.
 * 이미 표시가 붙은 주문은 관리자가 알고 취소하는 것이므로 묻지 않는다. 결제 조회가 응답하지 않으면 취소는 그대로 진행한다.
 */
async function assertNotJustPaid(orderNo: string) {
  const [o] = await db.select().from(orders).where(eq(orders.orderNo, orderNo));
  if (!o || o.status !== "pending_payment" || o.refundNeeded || o.payIssue) return;
  if (!isCard(o.paymentMethod) && !hasCardAttempt(o.cardAttempts)) return;
  const state = await confirmCardPayment(orderNo).catch(() => "unknown" as const);
  if (state === "paid") throw conflict("JUST_PAID", "방금 카드 결제가 확인되어 입금 처리했습니다. 취소하지 않았습니다.");
  if (state === "short") throw conflict("JUST_PAID", "카드 결제가 확인됐지만 재고가 없습니다. '환불 필요'로 표시했습니다. 주문 상세에서 처리하세요.");
  if (state === "review") throw conflict("JUST_PAID", "카드 결제가 확인됐습니다. '결제 확인 필요'로 표시했습니다. 주문 상세에서 처리하세요.");
}

/**
 * 주문 여러 건을 다음 단계로. 한 건씩 따로 처리해 하나가 실패해도 나머지는 진행한다.
 * 반환: 처리된 주문 수와 실패 사유
 */
export async function bulkOrderAction(admin: Admin, input: OrderBulk) {
  const done: string[] = [];
  const failed: { orderNo: string; message: string }[] = [];
  const actor = adminActor(admin);
  for (const orderNo of [...new Set(input.orderNos)]) {
    try {
      if (input.to === "cancelled") await assertNotJustPaid(orderNo);
      await db.transaction(async (tx) => {
        let o = await lockOrder(tx, { orderNo });
        if (!BULK_FROM[input.to].includes(o.status)) {
          throw conflict("SKIP", `지금 상태(${adminStatusLabel[o.status as ItemStatus] ?? o.status})에서는 ${adminStatusLabel[input.to]}(으)로 바꿀 수 없습니다.`);
        }
        switch (input.to) {
          case "cancelled":
            await cancelUnpaid(tx, o, actor, "관리자 취소 (입금전)");
            break;
          case "paid":
            o = await depositOrder(tx, o, actor, input.thenPrepare ? "즉시 입금" : "입금 처리");
            if (input.thenPrepare) await prepareOrder(tx, o, actor);
            break;
          case "preparing":
            await prepareOrder(tx, o, actor);
            break;
          case "shipped": {
            const s = input.shipments?.[orderNo];
            if (!s) throw badRequest("택배사와 운송장번호를 입력하세요.");
            // 상품을 골랐으면 그 상품만 출고 (남은 상품을 전부 골랐으면 주문 전체 출고와 같다)
            if (s.itemIds?.length) await shipItems(tx, o, s.itemIds, s, actor);
            else await shipOrder(tx, o, s, actor);
            break;
          }
          case "delivered":
            // 주문이 아직 입금·준비면 부분 출고 주문이다: 이미 나간 상품만 완료
            if (o.status === "shipped") await completeOrder(tx, o, actor);
            else await completeShippedItems(tx, o, actor);
            break;
        }
      });
      done.push(orderNo);
    } catch (e) {
      failed.push({ orderNo, message: e instanceof Error ? e.message : "처리 실패" });
    }
  }
  if (done.length) {
    invalidateCatalog();
    await audit(admin.id, `order.bulk.${input.to}`, "orders", { orderNos: done, thenPrepare: input.thenPrepare });
  }
  return { done: done.length, failed };
}

/** 대시보드 숫자 */
export async function dashboardStats() {
  // 오늘 매출은 매출현황과 같은 계산을 쓴다 (stats.ts dashboardWidgets 의 today)
  const [counts, [low], [refundNeeded], [payIssue]] = await Promise.all([
    orderTabCounts(),
    db
      .select({ n: count() })
      .from(productVariants)
      .innerJoin(products, eq(products.id, productVariants.productId))
      .where(and(eq(productVariants.active, true), eq(productVariants.trackStock, true), eq(products.status, "active"), sql`${availableSql()} <= ${productVariants.notifyQty}`)),
    db.select({ n: count() }).from(orders).where(eq(orders.refundNeeded, true)),
    db.select({ n: count() }).from(orders).where(isNotNull(orders.payIssue)),
  ]);
  return {
    counts,
    lowStockOptions: low.n,
    refundNeeded: refundNeeded.n,
    payIssue: payIssue.n,
  };
}

// ---------------------------------------------------------------- 주문상품 목록 (상품 한 줄당 한 행)

export type OrderItemListOpts = OrderListOpts & {
  /** 상품 상태 (ITEM_STATUSES) */
  itemStatus?: string;
  /** 상품명·옵션명·상품코드 */
  product?: string;
};

/** 주문 상품을 한 줄씩. 주문 조건(검색어·검색 대상·기간·결제수단)에 상품 상태·상품명 조건을 더한다 */
export async function listOrderItems(opts: OrderItemListOpts) {
  const { cond } = orderListWhere({ ...opts, tab: "all" });
  const itemStatus = (schema.ITEM_STATUSES as readonly string[]).includes(opts.itemStatus ?? "") ? opts.itemStatus! : "";
  const product = opts.product?.trim() ?? "";
  const where = and(
    cond,
    itemStatus ? eq(orderItems.status, itemStatus) : undefined,
    // 교환 전 줄은 숨긴다 (돌려받은 상품). 상태 '교환'을 골라 찾을 때만 보인다
    itemStatus === "exchanged" ? undefined : visibleItemSql("order_items"),
    product ? or(ilike(orderItems.productName, like(product)), ilike(orderItems.optionName, like(product)), ilike(products.code, like(product))) : undefined,
  );
  const page = Math.max(1, opts.page ?? 1);
  const [rows, [agg]] = await Promise.all([
    db
      .select({
        id: orderItems.id,
        orderNo: orders.orderNo,
        createdAt: orders.createdAt,
        ordererName: orders.ordererName,
        recipientName: orders.recipientName,
        paymentMethod: orders.paymentMethod,
        orderStatus: orders.status,
        productId: orderItems.productId,
        productName: orderItems.productName,
        optionName: orderItems.optionName,
        code: products.code,
        imageUrl: productThumbUrl,
        unitPrice: orderItems.unitPrice,
        quantity: orderItems.quantity,
        lineTotal: orderItems.lineTotal,
        status: orderItems.status,
        exchangeRole: orderItems.exchangeRole,
        // 상품별 운송장. 없는 배송·완료 상품(예전 주문)은 주문의 운송장
        carrier: sql<string | null>`case when ${orderItems.trackingNo} is not null then ${orderItems.carrier} when ${orderItems.status} in ('shipped','delivered') then ${orders.carrier} end`,
        trackingNo: sql<string | null>`case when ${orderItems.trackingNo} is not null then ${orderItems.trackingNo} when ${orderItems.status} in ('shipped','delivered') then ${orders.trackingNo} end`,
        shippedAt: sql<Date | null>`case when ${orderItems.trackingNo} is not null then ${orderItems.shippedAt} when ${orderItems.status} in ('shipped','delivered') then ${orders.shippedAt} end`.mapWith(
          (v) => (v == null ? null : new Date(v as string)),
        ),
      })
      .from(orderItems)
      .innerJoin(orders, eq(orders.id, orderItems.orderId))
      .leftJoin(products, eq(products.id, orderItems.productId))
      .where(where)
      .orderBy(desc(orders.createdAt), asc(orderItems.id))
      .limit(ORDER_PAGE_SIZE)
      .offset((page - 1) * ORDER_PAGE_SIZE),
    db
      .select({ total: count(), qty: sum(orderItems.quantity), amount: sum(sql<number>`${orderItems.unitPrice} * ${orderItems.quantity}`) })
      .from(orderItems)
      .innerJoin(orders, eq(orders.id, orderItems.orderId))
      .leftJoin(products, eq(products.id, orderItems.productId))
      .where(where),
  ]);
  return {
    rows,
    itemStatus,
    page,
    total: agg.total,
    pages: Math.max(1, Math.ceil(agg.total / ORDER_PAGE_SIZE)),
    sums: { qty: Number(agg.qty ?? 0), amount: Number(agg.amount ?? 0) },
  };
}

export type AdminOrderItemRow = Awaited<ReturnType<typeof listOrderItems>>["rows"][number];
