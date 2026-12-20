// 회원 관리 (관리자)
import { and, count, desc, eq, ilike, isNotNull, isNull, or, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { marketingConsent } from "@/lib/marketing-consent";
import { listCustomerCoupons } from "../coupons";
import { listCustomerOrders } from "../customer/orders";
import { gradeStats, listGrades } from "../grades";
import { AppError, badRequest, notFound } from "../errors";
import { normalizePhone } from "../orders";
import { listPointLedger, pointBalance } from "../points";
import type { Admin } from "./auth";
import { csvCell } from "./order-files";

const { customers, orders, payments, pointLedger } = schema;

export const MEMBER_PAGE_SIZE = 30;

/** 결제가 끝난 주문 (취소·만료·결제 대기 제외) */
const PAID = sql`(${orders.paidAt} is not null)`;

export async function listMembers(opts: { q?: string; status?: string; marketing?: boolean; page?: number; pageSize?: number }) {
  const where: SQL[] = [];
  if (opts.status === "withdrawn") where.push(isNotNull(customers.withdrawnAt));
  else if (opts.status !== "all") where.push(isNull(customers.withdrawnAt));
  if (opts.marketing) where.push(isNotNull(customers.marketingAgreedAt));
  if (opts.q) {
    const q = opts.q.trim();
    const digits = normalizePhone(q);
    const id = Number(q);
    where.push(
      or(
        ilike(customers.name, `%${q}%`),
        ilike(customers.email, `%${q}%`),
        digits.length >= 4 ? ilike(customers.phone, `%${digits}%`) : undefined,
        Number.isInteger(id) && id > 0 ? eq(customers.id, id) : undefined,
      )!,
    );
  }
  const cond = where.length ? and(...where) : undefined;
  const page = Math.max(1, opts.page ?? 1);
  const cid = sql`${sql.identifier("customers")}.${sql.identifier("id")}`;
  // 한 테이블만 고르는 쿼리에서는 drizzle 이 컬럼에 테이블 이름을 붙이지 않는다. 조인한 서브쿼리는 직접 붙인다
  const col = (t: string, c: string) => sql`${sql.identifier(t)}.${sql.identifier(c)}`;
  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        id: customers.id,
        name: customers.name,
        email: customers.email,
        phone: customers.phone,
        createdAt: customers.createdAt,
        lastLoginAt: customers.lastLoginAt,
        withdrawnAt: customers.withdrawnAt,
        marketing: sql<boolean>`${customers.marketingAgreedAt} is not null`,
        // 이메일·문자 따로. 나누기 전에 동의한 회원(예전 칸만 채워짐)은 둘 다 동의로 본다 (lib/marketing-consent.ts 와 같은 규칙)
        marketingEmail: sql<boolean>`(${customers.marketingEmailAgreedAt} is not null or (${customers.marketingAgreedAt} is not null and ${customers.marketingSmsAgreedAt} is null))`,
        marketingSms: sql<boolean>`(${customers.marketingSmsAgreedAt} is not null or (${customers.marketingAgreedAt} is not null and ${customers.marketingEmailAgreedAt} is null))`,
        gradeName: sql<string | null>`(select g.name from customer_grades g where g.id = ${sql.identifier("customers")}.${sql.identifier("grade_id")})`,
        gradeLocked: customers.gradeLocked,
        orderCount: sql<number>`(select count(*)::int from ${orders} where ${orders.customerId} = ${cid} and ${PAID})`,
        // 결제 금액 − 환불 금액
        spent: sql<number>`(
          select coalesce(sum(${col("payments", "amount")} - ${col("payments", "cancelled_amount")}), 0)::int
          from ${payments} join ${orders} on ${col("orders", "id")} = ${col("payments", "order_id")}
          where ${col("orders", "customer_id")} = ${cid}
        )`,
        points: sql<number>`(
          select coalesce(sum(${pointLedger.delta}), 0)::int from ${pointLedger}
          where ${pointLedger.customerId} = ${cid} and ${pointLedger.availableAt} <= now()
        )`,
      })
      .from(customers)
      .where(cond)
      .orderBy(desc(customers.createdAt))
      .limit(opts.pageSize ?? MEMBER_PAGE_SIZE)
      .offset((page - 1) * (opts.pageSize ?? MEMBER_PAGE_SIZE)),
    db.select({ total: count() }).from(customers).where(cond),
  ]);
  return { rows, total, page, pages: Math.max(1, Math.ceil(total / MEMBER_PAGE_SIZE)) };
}

