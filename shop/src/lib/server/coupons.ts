// 쿠폰.
// - coupons 는 틀(정책), customer_coupons 는 고객이 받은 한 장. (틀, 회원, ref, seq) 가 같으면 다시 주지 않는다.
// - 발급: 대상자 지정(한 번) · 조건부 자동(가입 즉시, 나머지는 10분 배치) · 고객 다운로드 · 정기 자동 · 코드 입력 · 관리자 지급.
//   조건부 발급은 틀을 만든 뒤에 생긴 일만 본다.
// - 틀을 고치면 안 쓴 쿠폰에도 적용된다(할인·범위는 늘 틀을 보고, 고정 기간은 발급분에도 다시 적는다). 틀을 지우면 안 쓴 쿠폰은 회수.
// - 주문: 주문서 쿠폰 한 장 + 상품마다 상품 쿠폰 한 장. 결제 전에 취소·만료된 주문의 쿠폰은 돌려준다.
//   결제한 뒤 취소·반품은 돌려주지 않는다.
import { and, desc, eq, gt, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { z } from "zod";
import { computeCoupons, describeRule, type CouponLine, type CouponRule, type CouponSelection } from "@/lib/coupon-calc";
import { db, schema, type Tx } from "@/lib/db";
import { ALL_PAYMENT_METHODS } from "@/lib/shop-types";
import { badRequest, conflict, notFound } from "./errors";

const { coupons, couponProducts, customerCoupons, customers, orders, products, productCategories, categories } = schema;
type Conn = Tx | typeof db;
/** select 절 하위 쿼리에서 바깥 coupons.id (drizzle 은 여기서 열 이름만 써서 안쪽 표의 id 로 읽힌다) */
const COUPON_ID = sql`"coupons"."id"`;
export type Coupon = typeof coupons.$inferSelect;

export const describeCoupon = (c: Coupon) => describeRule(c);

const ISSUE_LABEL: Record<string, string> = { target: "대상자 지정", cond: "조건부 자동", down: "고객 다운로드", regular: "정기 자동", code: "코드 입력" };
const COND_LABEL: Record<string, string> = { join: "회원가입", order: "결제 완료", delivered: "배송 완료", first: "첫 구매", qty: "구매 수량", review: "후기 작성" };
export const issueLabel = (c: Coupon) =>
  c.issueType === "cond" ? `${ISSUE_LABEL.cond} · ${COND_LABEL[c.cond ?? ""] ?? ""}${c.cond === "qty" ? ` ${c.condQty}개 이상` : ""}` : (ISSUE_LABEL[c.issueType] ?? c.issueType);

// ---------------------------------------------------------------- 발급

/** 고정 기간이면 틀의 기간, 아니면 지금부터 validDays 일 */
function periodOf(c: Coupon, now = new Date()) {
  if (c.periodMode === "fixed" && c.startsAt && c.endsAt) return { startsAt: c.startsAt, expiresAt: c.endsAt };
  return { startsAt: null, expiresAt: new Date(now.getTime() + c.validDays * 86_400_000) };
}

/** 지금 새로 발급할 수 있는 틀인지 (발급 방식과 무관한 공통 조건) */
function issuable(c: Coupon, now = new Date()) {
  if (!c.active || c.deletedAt) return false;
  if (c.periodMode === "fixed") return !!c.endsAt && c.endsAt > now;
  return !c.issueUntil || c.issueUntil > now;
}

/** 한 명에게 한 장. 이미 같은 ref 로 받았으면 null */
export async function issueToCustomer(tx: Tx, c: Coupon, customerId: number, ref: string, opts: { seq?: number; issuedBy?: number | null } = {}) {
  if (c.issueLimit !== null) {
    await tx.select({ id: coupons.id }).from(coupons).where(eq(coupons.id, c.id)).for("update");
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(customerCoupons).where(eq(customerCoupons.couponId, c.id));
    if (Number(n) >= c.issueLimit) throw conflict("COUPON_SOLD_OUT", "준비된 쿠폰이 모두 소진되었습니다.");
  }
  const [row] = await tx
    .insert(customerCoupons)
    .values({ couponId: c.id, customerId, ref, seq: opts.seq ?? 1, issuedBy: opts.issuedBy ?? null, ...periodOf(c) })
    .onConflictDoNothing()
    .returning({ id: customerCoupons.id });
  return row?.id ?? null;
}

/**
 * 여러 명에게 한꺼번에 (배치). source 는 (customer_id, ref, seq) 열을 돌려주는 select.
 * 탈퇴 회원은 빼고, 이미 받은 것은 건너뛴다. 새로 준 장수를 돌려준다.
 */
async function bulkIssue(conn: Conn, c: Coupon, source: ReturnType<typeof sql>) {
  const p = periodOf(c);
  const expires = c.periodMode === "fixed" ? sql`${p.expiresAt.toISOString()}::timestamptz` : sql`now() + make_interval(days => ${c.validDays})`;
  const r = await conn.execute(sql`
    insert into customer_coupons (coupon_id, customer_id, ref, seq, starts_at, expires_at)
    select ${c.id}, x.customer_id, x.ref, x.seq, ${p.startsAt ? p.startsAt.toISOString() : null}::timestamptz, ${expires}
    from (${source}) x
    join customers m on m.id = x.customer_id and m.withdrawn_at is null
    on conflict do nothing`);
  return r.rowCount ?? 0;
}

/** 가입 즉시 (cond=join). 실패해도 가입은 진행 */
export async function issueJoinCoupons(tx: Tx, customerId: number) {
  const list = await tx.select().from(coupons).where(and(eq(coupons.issueType, "cond"), eq(coupons.cond, "join"), eq(coupons.active, true), isNull(coupons.deletedAt)));
  for (const c of list.filter((x) => issuable(x))) {
    await tx.transaction((sp) => issueToCustomer(sp, c, customerId, "join")).catch(() => null);
  }
}

/** 결제된 주문 (취소·만료 제외) */
const PAID = sql`o.paid_at is not null and o.customer_id is not null and o.status not in ('cancelled','expired')`;

const kstParts = (d: Date) => {
  const k = new Date(d.getTime() + 9 * 3_600_000);
  return { y: k.getUTCFullYear(), m: k.getUTCMonth() + 1, d: k.getUTCDate(), h: k.getUTCHours(), mi: k.getUTCMinutes() };
};

/** 대상자 지정 쿠폰 한 개를 지금 발급 (발급 시각이 지났고 아직 안 했을 때) */
async function runTarget(c: Coupon, now: Date) {
  if (c.targetIssuedAt || (c.showAt && c.showAt > now) || !issuable(c, now)) return 0;
  return db.transaction(async (tx) => {
    const [locked] = await tx.select().from(coupons).where(eq(coupons.id, c.id)).for("update");
    if (!locked || locked.targetIssuedAt) return 0;
    const ids = locked.targetCustomerIds.length ? locked.targetCustomerIds : [0];
    const src =
      locked.targetMode === "all"
        ? sql`select id as customer_id, 'target' as ref, 1 as seq from customers`
        : sql`select id as customer_id, 'target' as ref, 1 as seq from customers where id in (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})`;
    const n = await bulkIssue(tx, locked, src);
    await tx.update(coupons).set({ targetIssuedAt: now }).where(eq(coupons.id, c.id));
    return n;
  });
}

/** 조건부 자동 발급 (결제·배송완료·첫 구매·수량·후기). 틀을 만든 뒤의 일만, 최근 30일 안만 본다 */
async function runCond(c: Coupon) {
  const since = sql`greatest(${c.createdAt.toISOString()}::timestamptz, now() - interval '30 days')`;
  let src;
  switch (c.cond) {
    case "order":
      src = sql`select o.customer_id, 'od:' || o.order_no as ref, 1 as seq from orders o where ${PAID} and o.paid_at >= ${since}`;
      break;
    case "delivered":
      src = sql`select o.customer_id, 'od:' || o.order_no as ref, 1 as seq from orders o where o.customer_id is not null and o.status = 'delivered' and o.delivered_at >= ${since}`;
      break;
    case "first":
      src = sql`select o.customer_id, 'first' as ref, 1 as seq from orders o where ${PAID} and o.paid_at >= ${since}
        and not exists (select 1 from orders p where p.customer_id = o.customer_id and p.paid_at is not null and p.paid_at < o.paid_at)`;
      break;
    case "qty":
      src = sql`select o.customer_id, 'od:' || o.order_no as ref, 1 as seq from orders o where ${PAID} and o.paid_at >= ${since}
        and (select coalesce(sum(i.quantity), 0) from order_items i where i.order_id = o.id and i.status not in ('cancelled','returned','soldout') and i.exchange_role is distinct from 'old') >= ${c.condQty}`;
      break;
    case "review":
      src = sql`select r.customer_id, 'rv:' || r.id as ref, 1 as seq from reviews r where r.customer_id is not null and r.created_at >= ${since}`;
      break;
    default:
      return 0;
  }
  return bulkIssue(db, c, src);
}

/** 정기 자동: N개월마다 그 달 regDay 일 regHour:regMinute (한국 시간). 그날 안에 한 번 */
async function runRegular(c: Coupon, now: Date) {
  const k = kstParts(now);
  const made = kstParts(c.createdAt);
  const months = (k.y - made.y) * 12 + (k.m - made.m);
  if (months < 0 || months % Math.max(1, c.regMonths) !== 0) return 0;
  const lastDay = new Date(Date.UTC(k.y, k.m, 0)).getUTCDate();
  if (k.d !== Math.min(c.regDay, lastDay)) return 0;
  if (k.h * 60 + k.mi < c.regHour * 60 + c.regMinute) return 0;
  const ref = `reg:${k.y}-${String(k.m).padStart(2, "0")}`;
  return bulkIssue(db, c, sql`select m.id as customer_id, ${ref}::text as ref, s.seq from customers m cross join generate_series(1, ${Math.max(1, c.regQty)}) as s(seq)`);
}

/** 10분 배치 (cron). 여러 번 불러도 결과가 같다 */
export async function runCouponIssuer(now = new Date()) {
  const list = await db
    .select()
    .from(coupons)
    .where(and(eq(coupons.active, true), isNull(coupons.deletedAt), inArray(coupons.issueType, ["target", "cond", "regular"])));
  let issued = 0;
  for (const c of list) {
    if (!issuable(c, now)) continue;
    if (c.issueType === "target") issued += await runTarget(c, now);
    else if (c.issueType === "cond" && c.cond !== "join") issued += await runCond(c);
    else if (c.issueType === "regular") issued += await runRegular(c, now);
  }
  return issued;
}

// ---------------------------------------------------------------- 고객

function stateOf(cc: { usedOrderId: number | null; startsAt: Date | null; expiresAt: Date }, now = Date.now()) {
  if (cc.usedOrderId) return "used" as const;
  if (cc.expiresAt.getTime() <= now) return "expired" as const;
  if (cc.startsAt && cc.startsAt.getTime() > now) return "upcoming" as const;
  return "usable" as const;
}

/** 회원이 가진 쿠폰 (지운 틀의 안 쓴 쿠폰은 이미 회수됨) */
export async function listCustomerCoupons(customerId: number) {
  const rows = await db
    .select({ cc: customerCoupons, c: coupons })
    .from(customerCoupons)
    .innerJoin(coupons, eq(coupons.id, customerCoupons.couponId))
    .where(eq(customerCoupons.customerId, customerId))
    .orderBy(desc(customerCoupons.issuedAt));
  return rows.map(({ cc, c }) => ({
    id: cc.id,
    name: c.name,
    description: describeCoupon(c),
    startsAt: cc.startsAt,
    expiresAt: cc.expiresAt,
    issuedAt: cc.issuedAt,
    usedAt: cc.usedAt,
    usedDiscount: cc.usedDiscount,
    ref: cc.ref,
    state: stateOf(cc),
  }));
}

export const usableCouponCount = async (customerId: number) => {
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(customerCoupons)
    .innerJoin(coupons, eq(coupons.id, customerCoupons.couponId))
    .where(
      and(
        eq(customerCoupons.customerId, customerId),
        isNull(customerCoupons.usedOrderId),
        gt(customerCoupons.expiresAt, sql`now()`),
        isNull(coupons.deletedAt),
      ),
    );
  return Number(n);
};

/** 상품별 분류(본 분류 + 추가 분류)와 그 상위 분류 */
async function productCategoryMap(conn: Conn, productIds: number[]) {
  const map = new Map<number, Set<string>>();
  if (!productIds.length) return map;
  const parents = new Map((await conn.select({ id: categories.id, parentId: categories.parentId }).from(categories)).map((c) => [c.id, c.parentId]));
  const main = await conn.select({ pid: products.id, cid: products.categoryId }).from(products).where(inArray(products.id, productIds));
  const extra = await conn.select({ pid: productCategories.productId, cid: productCategories.categoryId }).from(productCategories).where(inArray(productCategories.productId, productIds));
  for (const { pid, cid } of [...main, ...extra]) {
    const set = map.get(pid) ?? new Set<string>();
    for (let c: string | null | undefined = cid; c; c = parents.get(c)) set.add(c);
    map.set(pid, set);
  }
  return map;
}

/** 이 쿠폰을 쓸 수 있는 상품 */
async function eligibleFor(conn: Conn, list: Coupon[], productIds: number[]) {
  const cats = await productCategoryMap(conn, productIds);
  const picked = list.some((c) => c.productMode !== "all")
    ? await conn.select().from(couponProducts).where(inArray(couponProducts.couponId, list.map((c) => c.id)))
    : [];
  const out = new Map<number, number[]>();
  for (const c of list) {
    const mine = new Set(picked.filter((p) => p.couponId === c.id).map((p) => p.productId));
    out.set(
      c.id,
      productIds.filter((pid) => {
        if (c.productMode === "items" && !mine.has(pid)) return false;
        if (c.productMode === "exclude" && mine.has(pid)) return false;
        const pc = cats.get(pid) ?? new Set<string>();
        const hit = c.categoryIds.some((x) => pc.has(x));
        if (c.categoryMode === "in" && !hit) return false;
        if (c.categoryMode === "ex" && hit) return false;
        return true;
      }),
    );
  }
  return out;
}

const toRule = (cc: { id: number }, c: Coupon, eligible: number[]): CouponRule => ({
  id: cc.id,
  couponId: c.id,
  name: c.name,
  scope: c.scope as CouponRule["scope"],
  kind: c.kind,
  value: c.value,
  maxDiscount: c.maxDiscount,
  truncUnit: c.truncUnit,
  minMode: c.minMode as CouponRule["minMode"],
  minOrder: c.minOrder,
  calcBase: c.calcBase as CouponRule["calcBase"],
  sameLimit: c.sameLimit,
  payMethods: c.payMethods,
  eligibleProductIds: eligible,
});

/** 쓸 수 있는 쿠폰을 규칙과 함께 (lock 이면 고른 쿠폰 행을 잠근다) */
async function loadRules(conn: Conn, customerId: number, lines: CouponLine[], only?: number[], lock = false) {
  if (only && !only.length) return [];
  let q = conn
    .select({ cc: customerCoupons, c: coupons })
    .from(customerCoupons)
    .innerJoin(coupons, eq(coupons.id, customerCoupons.couponId))
    .where(
      and(
        eq(customerCoupons.customerId, customerId),
        isNull(customerCoupons.usedOrderId),
        isNull(coupons.deletedAt),
        gt(customerCoupons.expiresAt, sql`now()`),
        or(isNull(customerCoupons.startsAt), lte(customerCoupons.startsAt, sql`now()`)),
        only ? inArray(customerCoupons.id, only) : undefined,
      ),
    )
    .orderBy(customerCoupons.expiresAt)
    .$dynamic();
  if (lock) q = q.for("update", { of: customerCoupons });
  const rows = await q;
  const pids = [...new Set(lines.map((l) => l.productId))];
  const el = await eligibleFor(conn, [...new Map(rows.map((r) => [r.c.id, r.c])).values()], pids);
  return rows.map(({ cc, c }) => ({ ...toRule(cc, c, el.get(c.id) ?? []), description: describeCoupon(c), expiresAt: cc.expiresAt }));
}

/** 주문서용: 지금 장바구니에서 고를 수 있는 쿠폰 */
export const checkoutCoupons = (customerId: number, lines: CouponLine[]) => loadRules(db, customerId, lines);

/**
 * 주문 저장 때: 고른 쿠폰을 잠그고 다시 계산한다. 하나라도 못 쓰면 오류.
 * shippingBase: 이 주문의 기본 배송비 (배송비 무료 쿠폰이 면제할 금액)
 */
export async function applyOrderCoupons(tx: Tx, customerId: number, sel: CouponSelection, lines: CouponLine[], payMethod: string, shippingBase = 0) {
  const ids = [...(sel.order ? [sel.order] : []), ...Object.values(sel.items)];
  if (new Set(ids).size !== ids.length) throw badRequest("같은 쿠폰을 두 번 고를 수 없습니다.");
  const rules = await loadRules(tx, customerId, lines, ids, true);
  if (rules.length !== ids.length) throw conflict("COUPON_UNAVAILABLE", "이미 사용했거나 기간이 지난 쿠폰이 있습니다. 쿠폰을 다시 골라 주세요.");
  const r = computeCoupons(lines, rules, sel, payMethod, shippingBase);
  const [firstErr] = Object.values(r.errors);
  if (firstErr) throw conflict("COUPON_NOT_APPLICABLE", firstErr);
  if (r.uses.length !== ids.length) throw conflict("COUPON_NOT_APPLICABLE", "할인되지 않는 쿠폰이 있습니다. 쿠폰을 다시 골라 주세요.");
  return r;
}

export async function markCouponsUsed(tx: Tx, orderId: number, uses: { id: number; discount: number; productId: number | null }[]) {
  const now = new Date();
  for (const u of uses) {
    await tx.update(customerCoupons).set({ usedOrderId: orderId, usedAt: now, usedDiscount: u.discount, usedProductId: u.productId }).where(eq(customerCoupons.id, u.id));
  }
}

/** 이 주문에 쓴 쿠폰 중 그 결제수단을 막는 쿠폰 이름 (없으면 null) */
export async function couponBlocksMethod(conn: Conn, orderId: number, method: string) {
  const rows = await conn
    .select({ name: coupons.name, payMethods: coupons.payMethods })
    .from(customerCoupons)
    .innerJoin(coupons, eq(coupons.id, customerCoupons.couponId))
    .where(eq(customerCoupons.usedOrderId, orderId));
  return rows.find((r) => r.payMethods.length > 0 && !r.payMethods.includes(method))?.name ?? null;
}

/** 결제 전에 취소·만료된 주문의 쿠폰을 돌려준다 (만료일은 그대로) */
export async function releaseOrderCoupons(tx: Conn, orderId: number) {
  await tx.update(customerCoupons).set({ usedOrderId: null, usedAt: null, usedDiscount: 0, usedProductId: null }).where(eq(customerCoupons.usedOrderId, orderId));
}

// ---------------------------------------------------------------- 쿠폰존 (다운로드)

async function lastPaidAt(conn: Conn, customerId: number) {
  const [r] = await conn.select({ t: sql<Date | null>`max(${orders.paidAt})` }).from(orders).where(and(eq(orders.customerId, customerId), sql`${orders.status} not in ('cancelled','expired')`));
  return r?.t ? new Date(r.t) : null;
}

/** 다운로드 쿠폰 목록. customerId 가 있으면 받을 수 있는지도 */
export async function listDownloadable(customerId: number | null) {
  const now = new Date();
  const list = (
    await db
      .select({
        c: coupons,
        issued: sql<number>`(select count(*)::int from ${customerCoupons} where customer_coupons.coupon_id = ${COUPON_ID})`,
      })
      .from(coupons)
      .where(and(eq(coupons.issueType, "down"), eq(coupons.active, true), isNull(coupons.deletedAt), or(isNull(coupons.showAt), lte(coupons.showAt, now))))
      .orderBy(desc(coupons.createdAt))
  ).filter(({ c }) => issuable(c, now));
  const mine = customerId
    ? await db.select({ couponId: customerCoupons.couponId, used: customerCoupons.usedOrderId }).from(customerCoupons).where(eq(customerCoupons.customerId, customerId))
    : [];
  const last = customerId ? await lastPaidAt(db, customerId) : null;
  return list.map(({ c, issued }) => {
    const held = mine.filter((m) => m.couponId === c.id);
    let state: "ok" | "have" | "soldout" | "notEligible" | "login" = "ok";
    if (held.length && !(c.reissue && held.every((h) => h.used))) state = "have";
    else if (c.issueLimit !== null && Number(issued) >= c.issueLimit) state = "soldout";
    else if (!customerId) state = "login";
    else if (c.downMode === "inactive" && last && last.getTime() > now.getTime() - c.inactiveDays * 86_400_000) state = "notEligible";
    return {
      id: c.id,
      name: c.name,
      description: c.description,
      summary: describeCoupon(c),
      period: c.periodMode === "fixed" ? { startsAt: c.startsAt, endsAt: c.endsAt } : { days: c.validDays },
      downMode: c.downMode,
      inactiveDays: c.inactiveDays,
      left: c.issueLimit !== null ? Math.max(0, c.issueLimit - Number(issued)) : null,
      state,
    };
  });
}

export async function downloadCoupon(customerId: number, couponId: number) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(7101, ${customerId})`);
    const [c] = await tx.select().from(coupons).where(eq(coupons.id, couponId));
    const now = new Date();
    if (!c || c.issueType !== "down" || !issuable(c, now) || (c.showAt && c.showAt > now)) throw notFound("받을 수 있는 쿠폰");
    const held = await tx.select({ used: customerCoupons.usedOrderId }).from(customerCoupons).where(and(eq(customerCoupons.couponId, c.id), eq(customerCoupons.customerId, customerId)));
    if (held.length && !(c.reissue && held.every((h) => h.used))) throw conflict("COUPON_ALREADY_ISSUED", "이미 받은 쿠폰입니다.");
    if (c.downMode === "inactive") {
      const last = await lastPaidAt(tx, customerId);
      if (last && last.getTime() > now.getTime() - c.inactiveDays * 86_400_000) throw conflict("COUPON_NOT_ELIGIBLE", `최근 ${c.inactiveDays}일 동안 구매하지 않은 회원만 받을 수 있습니다.`);
    }
    const id = await issueToCustomer(tx, c, customerId, `dl:${held.length + 1}`);
    if (!id) throw conflict("COUPON_ALREADY_ISSUED", "이미 받은 쿠폰입니다.");
    return c.name;
  });
}

// ---------------------------------------------------------------- 코드 입력

export const normalizeCode = (code: string) => code.trim().toUpperCase().replace(/\s+/g, "");

export async function registerCouponCode(customerId: number, code: string) {
  const norm = normalizeCode(code);
  if (!norm) throw badRequest("쿠폰 코드를 입력하세요.");
  return db.transaction(async (tx) => {
    const [c] = await tx.select().from(coupons).where(and(eq(coupons.code, norm), eq(coupons.issueType, "code")));
    if (!c || c.deletedAt) throw notFound("쿠폰 코드");
    if (!issuable(c)) throw conflict("COUPON_CLOSED", "발급이 끝난 쿠폰입니다.");
    const id = await issueToCustomer(tx, c, customerId, "code");
    if (!id) throw conflict("COUPON_ALREADY_ISSUED", "이미 받은 쿠폰입니다.");
    return c.name;
  });
}

// ---------------------------------------------------------------- 관리자

const kstDateTime = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "날짜와 시각을 입력하세요.")
  .transform((v) => new Date(`${v}:00+09:00`));
const optDateTime = z.union([z.literal("").transform(() => null), kstDateTime]).nullable().optional().default(null);

export const couponInput = z
  .object({
    name: z.string().trim().min(1, "쿠폰 이름을 입력하세요.").max(60),
    description: z.string().trim().max(200).default(""),
    active: z.boolean().default(true),
    /** shipping = 배송비 무료 (할인 값 없음. 주문서 쿠폰으로만 쓴다) */
    kind: z.enum(["amount", "percent", "shipping"]),
    value: z.coerce.number().int().min(0).max(10_000_000).default(0),
    maxDiscount: z.coerce.number().int().min(0).max(10_000_000).default(0),
    truncUnit: z.coerce.number().pipe(z.union([z.literal(1), z.literal(10), z.literal(100), z.literal(1000)])).default(1),
    issueType: z.enum(["target", "cond", "down", "regular", "code"]),
    targetMode: z.enum(["all", "members"]).default("all"),
    targetCustomerIds: z.array(z.coerce.number().int().positive()).max(10_000).default([]),
    cond: z.enum(["join", "order", "delivered", "first", "qty", "review"]).nullable().default(null),
    condQty: z.coerce.number().int().min(2).max(999).default(2),
    downMode: z.enum(["member", "inactive"]).default("member"),
    inactiveDays: z.coerce.number().int().min(1).max(3650).default(90),
    reissue: z.boolean().default(false),
    regMonths: z.coerce.number().int().min(1).max(12).default(1),
    regDay: z.coerce.number().int().min(1).max(31).default(1),
    regHour: z.coerce.number().int().min(0).max(23).default(8),
    regMinute: z.coerce.number().int().min(0).max(59).default(0),
    regQty: z.coerce.number().int().min(1).max(10).default(1),
    showAt: optDateTime,
    code: z.string().trim().max(30).default(""),
    issueLimit: z.coerce.number().int().min(1).max(10_000_000).nullable().default(null),
    issueUntil: optDateTime,
    periodMode: z.enum(["fixed", "days"]).default("days"),
    startsAt: optDateTime,
    endsAt: optDateTime,
    validDays: z.coerce.number().int().min(1).max(3650).default(30),
    scope: z.enum(["order", "item"]).default("order"),
    productMode: z.enum(["all", "items", "exclude"]).default("all"),
    productIds: z.array(z.coerce.number().int().positive()).max(2000).default([]),
    categoryMode: z.enum(["all", "in", "ex"]).default("all"),
    categoryIds: z.array(z.string().min(1)).max(200).default([]),
    minMode: z.enum(["none", "order", "item"]).default("none"),
    minOrder: z.coerce.number().int().min(0).max(100_000_000).default(0),
    calcBase: z.enum(["before", "after"]).default("before"),
    sameLimit: z.coerce.number().int().min(1).max(99).default(1),
    payMethods: z.array(z.enum(ALL_PAYMENT_METHODS)).default([]),
  })
  .superRefine((c, ctx) => {
    const bad = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
    if (c.kind !== "shipping" && c.value < 1) bad("value", "할인 값을 입력하세요.");
    if (c.kind === "percent" && c.value > 99) bad("value", "할인율은 1~99% 로 입력하세요.");
    if (c.issueType === "cond" && !c.cond) bad("cond", "발급 조건을 고르세요.");
    if (c.issueType === "target" && c.targetMode === "members" && !c.targetCustomerIds.length) bad("targetCustomerIds", "쿠폰을 줄 회원을 고르세요.");
    if (c.issueType === "code" && !/^[A-Z0-9_-]{4,30}$/.test(normalizeCode(c.code))) bad("code", "코드는 영문 대문자·숫자 4~30자로 입력하세요.");
    if (c.periodMode === "fixed") {
      if (!c.startsAt || !c.endsAt) bad("endsAt", "사용 기간의 시작과 끝을 입력하세요.");
      else if (c.endsAt <= c.startsAt) bad("endsAt", "사용 기간의 끝이 시작보다 뒤여야 합니다.");
    }
    if (c.productMode !== "all" && !c.productIds.length) bad("productIds", "상품을 고르세요.");
    if (c.categoryMode !== "all" && !c.categoryIds.length) bad("categoryIds", "분류를 고르세요.");
    if (c.minMode !== "none" && c.minOrder <= 0) bad("minOrder", "최소 금액을 입력하세요.");
  });
export type CouponInput = z.infer<typeof couponInput>;

function couponValues(i: CouponInput) {
  return {
    name: i.name,
    description: i.description,
    active: i.active,
    kind: i.kind,
    // 배송비 무료 쿠폰은 할인 값이 없다 (DB 제약 value > 0 때문에 1 로 둔다)
    value: i.kind === "shipping" ? 1 : i.value,
    maxDiscount: i.kind === "percent" ? i.maxDiscount : 0,
    truncUnit: i.kind === "percent" ? i.truncUnit : 1,
    issueType: i.issueType,
    targetMode: i.targetMode,
    targetCustomerIds: i.issueType === "target" && i.targetMode === "members" ? [...new Set(i.targetCustomerIds)] : [],
    cond: i.issueType === "cond" ? i.cond : null,
    condQty: i.condQty,
    downMode: i.downMode,
    inactiveDays: i.inactiveDays,
    reissue: i.reissue,
    regMonths: i.regMonths,
    regDay: i.regDay,
    regHour: i.regHour,
    regMinute: i.regMinute,
    regQty: i.regQty,
    showAt: i.issueType === "target" || i.issueType === "down" ? i.showAt : null,
    code: i.issueType === "code" ? normalizeCode(i.code) : null,
    issueLimit: i.issueType === "down" || i.issueType === "code" ? i.issueLimit : null,
    issueUntil: i.periodMode === "days" ? i.issueUntil : null,
    periodMode: i.periodMode,
    startsAt: i.periodMode === "fixed" ? i.startsAt : null,
    endsAt: i.periodMode === "fixed" ? i.endsAt : null,
    validDays: i.validDays,
    scope: i.kind === "shipping" ? "order" : i.scope,
    productMode: i.productMode,
    categoryMode: i.categoryMode,
    categoryIds: i.categoryMode === "all" ? [] : [...new Set(i.categoryIds)],
    minMode: i.minMode,
    minOrder: i.minMode === "none" ? 0 : i.minOrder,
    calcBase: i.calcBase,
    sameLimit: i.sameLimit,
    payMethods: [...new Set(i.payMethods)],
  };
}

async function writeProducts(tx: Tx, couponId: number, i: CouponInput) {
  await tx.delete(couponProducts).where(eq(couponProducts.couponId, couponId));
  if (i.productMode === "all") return;
  const ids = [...new Set(i.productIds)];
  const found = await tx.select({ id: products.id }).from(products).where(inArray(products.id, ids));
  if (found.length !== ids.length) throw badRequest("없는 상품이 있습니다.");
  await tx.insert(couponProducts).values(ids.map((productId) => ({ couponId, productId })));
}

async function assertCategories(tx: Tx, ids: string[]) {
  if (!ids.length) return;
  const found = await tx.select({ id: categories.id }).from(categories).where(inArray(categories.id, ids));
  if (found.length !== new Set(ids).size) throw badRequest("없는 분류가 있습니다.");
}

const DUP_CODE = (e: unknown) => (e as { code?: string; cause?: { code?: string } })?.cause?.code === "23505" || (e as { code?: string })?.code === "23505";

export async function createCoupon(i: CouponInput) {
  try {
    const row = await db.transaction(async (tx) => {
      await assertCategories(tx, i.categoryIds);
      const [row] = await tx.insert(coupons).values(couponValues(i)).returning();
      await writeProducts(tx, row.id, i);
      return row;
    });
    if (row.issueType === "target") await runTarget(row, new Date());
    return row;
  } catch (e) {
    if (DUP_CODE(e)) throw conflict("DUPLICATE_CODE", "이미 쓰고 있는 쿠폰 코드입니다.");
    throw e;
  }
}

/** 틀 수정. 발급 방식은 바꿀 수 없다. 고정 기간은 안 쓴 발급분에도 다시 적는다 */
export async function updateCoupon(id: number, i: CouponInput) {
  try {
    const row = await db.transaction(async (tx) => {
      const [old] = await tx.select().from(coupons).where(eq(coupons.id, id)).for("update");
      if (!old || old.deletedAt) throw notFound("쿠폰");
      if (old.issueType !== i.issueType) throw badRequest("발급 방식은 바꿀 수 없습니다. 새 쿠폰을 만드세요.");
      if (old.issueType === "cond" && old.cond !== i.cond) throw badRequest("발급 조건은 바꿀 수 없습니다. 새 쿠폰을 만드세요.");
      await assertCategories(tx, i.categoryIds);
      const v = couponValues(i);
      // 이미 한 번 발급한 대상자 지정 쿠폰은 대상·시각을 바꾸지 않는다
      if (old.targetIssuedAt) Object.assign(v, { targetMode: old.targetMode, targetCustomerIds: old.targetCustomerIds, showAt: old.showAt });
      const [row] = await tx.update(coupons).set(v).where(eq(coupons.id, id)).returning();
      await writeProducts(tx, id, i);
      if (row.periodMode === "fixed" && row.startsAt && row.endsAt) {
        await tx
          .update(customerCoupons)
          .set({ startsAt: row.startsAt, expiresAt: row.endsAt })
          .where(and(eq(customerCoupons.couponId, id), isNull(customerCoupons.usedOrderId)));
      }
      return row;
    });
    if (row.issueType === "target") await runTarget(row, new Date());
    return row;
  } catch (e) {
    if (DUP_CODE(e)) throw conflict("DUPLICATE_CODE", "이미 쓰고 있는 쿠폰 코드입니다.");
    throw e;
  }
}

export async function setCouponActive(id: number, active: boolean) {
  const updated = await db.update(coupons).set({ active }).where(and(eq(coupons.id, id), isNull(coupons.deletedAt))).returning({ id: coupons.id });
  if (!updated.length) throw notFound("쿠폰");
}

/** 지우기: 안 쓴 쿠폰은 회수하고, 쓴 기록이 있으면 틀은 숨겨 둔다 */
export async function deleteCoupon(id: number) {
  return db.transaction(async (tx) => {
    const [c] = await tx.select().from(coupons).where(eq(coupons.id, id)).for("update");
    if (!c || c.deletedAt) throw notFound("쿠폰");
    const revoked = await tx.delete(customerCoupons).where(and(eq(customerCoupons.couponId, id), isNull(customerCoupons.usedOrderId))).returning({ id: customerCoupons.id });
    const [{ used }] = await tx.select({ used: sql<number>`count(*)::int` }).from(customerCoupons).where(eq(customerCoupons.couponId, id));
    if (Number(used) === 0) await tx.delete(coupons).where(eq(coupons.id, id));
    else await tx.update(coupons).set({ deletedAt: new Date(), active: false, code: null }).where(eq(coupons.id, id));
    return { revoked: revoked.length };
  });
}

export async function listAdminCoupons() {
  return db
    .select({
      c: coupons,
      issued: sql<number>`(select count(*)::int from ${customerCoupons} where customer_coupons.coupon_id = ${COUPON_ID})`,
      used: sql<number>`(select count(*)::int from ${customerCoupons} where customer_coupons.coupon_id = ${COUPON_ID} and ${customerCoupons.usedOrderId} is not null)`,
      discount: sql<number>`(select coalesce(sum(${customerCoupons.usedDiscount}), 0)::int from ${customerCoupons} where customer_coupons.coupon_id = ${COUPON_ID} and ${customerCoupons.usedOrderId} is not null)`,
    })
    .from(coupons)
    .where(isNull(coupons.deletedAt))
    .orderBy(desc(coupons.createdAt));
}

export async function getAdminCoupon(id: number) {
  const [c] = await db.select().from(coupons).where(and(eq(coupons.id, id), isNull(coupons.deletedAt)));
  if (!c) return null;
  const picked = await db
    .select({ id: products.id, name: products.name })
    .from(couponProducts)
    .innerJoin(products, eq(products.id, couponProducts.productId))
    .where(eq(couponProducts.couponId, id));
  const targets = c.targetCustomerIds.length
    ? await db.select({ id: customers.id, name: customers.name, email: sql<string>`coalesce(${customers.email}, '')` }).from(customers).where(inArray(customers.id, c.targetCustomerIds))
    : [];
  return { c, products: picked, targets };
}

/** 관리자 검색 (쿠폰 범위·대상 고르기용) */
export async function searchProductsForCoupon(q: string) {
  const like = `%${q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
  return db
    .select({ id: products.id, name: products.name, price: products.price, status: products.status })
    .from(products)
    .where(or(sql`${products.name} ilike ${like}`, sql`${products.code} ilike ${like}`, /^\d+$/.test(q) ? eq(products.id, Number(q)) : undefined))
    .orderBy(desc(products.id))
    .limit(40);
}

export async function searchCustomersForCoupon(q: string) {
  const like = `%${q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
  const digits = q.replace(/\D/g, "");
  return db
    .select({ id: customers.id, name: customers.name, email: sql<string>`coalesce(${customers.email}, '')` })
    .from(customers)
    .where(
      and(
        isNull(customers.withdrawnAt),
        or(sql`${customers.name} ilike ${like}`, sql`${customers.email} ilike ${like}`, digits.length >= 4 ? sql`${customers.phone} like ${`%${digits}%`}` : undefined),
      ),
    )
    .orderBy(desc(customers.id))
    .limit(40);
}

/** 관리자가 회원 한 명에게 지급 (틀의 발급 방식과 무관, 매번 새 장) */
export async function giveCoupon(adminId: number, couponId: number, customerId: number) {
  await db.transaction(async (tx) => {
    const [c] = await tx.select().from(coupons).where(eq(coupons.id, couponId));
    if (!c || c.deletedAt) throw notFound("쿠폰");
    if (c.periodMode === "fixed" && c.endsAt && c.endsAt <= new Date()) throw conflict("COUPON_CLOSED", "사용 기간이 끝난 쿠폰입니다.");
    const [m] = await tx.select({ withdrawnAt: customers.withdrawnAt }).from(customers).where(eq(customers.id, customerId));
    if (!m || m.withdrawnAt) throw notFound("회원");
    await tx
      .insert(customerCoupons)
      .values({ couponId: c.id, customerId, ref: `admin:${Date.now()}`, issuedBy: adminId, ...periodOf(c) });
  });
}

/** 관리자가 회수 (안 쓴 쿠폰만) */
export async function revokeCustomerCoupon(customerId: number, customerCouponId: number) {
  const deleted = await db
    .delete(customerCoupons)
    .where(and(eq(customerCoupons.id, customerCouponId), eq(customerCoupons.customerId, customerId), isNull(customerCoupons.usedOrderId)))
    .returning({ id: customerCoupons.id });
  if (!deleted.length) throw conflict("COUPON_NOT_REVOCABLE", "이미 사용했거나 없는 쿠폰입니다.");
}

/** 회원 상세에서 고를 수 있는 쿠폰 틀 */
export const listGivableCoupons = () =>
  db.select({ id: coupons.id, name: coupons.name }).from(coupons).where(isNull(coupons.deletedAt)).orderBy(desc(coupons.createdAt));

