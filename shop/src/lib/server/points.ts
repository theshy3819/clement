// 적립금.
// - 잔액은 원장(point_ledger)에서 available_at 이 지난 행의 합계로 계산한다. 따로 잔액 칸을 두지 않아 어긋날 일이 없다.
// - 같은 회원의 적립금을 동시에 쓰는 요청은 customers 행 잠금(FOR UPDATE)으로 줄 세운다.
// - 구매 적립: 회원 등급의 적립률로 주문이 '완료'될 때 준다 (lib/server/grades.ts syncPurchasePoints, 원장 ref buy:{주문 id}).
// - 유효기간: 설정(points.expireDays)이 0 보다 크면 적립 행마다 expires_at 을 찍는다 (addPoints 한 곳에서).
//   지난 뒤 남은 만큼 빼는 일은 자동 처리가 한다 (lib/server/point-expiry.ts).
import { and, desc, eq, gt, or, sql } from "drizzle-orm";
import { db, schema, type Tx } from "@/lib/db";
import { AppError, badRequest, notFound } from "./errors";
import { getSettings } from "./settings";
import { reviewOriginSql } from "./review-verified";

const { pointLedger, customers, orders } = schema;
type Conn = Tx | typeof db;
type PointKind = (typeof schema.pointKind.enumValues)[number];

export const pointKindLabel: Record<PointKind, string> = {
  signup: "회원가입 적립",
  review: "후기 작성 적립",
  order_reward: "구매 적립",
  order_reward_cancel: "반품으로 적립 회수",
  order_use: "주문에 사용",
  order_use_cancel: "주문 취소로 복원",
  refund: "환불 (적립금으로)",
  admin: "관리자 조정",
  review_cancel: "후기 적립 회수",
  expire: "유효기간 만료",
};

const DAY_MS = 86_400_000;

/** 적립금 소멸 시각: 쓸 수 있게 된 때 + 유효기간. 유효기간이 0 이면 소멸 없음(null) */
export const pointExpiry = (expireDays: number, from: Date = new Date()) => (expireDays > 0 ? new Date(from.getTime() + expireDays * DAY_MS) : null);

export async function pointBalance(customerId: number, conn: Conn = db) {
  const [r] = await conn
    .select({
      available: sql<number>`coalesce(sum(${pointLedger.delta}) filter (where ${pointLedger.availableAt} <= now()), 0)::int`,
      pending: sql<number>`coalesce(sum(${pointLedger.delta}) filter (where ${pointLedger.availableAt} > now()), 0)::int`,
    })
    .from(pointLedger)
    .where(eq(pointLedger.customerId, customerId));
  return r;
}

export async function addPoints(
  tx: Conn,
  row: { customerId: number; delta: number; kind: PointKind; memo?: string; orderId?: number; adminId?: number; availableAt?: Date; ref?: string },
) {
  if (!row.delta) return;
  // 더하는 행(적립·지급·복원)에는 모두 소멸 시각을 찍는다. 주문 취소·환불로 돌려주는 적립금도 원래 적립의 남은 기간을 잇지 않고
  // 돌려준 날부터 유효기간을 새로 준다 (원래 기한이 지난 적립금을 돌려받자마자 잃지 않게 하는 가장 단순한 규칙).
  let expiresAt: Date | null = null;
  if (row.delta > 0) {
    const now = new Date();
    expiresAt = pointExpiry((await getSettings()).points.expireDays, row.availableAt && row.availableAt > now ? row.availableAt : now);
  }
  await tx.insert(pointLedger).values({ ...row, memo: row.memo ?? "", expiresAt });
}

/** 회원 행을 잠근다 (적립금·쿠폰 동시 사용 방지) */
export async function lockCustomer(tx: Tx, customerId: number) {
  const [c] = await tx.select({ id: customers.id, withdrawnAt: customers.withdrawnAt }).from(customers).where(eq(customers.id, customerId)).for("update");
  if (!c) throw notFound("회원");
  return c;
}

