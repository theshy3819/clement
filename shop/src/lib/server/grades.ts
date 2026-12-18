// 회원 등급: 등급 관리 · 등급 산정(자동·수동) · 구매 적립.
// 계산 규칙은 lib/grade-calc.ts (주문서 화면과 같은 함수).
//
// - 자동 산정: 누적 구매액(결제 금액 − 환불 금액. 관리자 회원 목록의 '구매 금액'과 같은 값)과 배송완료 주문 수로
//   기준을 채운 가장 높은 등급을 고른다. 주문 상태·금액이 바뀔 때(order-flow.ts)와 매일 한 번(cron) 다시 본다.
// - 수동 지정: 관리자가 정한 등급은 customers.grade_locked 로 잠가 자동 산정이 건드리지 않는다.
// - 구매 적립: 주문이 '완료'가 되면 실결제 상품 금액 × 주문 당시 적립률(orders.point_rate_bp)을 한 번 적립한다.
//   원장의 ref 는 buy:{주문 id}. 반품·취소로 금액이 줄면 그만큼 회수한다 (후기 적립과 같이 남은 잔액까지만).
import { and, asc, eq, gt, inArray, ne, sql } from "drizzle-orm";
import { db, schema, type Tx } from "@/lib/db";
import { orderAmounts } from "@/lib/exchange-calc";
import { shippingCouponOf } from "@/lib/shipping-calc";
import { isManualGrade, nextGrade, purchasePoints, resolveGrade, type GradeRule, type GradeStats, type MyGrade } from "@/lib/grade-calc";
import { badRequest, conflict, notFound } from "./errors";
import { addPoints, lockCustomer, pointBalance } from "./points";

const { customerGrades, customers, orders, orderItems, payments, pointLedger, cronRuns } = schema;
type Conn = Tx | typeof db;
type Order = typeof orders.$inferSelect;

// ---------------------------------------------------------------- 등급 관리

export type GradeInput = { name: string; minSpend: number; minOrders: number; discountPercent: number; pointRateBp: number };

/** 낮은 등급부터 (sort 오름차순) */
export async function listGrades(conn: Conn = db): Promise<GradeRule[]> {
  return conn.select().from(customerGrades).orderBy(asc(customerGrades.sort), asc(customerGrades.id));
}

/** 관리자 화면: 등급마다 회원 수 (탈퇴 회원 제외), 그중 직접 지정한 회원 수 */
export async function listAdminGrades() {
  const [grades, counts] = await Promise.all([
    listGrades(),
    db
      .select({
        gradeId: customers.gradeId,
        members: sql<number>`count(*)::int`,
        locked: sql<number>`count(*) filter (where ${customers.gradeLocked})::int`,
      })
      .from(customers)
      .where(sql`${customers.gradeId} is not null and ${customers.withdrawnAt} is null`)
      .groupBy(customers.gradeId),
  ]);
  return grades.map((g) => {
    const c = counts.find((x) => x.gradeId === g.id);
    return { ...g, members: c?.members ?? 0, locked: c?.locked ?? 0 };
  });
}

function checkInput(input: GradeInput) {
  const int = (n: number) => Number.isInteger(n) && n >= 0;
  if (!input.name.trim()) throw badRequest("등급 이름을 입력하세요.");
  if (!int(input.minSpend) || !int(input.minOrders)) throw badRequest("자동 승급 기준은 0 이상의 숫자로 입력하세요.");
  if (!int(input.discountPercent) || input.discountPercent > 99) throw badRequest("할인율은 0~99% 사이로 입력하세요.");
  if (!int(input.pointRateBp) || input.pointRateBp > 10000) throw badRequest("적립률은 0~100% 사이로 입력하세요.");
}

async function assertNameFree(conn: Conn, name: string, exceptId?: number) {
  const [dup] = await conn
    .select({ id: customerGrades.id })
    .from(customerGrades)
    .where(and(eq(customerGrades.name, name), exceptId ? ne(customerGrades.id, exceptId) : undefined));
  if (dup) throw conflict("GRADE_NAME_TAKEN", "같은 이름의 등급이 이미 있습니다.");
}