export async function getMember(id: number) {
  const [m] = await db.select().from(customers).where(eq(customers.id, id));
  if (!m) return null;
  const [balance, orderList, ledger, coupons, grades, stats] = await Promise.all([
    pointBalance(id),
    listCustomerOrders(id),
    listPointLedger(id, 100),
    listCustomerCoupons(id),
    listGrades(),
    gradeStats(db, id),
  ]);
  return {
    id: m.id,
    name: m.name,
    email: m.email,
    phone: m.phone,
    createdAt: m.createdAt,
    lastLoginAt: m.lastLoginAt,
    withdrawnAt: m.withdrawnAt,
    marketing: marketingConsent(m),
    termsAgreedAt: m.termsAgreedAt,
    joinedBy: m.kakaoId ? (m.passwordHash === "!" ? "카카오" : "이메일 (카카오 연결됨)") : "이메일",
    locked: !!m.lockedUntil && m.lockedUntil > new Date(),
    adminMemo: m.adminMemo,
    /** 회원 등급: 지금 등급·직접 지정 여부·구매 실적, 고를 수 있는 등급 목록 */
    grade: { gradeId: m.gradeId, locked: m.gradeLocked, stats, grades },
    balance,
    orders: orderList,
    ledger,
    coupons,
  };
}

export async function updateMember(id: number, input: { memo?: string; unlock?: boolean }) {
  const set: Partial<typeof customers.$inferInsert> = {};
  if (input.memo !== undefined) set.adminMemo = input.memo;
  if (input.unlock) Object.assign(set, { failedLogins: 0, lockedUntil: null });
  if (!Object.keys(set).length) return;
  const updated = await db.update(customers).set(set).where(eq(customers.id, id)).returning({ id: customers.id });
  if (!updated.length) throw notFound("회원");
}

/** 대시보드: 오늘 가입·전체·탈퇴 수와 최근 가입 5명 */
export async function memberSummary() {
  const start = new Date(`${new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10)}T00:00:00+09:00`);
  const [[c], recent] = await Promise.all([
    db
      .select({
        total: sql<number>`count(*) filter (where ${customers.withdrawnAt} is null)`.mapWith(Number),
        today: sql<number>`count(*) filter (where ${customers.createdAt} >= ${start})`.mapWith(Number),
        withdrawn: sql<number>`count(*) filter (where ${customers.withdrawnAt} is not null)`.mapWith(Number),
      })
      .from(customers),
    db
      .select({ id: customers.id, name: customers.name, email: customers.email, createdAt: customers.createdAt })
      .from(customers)
      .where(isNull(customers.withdrawnAt))
      .orderBy(desc(customers.createdAt))
      .limit(5),
  ]);
  return { ...c, recent };
}

export const MEMBER_EXPORT_MAX = 20_000;

/** 회원 CSV. 회원 관리 화면의 지금 조건 그대로 */
export async function exportMembersCsv(opts: { q?: string; status?: string; marketing?: boolean }) {
  const { rows } = await listMembers({ ...opts, page: 1, pageSize: MEMBER_EXPORT_MAX });
  const kst = (d: Date | null) => (d ? new Date(d.getTime() + 9 * 3_600_000).toISOString().slice(0, 16).replace("T", " ") : "");
  const header = ["회원번호", "이름", "이메일", "휴대폰", "가입일시", "마지막 로그인", "이메일 수신 동의", "문자 수신 동의", "결제 주문 수", "구매 금액", "적립금", "탈퇴일시", "등급"];
  const lines = rows.map((r) =>
    [r.id, r.name, r.email, r.phone, kst(r.createdAt), kst(r.lastLoginAt), r.marketingEmail ? "동의" : "", r.marketingSms ? "동의" : "", r.orderCount, r.spent, r.points, kst(r.withdrawnAt), r.gradeName ?? ""].map(csvCell).join(","),
  );
  return { csv: "﻿" + [header.map(csvCell).join(","), ...lines].join("\r\n") + "\r\n", count: rows.length };
}

export const memberCount = async () => {
  const [r] = await db.select({ n: count() }).from(customers).where(isNull(customers.withdrawnAt));
  return r.n;
};

/** 적립금·쿠폰처럼 돈과 같은 혜택은 대표 관리자만 */
export function requireOwner(admin: Admin, what: string) {
  if (admin.role !== "owner") throw new AppError(403, "OWNER_ONLY", `${what}은(는) 대표 관리자(owner)만 할 수 있습니다.`);
}

export async function memberIdOf(ctx: { params: Promise<{ id: string }> }) {
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id) || id <= 0) throw badRequest("잘못된 회원 번호입니다.");
  return id;
}