export async function listPointLedger(customerId: number, limit = 50, offset = 0) {
  return db
    .select({
      id: pointLedger.id,
      delta: pointLedger.delta,
      kind: pointLedger.kind,
      memo: pointLedger.memo,
      availableAt: pointLedger.availableAt,
      /** 소멸 시각 (적립 행에만. 없으면 소멸하지 않는다) */
      expiresAt: pointLedger.expiresAt,
      /** 아직 쓸 수 없는 적립 */
      pending: sql<boolean>`${pointLedger.availableAt} > now()`,
      createdAt: pointLedger.createdAt,
      orderNo: orders.orderNo,
    })
    .from(pointLedger)
    .leftJoin(orders, eq(orders.id, pointLedger.orderId))
    .where(eq(pointLedger.customerId, customerId))
    .orderBy(desc(pointLedger.createdAt), desc(pointLedger.id))
    .limit(limit)
    .offset(offset);
}

/** 관리자 지급·차감. 차감은 쓸 수 있는 잔액까지만 */
export async function adjustPoints(adminId: number, customerId: number, delta: number, memo: string) {
  if (!Number.isInteger(delta) || delta === 0) throw badRequest("금액을 입력하세요.");
  await db.transaction(async (tx) => {
    const c = await lockCustomer(tx, customerId);
    if (c.withdrawnAt) throw badRequest("탈퇴한 회원입니다.");
    if (delta < 0) {
      const { available } = await pointBalance(customerId, tx);
      if (available + delta < 0) throw new AppError(409, "INSUFFICIENT_POINTS", `차감할 수 있는 적립금은 ${Math.max(0, available).toLocaleString()}원입니다.`);
    }
    await addPoints(tx, { customerId, delta, kind: "admin", memo, adminId, ref: `admin:${Date.now()}` });
  });
}

/** 회원가입 적립 (설정 금액이 0 이면 아무것도 안 함) */
export async function grantSignupBonus(tx: Conn, customerId: number) {
  const { points } = await getSettings();
  await addPoints(tx, { customerId, delta: points.signupBonus, kind: "signup", ref: "signup" });
}

/**
 * 후기 적립 맞추기 (승인할 때 지급, 숨기거나 지우면 회수, 같은 회원·같은 상품은 한 번).
 * - 그 상품에 노출 중인 본인 후기가 있으면: 아직 안 줬으면 지급 (사진이 있으면 사진 후기 금액)
 * - 노출 중인 후기가 없어지면: 준 만큼 회수. 이미 써 버려 잔액이 모자라면 남은 잔액만큼만 회수한다 (잔액이 음수가 되지 않게)
 * 후기를 여러 개 쓴 회원은 노출 중인 후기가 하나라도 남으면 그대로 둔다.
 * productId 는 실제로 구매한 상품이다: 관리자가 다른 상품으로 옮긴 후기는 원래 상품의 후기로 센다 (reviewOriginSql).
 * 그래서 옮겨 간 상품으로는 적립하지 않고, 옮겼다는 이유로 회수하지도 않는다. 부르는 쪽도 원래 상품 번호를 넘긴다.
 */