/** 새 등급은 가장 높은 등급으로 들어간다 (순서는 화면에서 바꾼다) */
export async function createGrade(input: GradeInput) {
  checkInput(input);
  const name = input.name.trim();
  return db.transaction(async (tx) => {
    await assertNameFree(tx, name);
    const [{ top }] = await tx.select({ top: sql<number>`coalesce(max(${customerGrades.sort}), 0)::int` }).from(customerGrades);
    const [g] = await tx
      .insert(customerGrades)
      .values({ name, sort: top + 1, minSpend: input.minSpend, minOrders: input.minOrders, discountPercent: input.discountPercent, pointRateBp: input.pointRateBp })
      .returning();
    return g;
  });
}

export async function updateGrade(id: number, input: GradeInput) {
  checkInput(input);
  const name = input.name.trim();
  return db.transaction(async (tx) => {
    await assertNameFree(tx, name, id);
    const [g] = await tx
      .update(customerGrades)
      .set({ name, minSpend: input.minSpend, minOrders: input.minOrders, discountPercent: input.discountPercent, pointRateBp: input.pointRateBp })
      .where(eq(customerGrades.id, id))
      .returning();
    if (!g) throw notFound("등급");
    return g;
  });
}

/**
 * 등급 삭제. 이 등급이던 회원은 등급 없음이 되고(grade_id FK: set null), 직접 지정 표시도 풀어
 * 다음 자동 산정 때 기준에 맞는 등급을 다시 받게 한다. 반환: 등급이 풀린 회원 수
 */
export async function deleteGrade(id: number) {
  return db.transaction(async (tx) => {
    const freed = await tx.update(customers).set({ gradeId: null, gradeLocked: false }).where(eq(customers.gradeId, id)).returning({ id: customers.id });
    const gone = await tx.delete(customerGrades).where(eq(customerGrades.id, id)).returning({ id: customerGrades.id, name: customerGrades.name });
    if (!gone.length) throw notFound("등급");
    return { name: gone[0].name, members: freed.length };
  });
}

/** 순서 바꾸기: ids 는 낮은 등급부터 높은 등급 순. 모든 등급이 한 번씩 들어 있어야 한다 */
export async function reorderGrades(ids: number[]) {
  await db.transaction(async (tx) => {
    const all = await tx.select({ id: customerGrades.id }).from(customerGrades).for("update");
    if (all.length !== ids.length || new Set(ids).size !== ids.length || !all.every((g) => ids.includes(g.id))) {
      throw conflict("GRADES_CHANGED", "그 사이 등급 목록이 바뀌었습니다. 새로고침 후 다시 시도해 주세요.");
    }
    for (const [i, id] of ids.entries()) await tx.update(customerGrades).set({ sort: i + 1 }).where(eq(customerGrades.id, id));
  });
}

// ---------------------------------------------------------------- 등급 산정

/** 회원의 누적 구매액(결제 − 환불)과 배송완료 주문 수 */
export async function gradeStats(conn: Conn, customerId: number): Promise<GradeStats> {
  const [[s], [n]] = [
    await conn
      .select({ spent: sql<number>`coalesce(sum(${payments.amount} - ${payments.cancelledAmount}), 0)::int` })
      .from(payments)
      .innerJoin(orders, eq(orders.id, payments.orderId))
      .where(eq(orders.customerId, customerId)),
    await conn
      .select({ n: sql<number>`count(*)::int` })
      .from(orders)
      .where(and(eq(orders.customerId, customerId), eq(orders.status, "delivered"))),
  ];
  return { spent: Number(s.spent), orders: Number(n.n) };
}

