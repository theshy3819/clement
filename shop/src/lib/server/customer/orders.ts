import { and, desc, eq, not, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { canPayByCard } from "@/lib/shop-types";
import { isRestoredCancel, toOrderDetail } from "../orders";
import { itemSummarySql } from "../visible-items";

const { orders } = schema;

const listCols = () => ({
  orderNo: orders.orderNo,
  status: orders.status,
  paymentMethod: orders.paymentMethod,
  total: orders.total,
  createdAt: orders.createdAt,
  misu: orders.misu,
  receiptPrice: orders.receiptPrice,
  cancelPrice: orders.cancelPrice,
  refundNeeded: orders.refundNeeded,
  payIssue: orders.payIssue,
  cancelReason: orders.cancelReason,
  // 교환 상품 이름이 먼저, 교환 전 줄은 빼고 센다
  itemSummary: itemSummarySql(),
});

/** 주문 목록 한 쪽 읽기 (최근 순) */
const selectList = (where: SQL | undefined, limit: number, offset = 0) =>
  db.select(listCols()).from(orders).where(where).orderBy(desc(orders.createdAt), desc(orders.id)).limit(limit).offset(offset);

type ListRow = Awaited<ReturnType<typeof selectList>>[number];

// 화면에는 필요한 값만 내려보낸다 (결제 확인 사유·취소 사유 같은 내부 값은 빼고 버튼·구분 여부만)
const toListItem = ({ misu, receiptPrice, cancelPrice, refundNeeded, payIssue, cancelReason, ...o }: ListRow) => ({
  ...o,
  payable: canPayByCard({ ...o, misu, receiptPrice, cancelPrice, refundNeeded, payIssue }),
  unpaidCancel: (o.status === "cancelled" || o.status === "expired") && isRestoredCancel(cancelReason),
});

/**
 * 회원 본인의 주문 목록 (최근 순, 최근 100건). 관리자 회원 상세처럼 한 번에 훑어볼 때 쓴다. 고객 화면은 pageCustomerOrders
 * - payable: [재결제] '카드 결제하기' 버튼을 보일 주문
 * - unpaidCancel: 결제 전에 취소돼(고객이 직접, 또는 카드 결제 기한 경과) 상품이 장바구니로 돌아간 주문.
 *   거래 기록이므로 숨기지 않는다. 화면이 '결제 전 취소' 로 따로 접어 보여 준다.
 */
export async function listCustomerOrders(customerId: number) {
  return (await selectList(eq(orders.customerId, customerId), 100)).map(toListItem);
}

/** 마이페이지 주문 내역 한 쪽에 보이는 주문 수 */
export const CUSTOMER_ORDER_PAGE_SIZE = 20;
/** 주문 내역 첫 화면에 접어 보여 주는 '결제 전 취소' 주문 수 (더 있으면 전체 보기로 넘긴다) */
export const UNPAID_CANCEL_PREVIEW = 5;

/** isRestoredCancel 의 SQL 조건: 결제 전에 취소돼 상품이 장바구니로 돌아간 주문 */
const unpaidCancelSql = sql`(${orders.status} in ('cancelled', 'expired') and coalesce(${orders.cancelReason}, '') like ${"%(장바구니로 되돌림)"})`;

export type CustomerOrderView = "main" | "unpaidCancel";

/** 주문 내역 쪽 번호: 1 이상의 정수가 아니면 1 */
export const orderPageOf = (raw: unknown) => {
  const n = Number(typeof raw === "string" ? raw : 1);
  return Number.isInteger(n) && n > 0 && n < 1_000_000 ? n : 1;
};

/**
 * 마이페이지 주문 내역 (최근 순, 쪽 나눔). 건수 제한 없이 끝까지 넘겨 볼 수 있다.
 * - view "main": 진행 중·완료·결제 뒤 취소 주문. "unpaidCancel": 결제 전 취소 주문만
 * - counts: 전체 건수(all), 배송 진행 중(active: 입금·준비·배송), 결제 전 취소(unpaidCancel). 쪽과 상관없이 회원의 모든 주문에서 센다
 * - unpaidPreview: view "main" 첫 쪽에서 접어 보여 줄 최근 결제 전 취소 주문 (UNPAID_CANCEL_PREVIEW 건까지)
 * 쪽 번호가 마지막 쪽을 넘으면 마지막 쪽을 돌려준다.
 */
export async function pageCustomerOrders(customerId: number, opts: { page?: number; view?: CustomerOrderView } = {}) {
  const view: CustomerOrderView = opts.view === "unpaidCancel" ? "unpaidCancel" : "main";
  const mine = eq(orders.customerId, customerId);
  const [c] = await db
    .select({
      all: sql<number>`count(*)::int`,
      active: sql<number>`count(*) filter (where ${orders.status} in ('paid', 'preparing', 'shipped'))::int`,
      unpaidCancel: sql<number>`count(*) filter (where ${unpaidCancelSql})::int`,
    })
    .from(orders)
    .where(mine);
  const counts = { all: Number(c.all), active: Number(c.active), unpaidCancel: Number(c.unpaidCancel) };
  const total = view === "unpaidCancel" ? counts.unpaidCancel : counts.all - counts.unpaidCancel;
  const pages = Math.max(1, Math.ceil(total / CUSTOMER_ORDER_PAGE_SIZE));
  const page = Math.min(pages, Math.max(1, Math.trunc(opts.page ?? 1) || 1));
  const pick = (where: SQL, limit: number, offset = 0) => selectList(and(mine, where), limit, offset);
  const rows = total ? await pick(view === "unpaidCancel" ? unpaidCancelSql : not(unpaidCancelSql), CUSTOMER_ORDER_PAGE_SIZE, (page - 1) * CUSTOMER_ORDER_PAGE_SIZE) : [];
  const preview = view === "main" && page === 1 && counts.unpaidCancel > 0 ? await pick(unpaidCancelSql, UNPAID_CANCEL_PREVIEW) : [];
  return { view, page, pages, total, counts, orders: rows.map(toListItem), unpaidPreview: preview.map(toListItem) };
}

/** 회원 본인 주문만 조회된다. 남의 주문번호를 넣으면 null */
export async function getCustomerOrder(customerId: number, orderNo: string) {
  const [order] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.orderNo, orderNo), eq(orders.customerId, customerId)));
  return order ? toOrderDetail(order) : null;
}