export async function syncReviewPoints(tx: Tx, customerId: number, productId: number) {
  const ref = `rv:${productId}`;
  await lockCustomer(tx, customerId);
  const [{ granted }] = await tx
    .select({ granted: sql<number>`coalesce(sum(${pointLedger.delta}), 0)::int` })
    .from(pointLedger)
    .where(and(eq(pointLedger.customerId, customerId), eq(pointLedger.ref, ref)));
  const [live] = await tx
    .select({ id: schema.reviews.id, photo: sql<boolean>`bool_or(cardinality(${schema.reviews.images}) > 0)` })
    .from(schema.reviews)
    .where(and(eq(schema.reviews.customerId, customerId), eq(reviewOriginSql, productId), eq(schema.reviews.status, "visible")))
    .groupBy(schema.reviews.id)
    .orderBy(desc(sql`bool_or(cardinality(${schema.reviews.images}) > 0)`))
    .limit(1);
  if (live && granted <= 0) {
    const { points } = await getSettings();
    const amount = live.photo ? points.reviewPhotoBonus : points.reviewBonus;
    if (amount > 0) await addPoints(tx, { customerId, delta: amount, kind: "review", ref, memo: `${live.photo ? "사진" : "글"} 후기 #${live.id}` });
    return amount;
  }
  if (!live && granted > 0) {
    const { available } = await pointBalance(customerId, tx);
    const take = Math.min(granted, Math.max(0, available));
    if (take > 0) await addPoints(tx, { customerId, delta: -take, kind: "review_cancel", ref, memo: take < granted ? `후기 숨김·삭제 (잔액 부족으로 ${granted.toLocaleString()}원 중 일부만 회수)` : "후기 숨김·삭제" });
    return -take;
  }
  return 0;
}

// ---------------------------------------------------------------- 관리자 적립금 관리 (adm/point_list)

export const ADMIN_POINT_PAGE_SIZE = 50;

/** 전체 적립금 내역. q: 이름(띄어쓰기 무시)·휴대폰(하이픈 무시)·이메일, memo: 내용 */
export async function listAdminPoints(opts: { q?: string; memo?: string; kind?: string; page?: number }) {
  const conds = [];
  const q = opts.q?.trim();
  if (q) {
    const digits = q.replace(/\D/g, "");
    const name = `%${q.replace(/\s+/g, "")}%`;
    conds.push(
      or(
        sql`replace(${customers.name}, ' ', '') ilike ${name}`,
        sql`${customers.email} ilike ${`%${q}%`}`,
        // 이메일로 찾을 때는 주소 속 숫자로 남의 휴대폰 번호까지 걸리지 않게 한다
        digits.length >= 3 && !q.includes("@") ? sql`${customers.phone} like ${`%${digits}%`}` : undefined,
      ),
    );
  }
  if (opts.memo?.trim()) conds.push(sql`${pointLedger.memo} ilike ${`%${opts.memo.trim()}%`}`);
  if (opts.kind && (schema.pointKind.enumValues as readonly string[]).includes(opts.kind)) conds.push(eq(pointLedger.kind, opts.kind as PointKind));
  const where = conds.length ? and(...conds) : undefined;
  const page = Math.max(1, opts.page ?? 1);
  const [rows, [agg]] = await Promise.all([
    db
      .select({
        id: pointLedger.id,
        delta: pointLedger.delta,
        kind: pointLedger.kind,
        memo: pointLedger.memo,
        createdAt: pointLedger.createdAt,
        availableAt: pointLedger.availableAt,
        expiresAt: pointLedger.expiresAt,
        orderNo: orders.orderNo,
        customerId: customers.id,
        name: customers.name,
        email: customers.email,
        phone: customers.phone,
        adminName: schema.adminUsers.name,
      })
      .from(pointLedger)
      .innerJoin(customers, eq(customers.id, pointLedger.customerId))
      .leftJoin(orders, eq(orders.id, pointLedger.orderId))
      .leftJoin(schema.adminUsers, eq(schema.adminUsers.id, pointLedger.adminId))
      .where(where)
      .orderBy(desc(pointLedger.id))
      .limit(ADMIN_POINT_PAGE_SIZE)
      .offset((page - 1) * ADMIN_POINT_PAGE_SIZE),
    db
      .select({ n: sql<number>`count(*)::int`, sum: sql<number>`coalesce(sum(${pointLedger.delta}), 0)::int`, members: sql<number>`count(distinct ${pointLedger.customerId})::int` })
      .from(pointLedger)
      .innerJoin(customers, eq(customers.id, pointLedger.customerId))
      .where(where),
  ]);
  return { rows, total: agg.n, sum: agg.sum, members: agg.members, page, pages: Math.max(1, Math.ceil(agg.n / ADMIN_POINT_PAGE_SIZE)) };
}