/**
 * 회원 한 명의 등급을 다시 정한다. 직접 지정한 회원(grade_locked)·탈퇴 회원·등급이 하나도 없는 상점은 건드리지 않는다.
 * 바뀌었으면 새 등급 id(없음은 null)를 { gradeId } 로, 그대로면 null 을 돌려준다
 */
export async function recomputeGrade(conn: Conn, customerId: number): Promise<{ gradeId: number | null } | null> {
  const grades = await listGrades(conn);
  if (!grades.length) return null;
  const [c] = await conn.select({ gradeId: customers.gradeId, locked: customers.gradeLocked, withdrawnAt: customers.withdrawnAt }).from(customers).where(eq(customers.id, customerId));
  if (!c || c.locked || c.withdrawnAt) return null;
  const pick = resolveGrade(grades, await gradeStats(conn, customerId))?.id ?? null;
  if (pick === c.gradeId) return null;
  // 그 사이 관리자가 직접 지정했으면 덮어쓰지 않는다
  const done = await conn.update(customers).set({ gradeId: pick }).where(and(eq(customers.id, customerId), eq(customers.gradeLocked, false))).returning({ id: customers.id });
  return done.length ? { gradeId: pick } : null;
}

/** 모든 회원의 등급을 다시 정한다 (매일 한 번, 등급 기준을 바꾼 뒤). 직접 지정·탈퇴 회원은 뺀다 */
export async function recomputeAllGrades() {
  const grades = await listGrades();
  if (!grades.length) return { checked: 0, changed: 0 };
  const rows = await db
    .select({
      id: customers.id,
      gradeId: customers.gradeId,
      spent: sql<number>`coalesce((
        select sum(p.amount - p.cancelled_amount) from payments p join orders o on o.id = p.order_id where o.customer_id = "customers"."id"
      ), 0)::int`,
      orders: sql<number>`(select count(*)::int from orders o where o.customer_id = "customers"."id" and o.status = 'delivered')`,
    })
    .from(customers)
    .where(sql`${customers.withdrawnAt} is null and ${customers.gradeLocked} = false`);
  const moves = new Map<number | null, number[]>();
  for (const r of rows) {
    const pick = resolveGrade(grades, { spent: Number(r.spent), orders: Number(r.orders) })?.id ?? null;
    if (pick !== r.gradeId) moves.set(pick, [...(moves.get(pick) ?? []), r.id]);
  }
  let changed = 0;
  for (const [gradeId, ids] of moves) {
    for (let i = 0; i < ids.length; i += 1000) {
      const done = await db
        .update(customers)
        .set({ gradeId })
        .where(and(inArray(customers.id, ids.slice(i, i + 1000)), eq(customers.gradeLocked, false)))
        .returning({ id: customers.id });
      changed += done.length;
    }
  }
  return { checked: rows.length, changed };
}

/** 하루 한 번만 도는 자동 처리: 지난 20시간 안에 끝까지 돈 기록이 있으면 건너뛴다 (일정은 10분마다 부른다) */
export const GRADE_CRON_JOB = "grades.recompute";
export async function recomputeGradesDaily() {
  const [recent] = await db
    .select({ id: cronRuns.id })
    .from(cronRuns)
    .where(and(eq(cronRuns.job, GRADE_CRON_JOB), eq(cronRuns.ok, true), gt(cronRuns.startedAt, new Date(Date.now() - 20 * 3_600_000)), sql`${cronRuns.detail} ->> 'checked' is not null`))
    .limit(1);
  if (recent) return { skipped: "오늘은 이미 산정했습니다." };
  return recomputeAllGrades();
}

/**
 * 관리자가 회원 등급을 정한다.
 * - gradeId 숫자: 그 등급으로 고정 · null: 등급 없음으로 고정 (둘 다 자동 산정이 건드리지 않는다)
 * - "auto": 고정을 풀고 지금 기준으로 바로 다시 산정한다
 */
