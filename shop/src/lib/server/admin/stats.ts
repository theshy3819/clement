import { and, gte, lt, sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { db, schema } from "@/lib/db";
import { PAY_SERIES, paySeriesOf } from "@/lib/sales-series";
import { getShippingPolicy } from "../settings";
import { csvCell } from "./order-files";
import { productThumbSql } from "../product-thumb";

const { orders } = schema;

/**
 * 매출현황. 한국 시간, '주문일' 기준.
 *
 * 주문을 넷으로 나눈다:
 * - 결제완료(ok): 입금·준비·배송·완료 → 순매출에 들어간다
 * - 입금대기(wait): 아직 돈이 안 들어온 주문 → 매출에 넣지 않고 따로 보여 준다
 * - 결제 후 취소(refund): 돈이 들어온 뒤 취소된 주문 (환불 대상) → 매출에서 뺀다
 * - 미결제 취소(drop): 결제창 이탈·무통장 미입금 자동취소 → 돈이 오가지 않았다
 *
 * 주문 한 건의 금액 (lib/server/order-flow.ts computeAmounts 와 같은 계산):
 * - 주문금액(ordered) = 모든 상품(판매가 × 수량) + 주문 당시 배송비 − 쿠폰
 * - 지금 금액(value)  = 취소·반품·품절·교환 전 상품을 뺀 상품 + 지금 배송비 + 교환 배송비 − 지금 쿠폰
 * - 받은 금액(collected) = 받은 금액 + 적립금 결제(돌려준 적립금 제외) − 환불액
 * - 순매출(net) = 결제완료 주문의 min(지금 금액, 받은 금액)
 *   → 부분취소(주문금액 − 지금 금액)와 미수금·추가 환불(지금 금액 − 받은 금액)이 빠진다. 적립금으로 낸 금액은 포함.
 *
 * 금액은 주문의 subtotal 이 아니라 주문상품 줄에서 다시 더한다 (관리자가 수량을 바꾼 주문도 빠지지 않게).
 */

export type StatsGroup = "day" | "week" | "month";
export type StatsRange = { from: string; to: string; group: StatsGroup };

const DAY = 86_400_000;
const MAX_DAYS: Record<StatsGroup, number> = { day: 366, week: 1100, month: 1830 };
const ymd = /^\d{4}-\d{2}-\d{2}$/;

/** 한국 날짜 문자열 (YYYY-MM-DD) */
export const kstDate = (d: Date) =>
  new Date(d.getTime() + 9 * 3600_000).toISOString().slice(0, 10);
const startOf = (date: string) => new Date(`${date}T00:00:00+09:00`);
export const addDays = (date: string, n: number) =>
  kstDate(new Date(startOf(date).getTime() + n * DAY));
const daysBetween = (from: string, to: string) =>
  Math.round((startOf(to).getTime() - startOf(from).getTime()) / DAY) + 1;
const validDay = (v: string | undefined): v is string =>
  !!v && ymd.test(v) && !Number.isNaN(startOf(v).getTime());

/**
 * 검색 조건 정리. 기본은 최근 30일. 잘못된 값은 기본값으로, 너무 긴 기간은 잘라 낸다.
 * 묶음을 고르지 않았으면 62일까지 일별, 400일까지 주별, 그보다 길면 월별
 */
export function parseStatsRange(
  input: { from?: string; to?: string; group?: string },
  now = new Date(),
): StatsRange {
  const today = kstDate(now);
  let to = validDay(input.to) ? input.to : today;
  if (to > today) to = today;
  let from = validDay(input.from) ? input.from : addDays(to, -29);
  if (from > to) [from, to] = [to, from];
  const days = daysBetween(from, to);
  const group: StatsGroup =
    input.group === "day" || input.group === "week" || input.group === "month"
      ? input.group
      : days <= 62
        ? "day"
        : days <= 400
          ? "week"
          : "month";
  if (days > MAX_DAYS[group]) from = addDays(to, -(MAX_DAYS[group] - 1));
  return { from, to, group };
}

/** 같은 길이의 바로 앞 기간 */
export function previousRange(r: StatsRange): StatsRange {
  const n = daysBetween(r.from, r.to);
  return { from: addDays(r.from, -n), to: addDays(r.from, -1), group: r.group };
}

const bounds = (r: Pick<StatsRange, "from" | "to">) => ({
  start: startOf(r.from),
  end: new Date(startOf(r.to).getTime() + DAY),
});
const inRange = (col: AnyPgColumn, r: Pick<StatsRange, "from" | "to">) => {
  const { start, end } = bounds(r);
  return and(gte(col, start), lt(col, end))!;
};
/** 한국 시간으로 일/월 묶음 키: 2026-12-09 / 2026-12 */
const bucket = (col: AnyPgColumn, group: "day" | "month") =>
  group === "day"
    ? sql<string>`to_char(${col} at time zone 'Asia/Seoul', 'YYYY-MM-DD')`
    : sql<string>`to_char(${col} at time zone 'Asia/Seoul', 'YYYY-MM')`;

const int = (e: SQL) => sql<number>`coalesce(${e}, 0)::bigint`.mapWith(Number);

/** 요일 (월=0 … 일=6) */
const weekday = (day: string) => (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
/** 그 날이 들어가는 묶음 키: 일 2026-12-09 / 주(그 주 월요일) 2026-12-07 / 월 2026-12 */
export const bucketKey = (day: string, group: StatsGroup) =>
  group === "month" ? day.slice(0, 7) : group === "week" ? addDays(day, -weekday(day)) : day;

// ---------------------------------------------------------------- 주문별 금액 (집계의 바탕)

type Policy = { baseFee: number; freeThreshold: number };

/**
 * 기간 안(주문일)의 주문마다 구분(cls)과 금액을 계산한 표. 모든 집계가 이 표 하나를 쓴다.
 * 배송비 정책은 주문에 저장된 당시 정책, 없으면 지금 정책 (settings.policyOf 와 같다).
 */
function orderFacts(r: Pick<StatsRange, "from" | "to">, p: Policy) {
  const { start, end } = bounds(r);
  return sql`(
    select o.id, o.order_no, o.created_at, o.status, o.payment_method, o.customer_id, o.orderer_name,
           o.coupon_discount as coupon, a.points_net, x.cls, x.gross, x.ordered, x.value,
           case when x.cls = 'ok' then greatest(0, least(x.value, x.collected)) else 0 end as net
      from orders o
      left join lateral (
        select count(*) as n,
               coalesce(sum(unit_price * quantity) filter (where status in ('pending_payment','paid','preparing','shipped','delivered','exchanged') and exchange_role is distinct from 'old'), 0) as normal,
               coalesce(sum(unit_price * quantity) filter (where status in ('cancelled','returned','soldout')), 0) as cancel
          from order_items where order_id = o.id
      ) i on true
      left join lateral (
        select coalesce(sum(delta), 0) as n from point_ledger
         where order_id = o.id and kind in ('order_use_cancel', 'refund')
      ) pr on true
      cross join lateral (
        select case when i.n > 0 then i.normal when o.status in ('cancelled','expired','returned') then 0 else o.subtotal end as normal,
               case when i.n > 0 then i.normal + i.cancel else o.subtotal end as items_all,
               case when jsonb_typeof(o.shipping_policy->'baseFee') = 'number'
                    then round((o.shipping_policy->>'baseFee')::numeric)::int else ${p.baseFee}::int end as base_fee,
               case when jsonb_typeof(o.shipping_policy->'baseFee') = 'number' and jsonb_typeof(o.shipping_policy->'freeThreshold') = 'number'
                    then round((o.shipping_policy->>'freeThreshold')::numeric)::int else ${p.freeThreshold}::int end as free_thr,
               greatest(0, o.points_used - least(o.points_used, greatest(pr.n, 0))) as points_net
      ) a
      cross join lateral (
        select case when a.normal > 0
                    then (case when a.free_thr = 0 or greatest(0, a.normal + o.exchange_adjust) >= a.free_thr then 0 else a.base_fee end) + o.remote_fee
                    else 0 end as ship_now,
               least(o.coupon_discount, a.normal) as coupon_now
      ) b
      cross join lateral (
        select a.normal + b.ship_now + o.extra_fee - b.coupon_now as value,
               a.items_all + o.shipping_fee + o.extra_fee as gross,
               a.items_all + o.shipping_fee + o.extra_fee - o.coupon_discount as ordered,
               o.receipt_price + a.points_net - o.refund_price as collected,
               case when o.status in ('cancelled','expired','returned')
                    then (case when o.paid_at is not null or o.receipt_price > 0 then 'refund' else 'drop' end)
                    when o.status = 'pending_payment' then 'wait'
                    else 'ok' end as cls
      ) x
     where o.created_at >= ${start} and o.created_at < ${end}
  ) f`;
}

const num = (v: unknown) => Number(v ?? 0);

/** 한 묶음(하루·한 주·한 달·기간 전체)의 숫자 */
export type SalesCell = {
  /** 결제완료 주문 수 */
  cnt: number;
  /** 순매출 */
  net: number;
  /** 순매출을 결제수단 계열로 나눈 것 (PAY_SERIES. 다 더하면 순매출) */
  card: number;
  bank: number;
  etc: number;
  /** 결제완료 주문의 할인 전 주문금액 (상품 + 배송비) */
  gross: number;
  /** 결제완료 주문의 쿠폰 할인 */
  coupon: number;
  /** 결제완료 주문의 주문금액 (할인 전 − 쿠폰) */
  ordered: number;
  /** 부분취소 (결제완료 주문 안에서 취소·반품·품절된 상품) */
  partCancel: number;
  /** 미수금·추가 환불 (지금 금액보다 덜 받았거나, 취소 금액보다 더 환불한 차액) */
  short: number;
  /** 적립금 결제 (순매출에 포함) */
  points: number;
  waitCnt: number;
  waitAmt: number;
  refundCnt: number;
  refundAmt: number;
  dropCnt: number;
  dropAmt: number;
};
export type StatsRow = SalesCell & { key: string };

const CELL_KEYS = [
  "cnt", "net", "card", "bank", "etc", "gross", "coupon", "ordered", "partCancel", "short", "points",
  "waitCnt", "waitAmt", "refundCnt", "refundAmt", "dropCnt", "dropAmt",
] as const satisfies readonly (keyof SalesCell)[];

const emptyCell = (): SalesCell => Object.fromEntries(CELL_KEYS.map((k) => [k, 0])) as SalesCell;
const addCell = (a: SalesCell, b: SalesCell) => {
  for (const k of CELL_KEYS) a[k] += b[k];
  return a;
};
const sumCells = (cells: SalesCell[]) => cells.reduce(addCell, emptyCell());

/** 결제수단 계열에 드는 코드 전체 (나머지 계열은 '이 목록에 없는 것') */
const SERIES_METHODS = PAY_SERIES.flatMap((s) => s.methods ?? []);
const methodList = (methods: readonly string[]) => sql.join(methods.map((m) => sql`${m}`), sql`, `);
/** 계열별 순매출 열 (pay_card, pay_bank, pay_etc). PAY_SERIES 목록에서 만든다 */
const PAY_SERIES_SQL = sql.join(
  PAY_SERIES.map((s) =>
    s.methods
      ? sql`sum(f.net) filter (where f.payment_method in (${methodList(s.methods)})) as ${sql.raw(`pay_${s.key}`)}`
      : sql`sum(f.net) filter (where f.payment_method not in (${methodList(SERIES_METHODS)})) as ${sql.raw(`pay_${s.key}`)}`,
  ),
  sql`, `,
);

/** 날짜별 집계 (주문이 있는 날만) */
async function dayCells(r: Pick<StatsRange, "from" | "to">, p: Policy) {
  const res = await db.execute<Record<string, string | number | null>>(sql`
    select to_char(f.created_at at time zone 'Asia/Seoul', 'YYYY-MM-DD') as day,
           count(*) filter (where f.cls = 'ok') as cnt,
           sum(f.net) as net,
           ${PAY_SERIES_SQL},
           sum(f.gross) filter (where f.cls = 'ok') as gross,
           sum(f.coupon) filter (where f.cls = 'ok') as coupon,
           sum(f.ordered) filter (where f.cls = 'ok') as ordered,
           sum(f.ordered - f.value) filter (where f.cls = 'ok') as part_cancel,
           sum(f.value - f.net) filter (where f.cls = 'ok') as short,
           sum(f.points_net) filter (where f.cls = 'ok') as points,
           count(*) filter (where f.cls = 'wait') as wait_cnt,
           sum(f.value) filter (where f.cls = 'wait') as wait_amt,
           count(*) filter (where f.cls = 'refund') as refund_cnt,
           sum(f.ordered) filter (where f.cls = 'refund') as refund_amt,
           count(*) filter (where f.cls = 'drop') as drop_cnt,
           sum(f.ordered) filter (where f.cls = 'drop') as drop_amt
      from ${orderFacts(r, p)}
     group by 1`);
  return new Map<string, SalesCell>(
    res.rows.map((x) => [
      String(x.day),
      {
        cnt: num(x.cnt),
        net: num(x.net),
        card: num(x.pay_card),
        bank: num(x.pay_bank),
        etc: num(x.pay_etc),
        gross: num(x.gross),
        coupon: num(x.coupon),
        ordered: num(x.ordered),
        partCancel: num(x.part_cancel),
        short: num(x.short),
        points: num(x.points),
        waitCnt: num(x.wait_cnt),
        waitAmt: num(x.wait_amt),
        refundCnt: num(x.refund_cnt),
        refundAmt: num(x.refund_amt),
        dropCnt: num(x.drop_cnt),
        dropAmt: num(x.drop_amt),
      },
    ]),
  );
}

/** 시간대별 결제완료 주문 수 (0시~23시) */
async function hourCounts(r: Pick<StatsRange, "from" | "to">, p: Policy) {
  const res = await db.execute<{ h: number; n: number }>(sql`
    select extract(hour from f.created_at at time zone 'Asia/Seoul')::int as h, count(*)::int as n
      from ${orderFacts(r, p)}
     where f.cls = 'ok'
     group by 1`);
  const hours = Array.from({ length: 24 }, () => 0);
  for (const x of res.rows) hours[num(x.h)] = num(x.n);
  return hours;
}

export const TOP_PRODUCTS = 10;

/** 많이 팔린 상품. 결제완료 주문의 취소·반품·품절이 아닌 상품, 금액은 판매가 × 수량 (주문 쿠폰·적립금은 나누지 않는다) */
async function topProducts(r: Pick<StatsRange, "from" | "to">) {
  const { start, end } = bounds(r);
  const res = await db.execute<Record<string, string | number | null>>(sql`
    select oi.product_id, coalesce(max(p.name), max(oi.product_name)) as name, max(${productThumbSql("p")}) as image_url,
           sum(oi.quantity) as quantity, sum(oi.unit_price * oi.quantity) as amount, count(distinct o.id) as orders
      from order_items oi
      join orders o on o.id = oi.order_id
      left join products p on p.id = oi.product_id
     where o.created_at >= ${start} and o.created_at < ${end}
       and o.status in ('paid','preparing','shipped','delivered')
       and oi.status not in ('cancelled','returned','soldout','pending_payment')
       and oi.exchange_role is distinct from 'old'
     group by oi.product_id
     order by amount desc, quantity desc, oi.product_id desc
     limit ${TOP_PRODUCTS}`);
  return res.rows.map((x) => ({
    productId: num(x.product_id),
    name: String(x.name ?? ""),
    imageUrl: x.image_url ? String(x.image_url) : null,
    quantity: num(x.quantity),
    amount: num(x.amount),
    orders: num(x.orders),
  }));
}

export const MEMBER_RANK_LIMIT = 100;

export type MemberRankRow = {
  customerId: number;
  /** 이름 (탈퇴 회원은 null) */
  name: string | null;
  /** 아이디로 보여 줄 이메일·닉네임 */
  label: string | null;
  cnt: number;
  net: number;
  refundCnt: number;
  /** 마지막 결제완료 주문일 (YYYY-MM-DD) */
  lastDay: string;
};

/** 회원별 매출 순위 (결제완료 주문 기준, 취소·입금대기 제외). 비회원 주문은 순위에서 빼고 합계만 준다 */
async function memberRank(r: Pick<StatsRange, "from" | "to">, p: Policy) {
  const [rank, sum] = await Promise.all([
    db.execute<Record<string, string | number | null>>(sql`
      select f.customer_id,
             max(case when c.withdrawn_at is null then c.name end) as name,
             max(case when c.withdrawn_at is null then coalesce(c.email, c.nickname) end) as label,
             count(*) filter (where f.cls = 'ok') as cnt,
             coalesce(sum(f.net), 0) as net,
             count(*) filter (where f.cls = 'refund') as refund_cnt,
             to_char(max(f.created_at) filter (where f.cls = 'ok') at time zone 'Asia/Seoul', 'YYYY-MM-DD') as last_day
        from ${orderFacts(r, p)}
        left join customers c on c.id = f.customer_id
       where f.customer_id is not null
       group by f.customer_id
      having count(*) filter (where f.cls = 'ok') > 0
       order by net desc, cnt desc, f.customer_id
       limit ${MEMBER_RANK_LIMIT}`),
    db.execute<Record<string, string | number | null>>(sql`
      select count(distinct f.customer_id) filter (where f.cls = 'ok') as buyers,
             count(*) filter (where f.cls = 'ok' and f.customer_id is null) as guest_cnt,
             coalesce(sum(f.net) filter (where f.customer_id is null), 0) as guest_net
        from ${orderFacts(r, p)}`),
  ]);
  const rows: MemberRankRow[] = rank.rows.map((x) => ({
    customerId: num(x.customer_id),
    name: x.name ? String(x.name) : null,
    label: x.label ? String(x.label) : null,
    cnt: num(x.cnt),
    net: num(x.net),
    refundCnt: num(x.refund_cnt),
    lastDay: String(x.last_day ?? ""),
  }));
  const s = sum.rows[0];
  return {
    rows,
    buyers: num(s?.buyers),
    guestCnt: num(s?.guest_cnt),
    guestNet: num(s?.guest_net),
    top10Net: rows.slice(0, 10).reduce((a, x) => a + x.net, 0),
  };
}

const policyNow = async (): Promise<Policy> => {
  const s = await getShippingPolicy();
  return { baseFee: s.baseFee, freeThreshold: s.freeThreshold };
};

export async function salesStats(r: StatsRange, now = new Date()) {
  const prev = previousRange(r);
  const today = kstDate(now);
  const p = await policyNow();
  const [days, prevDays, todayDays, hours, products, members] = await Promise.all([
    dayCells(r, p),
    dayCells(prev, p),
    dayCells({ from: today, to: today }, p),
    hourCounts(r, p),
    topProducts(r),
    memberRank(r, p),
  ]);
  // 주문이 없는 날도 0 으로 보여 주려고 기간의 모든 날을 돈다
  const buckets = new Map<string, SalesCell>();
  const dows = Array.from({ length: 7 }, () => 0);
  for (let d = r.from; d <= r.to; d = addDays(d, 1)) {
    const key = bucketKey(d, r.group);
    const cell = buckets.get(key) ?? emptyCell();
    const day = days.get(d);
    if (day) {
      addCell(cell, day);
      dows[weekday(d)] += day.cnt;
    }
    buckets.set(key, cell);
  }
  const rows: StatsRow[] = [...buckets].map(([key, cell]) => ({ key, ...cell }));
  return {
    range: r,
    prev,
    rows,
    totals: sumCells([...days.values()]),
    prevTotals: sumCells([...prevDays.values()]),
    todayKey: today,
    today: todayDays.get(today) ?? emptyCell(),
    hours,
    /** 요일별 결제완료 주문 수 (월~일) */
    dows,
    products,
    members,
  };
}

/** 객단가 = 순매출 ÷ 결제완료 주문 수 */
export const aovOf = (c: Pick<SalesCell, "net" | "cnt">) => (c.cnt ? Math.round(c.net / c.cnt) : 0);
/** 취소율 = 결제된 주문 중 취소된 비율 (결제 전 이탈은 뺀다) */
export const cancelRateOf = (c: Pick<SalesCell, "cnt" | "refundCnt">) =>
  c.cnt + c.refundCnt ? (c.refundCnt / (c.cnt + c.refundCnt)) * 100 : 0;

/** 기간별 상세 표를 CSV 로 (엑셀에서 한글이 깨지지 않게 UTF-8 BOM) */
export function statsCsv(rows: StatsRow[], totals: SalesCell) {
  const header = [
    "기간", "결제 주문", "순매출", ...PAY_SERIES.map((s) => s.label), "할인 전 주문금액", "쿠폰할인", "부분취소", "미수금·추가 환불",
    "적립금 결제", "입금대기 건수", "입금대기 금액", "결제 후 취소 건수", "결제 후 취소 금액", "미결제 취소 건수", "미결제 취소 금액",
  ];
  const line = (k: string, x: SalesCell) =>
    [
      k, x.cnt, x.net, ...PAY_SERIES.map((s) => x[s.key]), x.gross, x.coupon, x.partCancel, x.short,
      x.points, x.waitCnt, x.waitAmt, x.refundCnt, x.refundAmt, x.dropCnt, x.dropAmt,
    ]
      // 숫자는 그대로 (수식 방지 처리로 '-1000 처럼 바뀌지 않게)
      .map((v) => (typeof v === "number" ? String(v) : csvCell(v)))
      .join(",");
  return (
    "﻿" +
    [header.map(csvCell).join(","), ...rows.map((x) => line(x.key, x)), line("합계", totals)].join("\r\n") +
    "\r\n"
  );
}

// ---------------------------------------------------------------- 일일 매출 (그날 주문 목록)

export type DayOrderRow = {
  orderNo: string;
  createdAt: Date;
  status: string;
  paymentMethod: string;
  ordererName: string;
  customerId: number | null;
  cls: "ok" | "wait" | "refund" | "drop";
  gross: number;
  coupon: number;
  ordered: number;
  value: number;
  net: number;
  points: number;
};

/** 하루치 주문을 매출 계산 그대로 한 줄씩 (날짜별 숫자가 어떤 주문에서 나왔는지 확인용) */
export async function salesDay(dateInput: string | undefined, now = new Date()) {
  const today = kstDate(now);
  const date = validDay(dateInput) && dateInput <= today ? dateInput : today;
  const p = await policyNow();
  const res = await db.execute<Record<string, string | number | Date | null>>(sql`
    select f.order_no, f.created_at, f.status, f.payment_method, f.orderer_name, f.customer_id,
           f.cls, f.gross, f.coupon, f.ordered, f.value, f.net, f.points_net
      from ${orderFacts({ from: date, to: date }, p)}
     order by f.created_at desc, f.id desc`);
  const rows: DayOrderRow[] = res.rows.map((x) => ({
    orderNo: String(x.order_no),
    createdAt: new Date(x.created_at as string | Date),
    status: String(x.status),
    paymentMethod: String(x.payment_method),
    ordererName: String(x.orderer_name ?? ""),
    customerId: x.customer_id == null ? null : num(x.customer_id),
    cls: String(x.cls) as DayOrderRow["cls"],
    gross: num(x.gross),
    coupon: num(x.coupon),
    ordered: num(x.ordered),
    value: num(x.value),
    net: num(x.net),
    points: num(x.points_net),
  }));
  const cell = (await dayCells({ from: date, to: date }, p)).get(date) ?? emptyCell();
  return { date, prevDate: addDays(date, -1), nextDate: date < today ? addDays(date, 1) : null, rows, cell };
}

/** 빠른 기간 선택 */
export function statsPresets(now = new Date()) {
  const today = kstDate(now);
  const [y, m] = today.split("-").map(Number);
  const monthStart = `${today.slice(0, 7)}-01`;
  const prevMonthEnd = addDays(monthStart, -1);
  return [
    { label: "오늘", from: today, to: today },
    { label: "어제", from: addDays(today, -1), to: addDays(today, -1) },
    { label: "최근 7일", from: addDays(today, -6), to: today },
    { label: "최근 30일", from: addDays(today, -29), to: today },
    { label: "이번 달", from: monthStart, to: today },
    {
      label: "지난 달",
      from: `${prevMonthEnd.slice(0, 7)}-01`,
      to: prevMonthEnd,
    },
    { label: "올해", from: `${y}-01-01`, to: today, group: "month" as const },
    {
      label: "최근 12개월",
      from: `${m === 12 ? y : y - 1}-${String((m % 12) + 1).padStart(2, "0")}-01`,
      to: today,
      group: "month" as const,
    },
  ];
}

// ---------------------------------------------------------------- 상품판매순위 (itemsellrank)

/** 상품별 상태 칸 */
export const RANK_STATUSES = [
  ["pending_payment", "주문"],
  ["paid", "입금"],
  ["preparing", "준비"],
  ["shipped", "배송"],
  ["delivered", "완료"],
  ["cancelled", "취소"],
  ["returned", "반품"],
  ["soldout", "품절"],
  ["exchanged", "교환"],
] as const;
export type RankSort = "sold" | "amount" | "all" | (typeof RANK_STATUSES)[number][0];
export const RANK_PAGE_SIZE = 50;

/**
 * 상품판매순위. 주문일(한국 시간) 기준, 상품의 선택옵션 수량을 상태별로 센다 (추가옵션은 수량에서 뺀다).
 * - 판매 = 입금·준비·배송·완료·교환 (원본의 '합계'는 장바구니·취소까지 더해서 순위가 부풀었다 → 기본 정렬은 판매)
 * - 판매금액 = 판매 상태 줄의 상품금액 (추가옵션 포함, 주문 쿠폰·적립금은 나누지 않음)
 * - 분류는 기본·추가 분류와 하위 분류까지 (원본은 기본 분류만 봤다)
 */
export async function productSalesRank(opts: { from?: string; to?: string; category?: string; sort?: string; page?: number }) {
  const range = parseStatsRange({ from: opts.from, to: opts.to, group: "day" });
  const { start, end } = bounds(range);
  // 교환 전 줄(exchange_role old)은 판매에서 뺀다 — 같은 주문의 교환 상품 줄이 판매로 잡힌다
  const sold = `oi.status in ('paid','preparing','shipped','delivered','exchanged') and oi.exchange_role is distinct from 'old'`;
  const opt = `pv.kind = 'option'`;
  const cols = RANK_STATUSES.map(([s]) => sql.raw(`coalesce(sum(oi.quantity) filter (where ${opt} and oi.status = '${s}'), 0)::int as "${s}"`));
  const sort: RankSort = (["sold", "amount", "all", ...RANK_STATUSES.map(([s]) => s)] as string[]).includes(opts.sort ?? "") ? (opts.sort as RankSort) : "sold";
  const page = Math.max(1, opts.page ?? 1);
  const cat = opts.category
    ? sql`and (p.category_id in (select id from categories where id = ${opts.category} or parent_id = ${opts.category})
        or exists (select 1 from product_categories pc join categories c on c.id = pc.category_id where pc.product_id = oi.product_id and (c.id = ${opts.category} or c.parent_id = ${opts.category})))`
    : sql``;
  const base = sql`
    from order_items oi
    join orders o on o.id = oi.order_id
    join product_variants pv on pv.id = oi.variant_id
    left join products p on p.id = oi.product_id
    where o.created_at >= ${start} and o.created_at < ${end} ${cat}
    group by oi.product_id`;
  const rows = await db.execute<Record<string, number | string | null> & { product_id: number; name: string; image_url: string | null; sold: number; amount: number; all: number }>(sql`
    select oi.product_id, coalesce(max(p.name), max(oi.product_name)) as name, max(${productThumbSql("p")}) as image_url,
      ${sql.join(cols, sql`, `)},
      coalesce(sum(oi.quantity) filter (where ${sql.raw(opt)} and ${sql.raw(sold)}), 0)::int as sold,
      coalesce(sum(oi.line_total) filter (where ${sql.raw(sold)}), 0)::bigint as amount,
      coalesce(sum(oi.quantity) filter (where ${sql.raw(opt)}), 0)::int as "all"
    ${base}
    order by ${sql.raw(`"${sort}"`)} desc, sold desc, oi.product_id desc
    limit ${RANK_PAGE_SIZE} offset ${(page - 1) * RANK_PAGE_SIZE}`);
  const [{ n }] = (await db.execute<{ n: number }>(sql`select count(*)::int as n from (select oi.product_id ${base}) t`)).rows;
  return {
    range,
    sort,
    page,
    total: n,
    pages: Math.max(1, Math.ceil(n / RANK_PAGE_SIZE)),
    rows: rows.rows.map((r) => ({
      productId: r.product_id,
      name: r.name,
      imageUrl: r.image_url,
      sold: Number(r.sold),
      amount: Number(r.amount),
      all: Number(r.all),
      byStatus: Object.fromEntries(RANK_STATUSES.map(([s]) => [s, Number(r[s] ?? 0)])) as Record<(typeof RANK_STATUSES)[number][0], number>,
    })),
  };
}

export function rankCsv(rows: Awaited<ReturnType<typeof productSalesRank>>["rows"], offset = 0) {
  const header = ["순위", "상품번호", "상품명", "판매", "판매금액", ...RANK_STATUSES.map(([, l]) => l), "전체"];
  const lines = rows.map((r, i) => [String(offset + i + 1), String(r.productId), csvCell(r.name), String(r.sold), String(r.amount), ...RANK_STATUSES.map(([s]) => String(r.byStatus[s])), String(r.all)].join(","));
  return "﻿" + [header.map(csvCell).join(","), ...lines].join("\r\n") + "\r\n";
}

// ---------------------------------------------------------------- 대시보드 위젯 (shop_admin/index.php)

/**
 * 대시보드 보조 숫자. today = 오늘 주문의 순매출 등 (매출현황의 '오늘' 줄과 같은 계산). 원본과 달리
 * - 7일 주문현황의 '주문'은 입금 전에 끝난(미입금 취소·만료) 주문을 빼고, 취소는 실제 취소 금액(cancel_price)
 * - 결제수단별은 매출현황과 같은 계열(PAY_SERIES)로 묶는다. '기타'는 해당 주문이 있는 날이 있을 때만 줄이 생긴다
 */
export async function dashboardWidgets() {
  const today = kstDate(new Date());
  const week = { from: addDays(today, -6), to: today };
  const days3 = { from: addDays(today, -2), to: today };
  const day = bucket(orders.createdAt, "day");
  const policy = await policyNow();
  const [todayCells, weekRows, methodRows, couponRows] = await Promise.all([
    dayCells({ from: today, to: today }, policy),
    db
      .select({
        key: day,
        orders: int(sql`count(*) filter (where ${orders.status} not in ('expired') and not (${orders.status} = 'cancelled' and ${orders.paidAt} is null))`),
        amount: int(sql`sum(${orders.total}) filter (where ${orders.status} not in ('expired') and not (${orders.status} = 'cancelled' and ${orders.paidAt} is null))`),
        cancelled: int(sql`sum(${orders.cancelPrice})`),
      })
      .from(orders)
      .where(inRange(orders.createdAt, week))
      .groupBy(day),
    db
      .select({ key: day, method: orders.paymentMethod, count: int(sql`count(*)`), amount: int(sql`sum(${orders.total})`) })
      .from(orders)
      .where(and(inRange(orders.createdAt, days3), sql`${orders.status} <> 'expired'`, sql`not (${orders.status} = 'cancelled' and ${orders.paidAt} is null)`))
      .groupBy(day, orders.paymentMethod),
    db
      .select({
        key: day,
        points: int(sql`sum(${orders.pointsUsed})`),
        pointsN: int(sql`count(*) filter (where ${orders.pointsUsed} > 0)`),
        coupon: int(sql`sum(${orders.couponDiscount})`),
        couponN: int(sql`count(*) filter (where ${orders.couponDiscount} > 0)`),
      })
      .from(orders)
      .where(and(inRange(orders.createdAt, days3), sql`${orders.status} <> 'expired'`, sql`not (${orders.status} = 'cancelled' and ${orders.paidAt} is null)`))
      .groupBy(day),
  ]);
  const W = new Map(weekRows.map((r) => [r.key, r]));
  const dayKeys = (r: { from: string; to: string }) => {
    const out: string[] = [];
    for (let d = r.from; d <= r.to; d = addDays(d, 1)) out.push(d);
    return out;
  };
  const d3 = dayKeys(days3);
  const cell = (k: string, f: (x: (typeof methodRows)[number]) => boolean) => {
    const rs = methodRows.filter((x) => x.key === k && f(x));
    return { count: rs.reduce((a, x) => a + x.count, 0), amount: rs.reduce((a, x) => a + x.amount, 0) };
  };
  const C = new Map(couponRows.map((r) => [r.key, r]));
  return {
    today: todayCells.get(today) ?? emptyCell(),
    week: dayKeys(week).map((k) => ({ day: k, orders: W.get(k)?.orders ?? 0, amount: W.get(k)?.amount ?? 0, cancelled: W.get(k)?.cancelled ?? 0 })),
    methods: {
      days: d3,
      rows: [
        ...PAY_SERIES.map((s) => ({ key: s.key, label: s.label, cells: d3.map((k) => cell(k, (x) => paySeriesOf(x.method) === s.key)) }))
          .filter((r) => r.key !== "etc" || r.cells.some((c) => c.count > 0))
          .map(({ label, cells }) => ({ label, cells })),
        { label: "적립금 사용", cells: d3.map((k) => ({ count: C.get(k)?.pointsN ?? 0, amount: C.get(k)?.points ?? 0 })) },
        { label: "쿠폰 할인", cells: d3.map((k) => ({ count: C.get(k)?.couponN ?? 0, amount: C.get(k)?.coupon ?? 0 })) },
      ],
    },
  };
}