/** 상품 금액 중 할인(쿠폰+적립금)을 뺀 비율만큼 = 실결제 상품 금액 */
/** 주문에 쓴 적립금 중 아직 돌려주지 않은 금액 */
export async function unrestoredPoints(tx: Conn, order: { id: number; pointsUsed: number }) {
  if (order.pointsUsed <= 0) return 0;
  const [r] = await tx
    .select({ n: sql<number>`coalesce(sum(${pointLedger.delta}), 0)::int` })
    .from(pointLedger)
    .where(and(eq(pointLedger.orderId, order.id), sql`${pointLedger.kind} in ('order_use_cancel', 'refund')`));
  return Math.max(0, order.pointsUsed - r.n);
}

/** 주문 취소·만료 때 남은 사용 적립금을 돌려준다 */
export async function restoreUsedPoints(tx: Tx, order: { id: number; customerId: number | null; pointsUsed: number }, memo = "") {
  if (!order.customerId) return 0;
  const left = await unrestoredPoints(tx, order);
  if (left <= 0) return 0;
  await addPoints(tx, { customerId: order.customerId, delta: left, kind: "order_use_cancel", orderId: order.id, memo });
  return left;
}

/** 곧 쓸 수 있게 되는 적립 (마이페이지 안내용) */
export async function upcomingPoints(customerId: number) {
  return db
    .select({ delta: pointLedger.delta, availableAt: pointLedger.availableAt, orderNo: orders.orderNo })
    .from(pointLedger)
    .leftJoin(orders, eq(orders.id, pointLedger.orderId))
    .where(and(eq(pointLedger.customerId, customerId), gt(pointLedger.availableAt, sql`now()`)))
    .orderBy(pointLedger.availableAt);
}

// ---------------------------------------------------------------- 일괄 지급

/** 일괄 지급 대상: 이용 중인(탈퇴하지 않은) 회원 수 */
export async function countBulkPointTargets() {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(customers).where(sql`${customers.withdrawnAt} is null`);
  return r.n;
}

/** 이용 중인 모든 회원에게 같은 금액을 지급한다. 한 번의 지급은 같은 ref(bulk:시각)로 묶인다 */
export async function grantPointsToAll(adminId: number, amount: number, memo: string) {
  if (!Number.isInteger(amount) || amount <= 0) throw badRequest("금액을 입력하세요.");
  const ref = `bulk:${Date.now()}`;
  const expiresAt = pointExpiry((await getSettings()).points.expireDays)?.toISOString() ?? null;
  await db.execute(sql`
    insert into point_ledger (customer_id, delta, kind, memo, admin_id, ref, expires_at)
    select ${customers.id}, ${amount}::int, 'admin', ${memo}::text, ${adminId}::int, ${ref}::text, ${expiresAt}::timestamptz
    from ${customers}
    where ${customers.withdrawnAt} is null
  `);
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(pointLedger).where(eq(pointLedger.ref, ref));
  return { ref, members: r.n, total: r.n * amount };
}

/** 일괄 지급 내역 (최근 30번) */
export async function listBulkPointGrants() {
  return db
    .select({
      ref: sql<string>`${pointLedger.ref}`,
      memo: pointLedger.memo,
      amount: pointLedger.delta,
      members: sql<number>`count(*)::int`,
      total: sql<number>`sum(${pointLedger.delta})::int`,
      createdAt: sql<Date>`min(${pointLedger.createdAt})`.mapWith(pointLedger.createdAt),
    })
    .from(pointLedger)
    .where(and(sql`${pointLedger.ref} like 'bulk:%'`, gt(pointLedger.delta, 0)))
    .groupBy(pointLedger.ref, pointLedger.memo, pointLedger.delta)
    .orderBy(desc(sql`min(${pointLedger.createdAt})`))
    .limit(30);
}