export async function setMemberGrade(customerId: number, to: number | null | "auto") {
  return db.transaction(async (tx) => {
    const c = await lockCustomer(tx, customerId);
    if (c.withdrawnAt) throw badRequest("탈퇴한 회원입니다.");
    if (to === "auto") {
      await tx.update(customers).set({ gradeLocked: false }).where(eq(customers.id, customerId));
      await recomputeGrade(tx, customerId);
    } else {
      if (to !== null) {
        const [g] = await tx.select({ id: customerGrades.id }).from(customerGrades).where(eq(customerGrades.id, to));
        if (!g) throw notFound("등급");
      }
      await tx.update(customers).set({ gradeId: to, gradeLocked: true }).where(eq(customers.id, customerId));
    }
    const [now] = await tx.select({ gradeId: customers.gradeId, locked: customers.gradeLocked }).from(customers).where(eq(customers.id, customerId));
    return now;
  });
}

/** 회원의 지금 등급 (없으면 null). 주문 금액 계산은 트랜잭션 연결로 읽는다 */
export async function gradeOf(conn: Conn, customerId: number): Promise<GradeRule | null> {
  const [g] = await conn
    .select({ g: customerGrades })
    .from(customers)
    .innerJoin(customerGrades, eq(customerGrades.id, customers.gradeId))
    .where(eq(customers.id, customerId));
  return g?.g ?? null;
}

/**
 * 화면에 등급가를 보여 줄 때 쓰는 내 등급 (/api/me · 장바구니). 할인율이 있는 등급만 준다.
 * 비회원·등급 없음·할인 없는 등급은 null — 화면은 예전과 똑같이 보인다
 */
export async function displayGradeOf(customerId: number | null | undefined, conn: Conn = db): Promise<MyGrade | null> {
  if (!customerId) return null;
  const g = await gradeOf(conn, customerId);
  return g && g.discountPercent > 0 ? { name: g.name, discountPercent: g.discountPercent } : null;
}

/** 마이페이지·관리자 회원 상세: 지금 등급, 직접 지정 여부, 구매 실적, 다음 등급까지 남은 값 */
export async function gradeSummary(customerId: number) {
  const grades = await listGrades();
  if (!grades.length) return null;
  const [[c], stats] = await Promise.all([db.select({ gradeId: customers.gradeId, locked: customers.gradeLocked }).from(customers).where(eq(customers.id, customerId)), gradeStats(db, customerId)]);
  if (!c) return null;
  const grade = grades.find((g) => g.id === c.gradeId) ?? null;
  return {
    grade,
    locked: c.locked,
    stats,
    // 직접 지정한 회원은 자동으로 오르지 않으므로 '다음 등급' 안내를 하지 않는다
    next: c.locked ? null : nextGrade(grades, grade, stats),
    grades,
    /** 자동 승급 기준이 있는 등급이 하나라도 있는지 */
    auto: grades.some((g) => !isManualGrade(g)),
  };
}

// ---------------------------------------------------------------- 구매 적립

/** 구매 적립 원장 키 (주문마다 하나) */
export const purchaseRef = (orderId: number) => `buy:${orderId}`;

/**
 * 실결제 상품 금액 = 정상 상품 금액(등급 할인 뒤) − 쿠폰 할인 − 돌려받지 않은 사용 적립금. 배송비는 뺀다.
 * 취소·반품된 상품은 정상 상품에서 빠지므로 적립 기준도 같이 줄어든다
 */
export async function paidProductAmount(conn: Conn, order: Order) {
  const items = await conn
    .select({ unitPrice: orderItems.unitPrice, quantity: orderItems.quantity, status: orderItems.status, exchangeRole: orderItems.exchangeRole })
    .from(orderItems)
    .where(eq(orderItems.orderId, order.id));
  const [p] = await conn
    .select({ n: sql<number>`coalesce(sum(${pointLedger.delta}), 0)::int` })
    .from(pointLedger)
    .where(and(eq(pointLedger.orderId, order.id), sql`${pointLedger.kind} in ('order_use_cancel', 'refund')`));
  // 배송비는 적립 기준이 아니라 정책을 넘기지 않는다
  // (배송비 무료 쿠폰으로 면제한 배송비는 상품 할인이 아니므로 쿠폰 할인에서 빼고 본다)
  const a = orderAmounts(items, order, { baseFee: 0, freeThreshold: 0, shippingCoupon: shippingCouponOf(order) }, Number(p.n));
  return Math.max(0, a.itemsPrice - a.couponNow - (order.pointsUsed - a.pointsReturned));
}

