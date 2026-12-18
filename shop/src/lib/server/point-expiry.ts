// 적립금 유효기간.
// - 적립 행(delta > 0)마다 expires_at 이 있다 (points.ts addPoints 가 설정의 유효기간으로 찍는다. null = 소멸 없음).
// - 쓴 적립금은 '먼저 소멸하는 적립부터' 쓴 것으로 본다 (소멸 없는 적립은 맨 나중). 원장을 처음부터 다시 따라가며 적립 행마다 남은 금액을 구한다 (replayLedger).
// - 기한이 지난 적립 행에 남은 금액이 있으면 그만큼을 'expire' 행 하나로 뺀다 (ref exp:{적립 행 id}). 같은 행을 두 번 빼지 않는다.
// - 소멸 7일 전에 안내 메일을 한 번 보낸다. 보냈는지는 mail_logs 로 확인한다 (같은 주소로 7일 안에 다시 보내지 않는다).
import { and, eq, gt, inArray, isNull, lte, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { lastCronSuccess } from "./cron";
import { button, esc, kst, layout, plain, rows, won } from "./mail/layout";
import { mailConfigured, sendMail, siteUrl } from "./mail/send";
import { addPoints, lockCustomer } from "./points";

const { pointLedger, customers } = schema;

const DAY_MS = 86_400_000;
export const POINT_EXPIRE_CRON_JOB = "points.expire";
/** 마이페이지에 '곧 소멸'로 알리는 기간 (일) */
export const EXPIRING_SOON_DAYS = 30;
/** 안내 메일을 보내는 시점: 소멸 며칠 전부터 */
export const EXPIRY_NOTICE_DAYS = 7;
/** 한 번에 보내는 안내 메일 수 (나머지는 다음 실행 때) */
const NOTICE_BATCH = 100;
/** 연달아 이만큼 실패하면 발송 서비스 문제로 보고 이번 실행을 멈춘다 */
const STOP_AFTER_FAILS = 3;

export const expireRef = (earnRowId: number) => `exp:${earnRowId}`;

export type LedgerRow = { id: number; delta: number; ref: string | null; availableAt: Date; expiresAt: Date | null; createdAt: Date };
/** 적립 행 하나와 그 행에 아직 남은 금액 */
export type PointLot = { id: number; amount: number; left: number; expiresAt: Date | null; /** 이미 만료 처리한 행 */ expired: boolean };

/**
 * 원장을 기록된 순서대로 따라가며 적립 행마다 남은 금액을 구한다.
 * - 빼는 행은 먼저 소멸하는 적립부터 쓴다 (소멸 없는 적립은 맨 나중, 같으면 먼저 쌓인 것부터). 그때 아직 쓸 수 없던 적립은 뒤로 미룬다.
 * - 회수 행(후기·구매 적립 회수)은 같은 ref 의 적립에서 먼저 빼고, 만료 행(exp:{id})은 그 적립 행에서 뺀다.
 * - 적립보다 많이 뺀 만큼은 빚(debt)으로 두고 다음 적립에서 먼저 갚는다. 그래서 남은 금액의 합 − 빚 = delta 합계(잔액)가 늘 맞는다.
 */
export function replayLedger(ledger: LedgerRow[]): { lots: PointLot[]; debt: number } {
  type Lot = PointLot & { ref: string | null; availableAt: Date };
  const lots: Lot[] = [];
  let debt = 0;
  const take = (lot: Lot, need: number) => {
    const n = Math.min(lot.left, need);
    lot.left -= n;
    return need - n;
  };
  for (const r of [...ledger].sort((a, b) => a.id - b.id)) {
    if (r.delta > 0) {
      const lot: Lot = { id: r.id, amount: r.delta, left: r.delta, expiresAt: r.expiresAt, expired: false, ref: r.ref, availableAt: r.availableAt };
      const pay = Math.min(debt, lot.left);
      lot.left -= pay;
      debt -= pay;
      lots.push(lot);
      continue;
    }
    let need = -r.delta;
    if (r.ref?.startsWith("exp:")) {
      const lot = lots.find((l) => l.id === Number(r.ref!.slice(4)));
      if (lot) {
        lot.expired = true;
        need = take(lot, need);
      }
    } else if (r.ref) {
      for (let i = lots.length - 1; i >= 0 && need > 0; i--) if (lots[i].ref === r.ref) need = take(lots[i], need);
    }
    if (need > 0) {
      const at = r.createdAt.getTime();
      const pending = (l: Lot) => (l.availableAt.getTime() > at ? 1 : 0);
      const order = lots
        .filter((l) => l.left > 0)
        .sort((a, b) => pending(a) - pending(b) || (a.expiresAt?.getTime() ?? Infinity) - (b.expiresAt?.getTime() ?? Infinity) || a.id - b.id);
      for (const lot of order) {
        if (need <= 0) break;
        need = take(lot, need);
      }
    }
    debt += need;
  }
  return { lots: lots.map(({ id, amount, left, expiresAt, expired }) => ({ id, amount, left, expiresAt, expired })), debt };
}

const ledgerCols = { id: pointLedger.id, customerId: pointLedger.customerId, delta: pointLedger.delta, ref: pointLedger.ref, availableAt: pointLedger.availableAt, expiresAt: pointLedger.expiresAt, createdAt: pointLedger.createdAt };

/** until 까지 소멸하는(이미 기한이 지났지만 아직 처리 전인 것 포함) 적립의 남은 금액과 가장 이른 소멸 시각 */
function expiringOf(lots: PointLot[], until: Date) {
  let amount = 0;
  let firstAt: Date | null = null;
  for (const l of lots) {
    if (!l.expiresAt || l.expired || l.left <= 0 || l.expiresAt > until) continue;
    amount += l.left;
    if (!firstAt || l.expiresAt < firstAt) firstAt = l.expiresAt;
  }
  return { amount, firstAt };
}

/** 회원의 적립금 중 days 일 안에 소멸할 금액 (마이페이지 안내용. 읽기만 한다) */
export async function pointsExpiringSoon(customerId: number, days = EXPIRING_SOON_DAYS, now = new Date()) {
  const ledger = await db.select(ledgerCols).from(pointLedger).where(eq(pointLedger.customerId, customerId));
  // 유효기간이 있는 적립이 하나도 없으면 따져 볼 것이 없다
  if (!ledger.some((r) => r.delta > 0 && r.expiresAt)) return { amount: 0, firstAt: null };
  return expiringOf(replayLedger(ledger).lots, new Date(now.getTime() + days * DAY_MS));
}

/** 아직 만료 처리하지 않은(exp 행이 없는) 적립 행인가. 한 테이블만 고르는 쿼리에서는 drizzle 이 컬럼에 테이블 이름을 붙이지 않아 직접 적는다 */
const notExpiredYet = sql`not exists (select 1 from point_ledger x where x.customer_id = "point_ledger"."customer_id" and x.ref = 'exp:' || "point_ledger"."id")`;

export type ExpireResult = { customers: number; rows: number; amount: number };

/**
 * 기한이 지난 적립금을 소멸시킨다. 적립 행마다 남은 금액만큼 'expire' 행 하나 (ref exp:{적립 행 id}).
 * 여러 번 돌려도 같은 행을 두 번 빼지 않고, 잔액이 0 아래로 내려가지 않는다.
 * since 를 주면 그 뒤에 기한이 지난 적립만 본다 (이미 다 써서 뺄 것이 없는 옛 적립을 매번 다시 보지 않게). 없으면 전부.
 */
export async function expirePoints(now = new Date(), opts: { since?: Date | null } = {}): Promise<ExpireResult> {
  const due = await db
    .selectDistinct({ customerId: pointLedger.customerId })
    .from(pointLedger)
    .where(and(gt(pointLedger.delta, 0), lte(pointLedger.expiresAt, now), opts.since ? gt(pointLedger.expiresAt, opts.since) : undefined, notExpiredYet));
  const out: ExpireResult = { customers: 0, rows: 0, amount: 0 };
  let failed = 0;
  for (const { customerId } of due) {
    try {
      const done = await db.transaction(async (tx) => {
        // 같은 회원의 적립금을 쓰는 주문·회수와 줄을 세운 뒤 원장을 읽는다
        await lockCustomer(tx, customerId);
        const ledger = await tx.select(ledgerCols).from(pointLedger).where(eq(pointLedger.customerId, customerId));
        const { lots, debt } = replayLedger(ledger);
        // 잔액 = 남은 금액의 합 − 빚. 이보다 많이 빼지 않는다
        let balance = lots.reduce((a, l) => a + l.left, 0) - debt;
        let rowCount = 0;
        let amount = 0;
        for (const lot of lots) {
          if (!lot.expiresAt || lot.expiresAt > now || lot.expired) continue;
          const cut = Math.min(lot.left, Math.max(0, balance));
          if (cut <= 0) continue;
          await addPoints(tx, { customerId, delta: -cut, kind: "expire", ref: expireRef(lot.id) });
          balance -= cut;
          rowCount++;
          amount += cut;
        }
        return { rowCount, amount };
      });
      if (done.rowCount) {
        out.customers++;
        out.rows += done.rowCount;
        out.amount += done.amount;
      }
    } catch (e) {
      failed++;
      console.error(`[points] 회원 #${customerId} 적립금 만료 처리 실패`, e);
    }
  }
  // 못 한 회원이 있으면 실패로 남겨 다음 실행이 같은 범위를 다시 보게 한다
  if (failed) throw new Error(`적립금 만료 처리에 실패한 회원이 ${failed}명 있습니다.`);
  return out;
}

async function buildNoticeMail(a: { name: string; amount: number; firstAt: Date }) {
  const link = `${siteUrl()}/mypage/points`;
  const info: [string, string][] = [
    ["소멸 예정", won(a.amount)],
    ["가장 빠른 소멸", kst(a.firstAt)],
  ];
  const html = await layout(
    "적립금이 곧 소멸됩니다",
    `<p style="margin:0 0 16px">${esc(a.name)} 님, 모아 두신 적립금 중 일부가 ${EXPIRY_NOTICE_DAYS}일 안에 유효기간이 끝납니다. 소멸되기 전에 주문할 때 사용해 보세요.</p>${rows(info)}<p style="margin:24px 0 0">${button(link, "내 적립금 보기")}</p>`,
  );
  const text = plain([`${a.name} 님, 모아 두신 적립금 중 일부가 ${EXPIRY_NOTICE_DAYS}일 안에 유효기간이 끝납니다.`, "", ...info.map(([k, v]) => `${k}: ${v}`), "", `내 적립금 보기: ${link}`]);
  return { subject: `[적립금 소멸 예정] ${won(a.amount)}이 곧 소멸됩니다`, html, text };
}

export type ExpiryNoticeResult = { sent: number; failed: number; note?: string };

/**
 * 소멸 예정 안내 메일. 7일 안에 소멸할 적립금이 남아 있는 회원에게 보낸다.
 * 같은 주소로 최근 7일 안에 보냈으면 다시 보내지 않고, 실패했으면 하루 뒤에 다시 보낸다 (mail_logs 로 확인).
 * 탈퇴 회원·이메일 없는 회원에게는 보내지 않는다. 메일 하나가 실패해도 던지지 않는다.
 */
export async function sendPointExpiryNotices(now = new Date()): Promise<ExpiryNoticeResult> {
  const out: ExpiryNoticeResult = { sent: 0, failed: 0 };
  // 발송 설정이 없는 운영 환경에서는 보내려 하지 않는다 (restock.ts 와 같은 규칙)
  if (process.env.NODE_ENV === "production" && !mailConfigured()) return { ...out, note: "메일 발송 설정이 없어 보내지 않았습니다." };
  const until = new Date(now.getTime() + EXPIRY_NOTICE_DAYS * DAY_MS);
  const recently = sql`exists (
    select 1 from mail_logs m
    where m.kind = 'points_expiring' and m.to_address = "customers"."email"
      and (m.created_at > ${new Date(now.getTime() - EXPIRY_NOTICE_DAYS * DAY_MS).toISOString()}::timestamptz and m.status <> 'failed'
        or m.created_at > ${new Date(now.getTime() - DAY_MS).toISOString()}::timestamptz)
  )`;
  const targets = await db
    .selectDistinct({ id: customers.id, name: customers.name, email: customers.email })
    .from(pointLedger)
    .innerJoin(customers, eq(customers.id, pointLedger.customerId))
    .where(and(gt(pointLedger.delta, 0), gt(pointLedger.expiresAt, now), lte(pointLedger.expiresAt, until), notExpiredYet, isNull(customers.withdrawnAt), sql`${customers.email} like '%@%'`, sql`not ${recently}`))
    .orderBy(customers.id);
  if (!targets.length) return out;

  // 대상 회원의 원장을 한 번에 읽어 회원별로 남은 금액을 따진다 (이미 다 쓴 적립이면 보내지 않는다)
  const byCustomer = new Map<number, LedgerRow[]>();
  for (let i = 0; i < targets.length; i += 500) {
    const ids = targets.slice(i, i + 500).map((t) => t.id);
    for (const r of await db.select(ledgerCols).from(pointLedger).where(inArray(pointLedger.customerId, ids))) {
      const list = byCustomer.get(r.customerId);
      if (list) list.push(r);
      else byCustomer.set(r.customerId, [r]);
    }
  }
  let streak = 0;
  for (const t of targets) {
    if (out.sent + out.failed >= NOTICE_BATCH || streak >= STOP_AFTER_FAILS) break;
    const soon = replayLedger(byCustomer.get(t.id) ?? []).lots.filter((l) => l.expiresAt && l.expiresAt > now);
    const { amount, firstAt } = expiringOf(soon, until);
    if (amount <= 0 || !firstAt || !t.email) continue;
    let status = "failed";
    try {
      status = await sendMail({ kind: "points_expiring", to: t.email, ...(await buildNoticeMail({ name: t.name, amount, firstAt })) });
    } catch (e) {
      console.error("[points] 소멸 예정 안내 메일 만들기 실패", e);
    }
    if (status === "failed") {
      out.failed++;
      streak++;
    } else {
      out.sent++;
      streak = 0;
    }
  }
  return out;
}

/** 자동 처리(크론)용: 만료 처리 + 소멸 예정 안내. 지난번 성공한 실행 뒤에 기한이 지난 적립만 본다 (하루 겹쳐서) */
export async function runPointExpiry(now = new Date()) {
  const last = await lastCronSuccess(POINT_EXPIRE_CRON_JOB);
  const expired = await expirePoints(now, { since: last ? new Date(last.getTime() - DAY_MS) : null });
  return { expired, notice: await sendPointExpiryNotices(now) };
}