/**
 * 구매 적립 맞추기. 여러 번 불러도 결과가 같다.
 * - 주문이 '완료'이면 줄 금액 = floor(실결제 상품 금액 × 주문 당시 적립률), 아니면 0
 * - 이미 준 금액(buy:{주문 id} 합계)보다 많으면 차이만큼 적립, 적으면 차이만큼 회수한다
 *   (이미 써 버려 잔액이 모자라면 남은 잔액까지만. 잔액이 음수가 되지 않게)
 * 반환: 이번에 더하거나 뺀 금액
 */
export async function syncPurchasePoints(tx: Tx, order: Order): Promise<number> {
  if (!order.customerId || order.pointRateBp <= 0) return 0;
  const ref = purchaseRef(order.id);
  const granted = async () => {
    const [r] = await tx
      .select({ n: sql<number>`coalesce(sum(${pointLedger.delta}), 0)::int` })
      .from(pointLedger)
      .where(and(eq(pointLedger.customerId, order.customerId!), eq(pointLedger.ref, ref)));
    return Number(r.n);
  };
  const delivered = order.status === "delivered";
  // 완료 전이고 준 적도 없으면 볼 것이 없다 (대부분의 호출)
  if (!delivered && (await granted()) <= 0) return 0;
  // 같은 회원의 적립금을 건드리는 다른 요청과 줄을 세운 뒤 다시 읽는다
  await lockCustomer(tx, order.customerId);
  const had = await granted();
  const want = delivered ? purchasePoints(await paidProductAmount(tx, order), order.pointRateBp) : 0;
  if (want > had) {
    await addPoints(tx, { customerId: order.customerId, delta: want - had, kind: "order_reward", orderId: order.id, ref });
    return want - had;
  }
  if (want < had) {
    const { available } = await pointBalance(order.customerId, tx);
    const take = Math.min(had - want, Math.max(0, available));
    if (take > 0) {
      const memo = take < had - want ? `취소·반품 (잔액 부족으로 ${(had - want).toLocaleString()}원 중 일부만 회수)` : "취소·반품";
      await addPoints(tx, { customerId: order.customerId, delta: -take, kind: "order_reward_cancel", orderId: order.id, ref, memo });
    }
    return -take;
  }
  return 0;
}

/**
 * 주문의 상태·금액이 바뀐 뒤 회원 혜택을 맞춘다: 구매 적립(지급·회수)과 등급 다시 산정.
 * order-flow.ts 의 recalcOrder·setOrderStatus 가 부른다. 비회원 주문은 아무것도 하지 않는다
 */
export async function syncOrderBenefits(tx: Tx, orderId: number) {
  const [order] = await tx.select().from(orders).where(eq(orders.id, orderId));
  if (!order?.customerId) return;
  await syncPurchasePoints(tx, order);
  await recomputeGrade(tx, order.customerId);
}

/** 적립 예정: 결제는 끝났고 아직 '완료'가 아닌 주문에서 배송완료 때 받을 구매 적립금 합계 */
export async function pendingPurchasePoints(customerId: number) {
  const open = await db
    .select()
    .from(orders)
    .where(and(eq(orders.customerId, customerId), gt(orders.pointRateBp, 0), inArray(orders.status, ["paid", "preparing", "shipped"])));
  let sum = 0;
  for (const o of open) sum += purchasePoints(await paidProductAmount(db, o), o.pointRateBp);
  return sum;
}
