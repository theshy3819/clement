import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { MemberRankTable, SalesTrend, type TrendRow } from "@/components/admin/SalesWidgets";
import { adminBtn, adminInput, PageHeader, TableSkeleton } from "@/components/admin/ui";
import { can } from "@/lib/admin-permissions";
import { minusWon, won } from "@/lib/format";
import { thumbSrc } from "@/lib/image";
import { PAY_SERIES } from "@/lib/sales-series";
import { requireAdmin } from "@/lib/server/admin/auth";
import {
  addDays,
  aovOf,
  cancelRateOf,
  MEMBER_RANK_LIMIT,
  parseStatsRange,
  salesStats,
  statsPresets,
  type StatsGroup,
} from "@/lib/server/admin/stats";

export const metadata: Metadata = { title: "매출현황" };

export default function StatsPage(props: PageProps<"/admin/stats">) {
  return (
    <>
      <PageHeader
        title="매출현황"
        desc="주문일(한국 시간) 기준. 순매출은 결제 완료된 주문에서 취소·부분취소·환불을 뺀 금액입니다. 입금대기·취소 주문은 매출에 넣지 않고 따로 보여 줍니다."
      />
      <Suspense fallback={<TableSkeleton />}>
        <Stats {...props} />
      </Suspense>
    </>
  );
}

const n = (v: number) => v.toLocaleString("ko-KR");
const WEEKDAYS = ["월", "화", "수", "목", "금", "토", "일"];
const weekdayOf = (day: string) => WEEKDAYS[(new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7];
const md = (day: string) => `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}`;
const GROUP_LABEL: Record<StatsGroup, string> = { day: "일별", week: "주별", month: "월별" };

/** 직전 기간 대비: 방향과 글자 */
function delta(cur: number, prev: number): { dir: "up" | "down" | ""; text: string } {
  if (prev === 0) return cur === 0 ? { dir: "", text: "변화 없음" } : { dir: "up", text: "신규" };
  const r = ((cur - prev) / Math.abs(prev)) * 100;
  if (Math.abs(r) < 0.05) return { dir: "", text: "0%" };
  return { dir: r > 0 ? "up" : "down", text: `${r > 0 ? "+" : ""}${r.toFixed(1)}%` };
}

/** 오르면 좋은 숫자는 초록, 취소처럼 오르면 나쁜 숫자(invert)는 빨강 */
function Delta({ cur, prev, invert }: { cur: number; prev: number; invert?: boolean }) {
  const d = delta(cur, prev);
  const good = invert ? d.dir === "down" : d.dir === "up";
  const tone = d.dir === "" ? "text-sub" : good ? "text-[#1a7f37]" : "text-[#d93036]";
  return (
    <span className={`inline-block rounded-md bg-[#f2f2f4] px-1.5 py-0.5 text-[12px] font-semibold ${tone}`}>
      {d.dir === "up" ? "▲ " : d.dir === "down" ? "▼ " : ""}
      {d.text}
    </span>
  );
}

const card = "rounded-xl border border-line bg-white";
const Zero = () => <span className="text-[#bbb]">0</span>;
const Hint = ({ text }: { text: string }) => (
  <span title={text} className="cursor-help text-[#999]" aria-label={text}>
    ⓘ
  </span>
);

function Kpi({ label, value, unit, children, hero }: { label: ReactNode; value: string; unit: string; children: ReactNode; hero?: boolean }) {
  return (
    <div className={`${card} px-5 py-4 ${hero ? "col-span-2 border-ink" : ""}`}>
      <p className="flex items-center gap-1 text-[12.5px] text-sub">{label}</p>
      <p className={`mt-2 mb-1.5 whitespace-nowrap font-bold tracking-tight text-ink ${hero ? "text-[32px]" : "text-[24px]"}`}>
        {value}
        <small className="ml-0.5 text-[14px] font-semibold">{unit}</small>
      </p>
      <div className="text-[12px] leading-[1.6] text-sub">{children}</div>
    </div>
  );
}

/** 한 계열짜리 작은 막대 (시간대·요일). 가장 큰 막대에만 값을 적고, 나머지는 마우스를 올리면 보인다 */
function MiniBars({ items, label }: { items: { label: string; tip: string; value: number }[]; label: string }) {
  const max = Math.max(0, ...items.map((x) => x.value));
  const peak = items.findIndex((x) => x.value === max);
  return (
    <div>
      <div className="relative flex h-[120px] border-b border-[#c2c2c2] pt-4" role="img" aria-label={label}>
        {items.map((x, i) => (
          <div key={i} className="group relative flex h-full min-w-0 flex-1 items-end justify-center px-px hover:bg-black/[0.04]">
            {x.value > 0 && (
              <div className="relative w-full max-w-[16px] rounded-t-[4px]" style={{ height: `${(x.value / max) * 100}%`, minHeight: 2, background: PAY_SERIES[0].color }}>
                {i === peak && <span className="absolute bottom-full left-1/2 mb-0.5 -translate-x-1/2 text-[11px] tabular-nums text-sub">{n(x.value)}</span>}
              </div>
            )}
            <div
              className={`pointer-events-none absolute bottom-full z-10 mb-1 hidden w-max rounded-lg bg-ink px-2.5 py-1.5 text-[12px] text-white shadow-lg group-hover:block ${i < items.length / 3 ? "left-0" : i >= (items.length * 2) / 3 ? "right-0" : "left-1/2 -translate-x-1/2"}`}
            >
              {x.tip} · <b className="tabular-nums">{n(x.value)}건</b>
            </div>
          </div>
        ))}
      </div>
      <div className="mt-1 flex text-[11px] text-sub" aria-hidden>
        {items.map((x, i) => (
          <span key={i} className="min-w-0 flex-1 overflow-visible whitespace-nowrap text-center">
            {x.label}
          </span>
        ))}
      </div>
    </div>
  );
}

async function Stats({ searchParams }: PageProps<"/admin/stats">) {
  const admin = await requireAdmin("stats");
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;
  const presets = statsPresets();
  // 기간을 고르지 않았으면 '이번 달'
  const fallback = presets.find((p) => p.label === "이번 달")!;
  const picked = one(sp.from) && one(sp.to);
  const range = parseStatsRange({
    from: picked ? one(sp.from) : fallback.from,
    to: picked ? one(sp.to) : fallback.to,
    group: one(sp.group),
  });
  const { rows, totals: t, prevTotals: pt, prev, today, todayKey, hours, dows, products, members } = await salesStats(range);
  const g = range.group;
  const qs = (p: { from: string; to: string; group?: string }) =>
    new URLSearchParams({ from: p.from, to: p.to, ...(p.group && { group: p.group }) }).toString();

  const aov = aovOf(t);
  const cancelRate = cancelRateOf(t);
  const prevLabel = md(prev.from) + (prev.from !== prev.to ? `~${md(prev.to)}` : "");
  const allOrders = t.cnt + t.waitCnt + t.refundCnt + t.dropCnt;
  const thisYear = todayKey.slice(0, 4);

  /** 묶음 이름: 차트 축(짧게) / 표·툴팁(길게) / 눌렀을 때 갈 곳 */
  const bucket = (key: string) => {
    if (g === "month") {
      const [y, m] = key.split("-").map(Number);
      const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
      return {
        short: `${m}월${String(y) !== thisYear ? ` ${String(y).slice(2)}년` : ""}`,
        long: `${y}년 ${m}월`,
        href: `/admin/stats?${qs({ from: `${key}-01`, to: `${key}-${String(last).padStart(2, "0")}`, group: "day" })}`,
      };
    }
    if (g === "week") {
      const end = addDays(key, 6);
      return {
        short: `${md(key)} 주`,
        long: `${key} ~ ${end.slice(5)}`,
        href: `/admin/stats?${qs({ from: key < range.from ? range.from : key, to: end > range.to ? range.to : end, group: "day" })}`,
      };
    }
    return { short: `${md(key)} (${weekdayOf(key)})`, long: `${key} (${weekdayOf(key)})`, href: `/admin/stats/day?date=${key}` };
  };

  const trend: TrendRow[] = rows.map((r) => {
    const b = bucket(r.key);
    return { key: r.key, label: g === "day" ? md(r.key) : b.short, title: b.long, card: r.card, bank: r.bank, etc: r.etc, net: r.net, cnt: r.cnt };
  });
  const peakHour = hours.indexOf(Math.max(...hours));
  const flow = [
    { label: "결제완료", count: t.cnt, note: "" },
    { label: "입금대기", count: t.waitCnt, note: "" },
    { label: "결제 후 취소", count: t.refundCnt, note: "" },
    { label: "미결제 취소", count: t.dropCnt, note: "결제창 이탈·미입금" },
  ];
  const th = "px-3 py-2.5 font-semibold whitespace-nowrap";
  const td = "px-3 py-2 whitespace-nowrap";
  const cnt_amt = (c: number, a: number) => (c ? `${n(c)}건 · ${n(a)}` : <Zero />);

  return (
    <div className="space-y-4">
      {/* 기간 선택 */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap gap-1.5">
          {presets.map((p) => {
            const active = p.from === range.from && p.to === range.to;
            return (
              <Link
                key={p.label}
                href={`/admin/stats?${qs(p)}`}
                aria-current={active ? "true" : undefined}
                className={`inline-flex h-8 items-center rounded-full border px-3 text-[12px] font-semibold ${active ? "border-ink bg-ink text-white" : "border-line bg-white text-sub hover:border-ink"}`}
              >
                {p.label}
              </Link>
            );
          })}
        </div>
        <Form action="/admin/stats" className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
          <span className="w-[150px]">
            <input type="date" name="from" defaultValue={range.from} max={todayKey} className={adminInput} aria-label="시작일" />
          </span>
          <span className="text-sub">~</span>
          <span className="w-[150px]">
            <input type="date" name="to" defaultValue={range.to} max={todayKey} className={adminInput} aria-label="종료일" />
          </span>
          <button className={`${adminBtn.primary} shrink-0`}>조회</button>
        </Form>
      </div>

      {/* 오늘 */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 rounded-[10px] bg-[#f2f2f4] px-4 py-2.5 text-[13px] text-ink">
        <span className="font-bold">오늘 {md(todayKey)}</span>
        <span>
          매출 <b className="tabular-nums">{won(today.net)}</b>
        </span>
        <span>
          결제 <b className="tabular-nums">{n(today.cnt)}건</b>
        </span>
        <span>
          입금대기 <b className="tabular-nums">{n(today.waitCnt)}건</b> ({won(today.waitAmt)})
        </span>
        <span>
          결제 후 취소 <b className="tabular-nums">{n(today.refundCnt)}건</b>
        </span>
        <span>
          미결제 취소 <b className="tabular-nums">{n(today.dropCnt)}건</b>
        </span>
      </div>

      {/* 핵심 숫자 */}
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-6">
        <Kpi
          hero
          label={
            <>
              순매출 (취소·환불 뺀 금액)
              <Hint text="결제된 주문 합계에서 결제 후 취소(환불)와 부분취소를 뺀 금액입니다. 입금대기·미결제 취소 주문은 처음부터 들어가지 않습니다." />
            </>
          }
          value={n(t.net)}
          unit="원"
        >
          <Delta cur={t.net} prev={pt.net} /> 직전 기간({prevLabel}) {won(pt.net)} 대비
          <div className="mt-2.5 flex flex-wrap gap-x-3 gap-y-1 border-t border-dashed border-line pt-2.5 tabular-nums">
            <span>
              결제된 주문 <b className="font-semibold text-ink">{n(t.ordered + t.refundAmt)}</b>
            </span>
            <span>
              − 결제 후 취소 <b className="font-semibold text-[#d93036]">{n(t.refundAmt)}</b> ({n(t.refundCnt)}건)
            </span>
            {t.partCancel !== 0 && (
              <span>
                − 부분취소 <b className="font-semibold text-[#d93036]">{n(t.partCancel)}</b>
              </span>
            )}
            {t.short !== 0 && (
              <span title="결제완료 주문인데 지금 주문 금액보다 덜 받았거나, 취소 금액보다 더 환불한 차액">
                − 미수금·추가 환불 <b className="font-semibold text-[#d93036]">{n(t.short)}</b>
              </span>
            )}
            <span>
              = <b className="font-semibold text-ink">{won(t.net)}</b>
            </span>
          </div>
        </Kpi>
        <Kpi label="결제 주문" value={n(t.cnt)} unit="건">
          <Delta cur={t.cnt} prev={pt.cnt} /> 이전 {n(pt.cnt)}건
        </Kpi>
        <Kpi label="객단가" value={n(aov)} unit="원">
          <Delta cur={aov} prev={aovOf(pt)} /> 이전 {won(aovOf(pt))}
        </Kpi>
        <Kpi label="입금대기" value={n(t.waitCnt)} unit="건">
          {won(t.waitAmt)} · 입금되면 매출로 잡힘
        </Kpi>
        <Kpi
          label={
            <>
              결제 후 취소
              <Hint text="돈이 들어온 뒤 취소된 주문(환불 대상). 매출에서 빠집니다. 취소율 = 결제된 주문 중 취소 비율." />
            </>
          }
          value={n(t.refundCnt)}
          unit="건"
        >
          <Delta cur={t.refundCnt} prev={pt.refundCnt} invert /> {won(t.refundAmt)} · 취소율 {cancelRate.toFixed(1)}%
          <br />
          <span title="카드 결제창을 닫았거나 무통장 미입금으로 자동 취소된 주문. 돈이 오가지 않았습니다.">미결제 취소 {n(t.dropCnt)}건 ⓘ</span>
        </Kpi>
      </div>

      <div className="grid gap-3 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        {/* 추이 */}
        <div className={`${card} p-5`}>
          <SalesTrend
            rows={trend}
            note={`${range.from} ~ ${range.to} · 취소 제외`}
            groups={(["day", "week", "month"] as const).map((k) => ({ label: GROUP_LABEL[k], href: `/admin/stats?${qs({ ...range, group: k })}`, active: g === k }))}
          />
        </div>

        {/* 결제수단 / 주문 흐름 */}
        <div className={`${card} p-5`}>
          <h2 className="mb-2 text-[14px] font-bold text-ink">결제수단별 매출</h2>
          <ul className="divide-y divide-line">
            {PAY_SERIES.map((s) => {
              const pct = t.net ? (t[s.key] / t.net) * 100 : 0;
              return (
                <li key={s.key} className="py-2.5">
                  <div className="flex items-baseline justify-between gap-2 text-[13px] text-ink">
                    <span className="inline-flex items-center gap-1.5">
                      <i className="inline-block h-2.5 w-2.5 rounded-[3px]" style={{ background: s.color }} />
                      {s.label}
                    </span>
                    <span>
                      <b className="tabular-nums">{won(t[s.key])}</b>
                      <span className="ml-1.5 text-[12px] text-sub tabular-nums">{pct.toFixed(1)}%</span>
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[#eeeeee]">
                    <i className="block h-full rounded-full" style={{ width: `${pct}%`, background: s.color }} />
                  </div>
                </li>
              );
            })}
          </ul>

          <div className="mt-5 mb-2 flex items-baseline justify-between">
            <h2 className="text-[14px] font-bold text-ink">주문 흐름</h2>
            <span className="text-[12px] text-sub">전체 {n(allOrders)}건</span>
          </div>
          <ul className="divide-y divide-line">
            {flow.map((f) => {
              const pct = allOrders ? (f.count / allOrders) * 100 : 0;
              return (
                <li key={f.label} className="py-2">
                  <div className="flex items-baseline justify-between gap-2 text-[13px] text-ink">
                    <span>
                      {f.label}
                      {f.note && <span className="ml-1 text-[12px] text-sub">({f.note})</span>}
                    </span>
                    <span>
                      <b className="tabular-nums">{n(f.count)}건</b>
                      <span className="ml-1.5 text-[12px] text-sub tabular-nums">{pct.toFixed(1)}%</span>
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[#eeeeee]">
                    <i className="block h-full rounded-full bg-[#555]" style={{ width: `${pct}%` }} />
                  </div>
                </li>
              );
            })}
          </ul>
          <p className="mt-3 text-[12px] leading-[1.7] text-sub">
            할인 전 주문금액 {won(t.gross)}
            <br />
            쿠폰할인 {minusWon(t.coupon, "−")}
            {t.partCancel !== 0 && ` · 부분취소 −${won(t.partCancel)}`}
            {t.short !== 0 && ` · 미수금·추가 환불 −${won(t.short)}`}
            <br />
            적립금 결제 {won(t.points)} (순매출에 포함)
          </p>
        </div>
      </div>

      <div className="grid gap-3 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        {/* 상품 TOP 10 */}
        <div className={`${card} p-5`}>
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-[14px] font-bold text-ink">많이 팔린 상품 TOP 10</h2>
            <span className="text-[12px] text-sub">결제완료 주문 · 취소/반품 상품 제외</span>
          </div>
          {products.length === 0 ? (
            <p className="py-10 text-center text-[13px] text-sub">이 기간에 판매된 상품이 없습니다.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[480px] text-[13px]">
                <thead className="text-right text-[12px] text-sub">
                  <tr>
                    <th className="w-8 px-2 py-2 text-center font-medium">#</th>
                    <th className="px-2 py-2 text-left font-medium">상품</th>
                    <th className="px-2 py-2 font-medium">수량</th>
                    <th className="px-2 py-2 font-medium">주문</th>
                    <th className="px-2 py-2 font-medium">판매금액</th>
                  </tr>
                </thead>
                <tbody className="text-right tabular-nums">
                  {products.map((p, i) => (
                    <tr key={p.productId} className="border-t border-line">
                      <td className="px-2 py-2 text-center text-sub">{i + 1}</td>
                      <td className="max-w-[280px] px-2 py-2 text-left">
                        <Link href={`/admin/products/${p.productId}`} title={p.name} className="flex items-center gap-2.5 text-ink hover:text-brand">
                          <span className="h-9 w-9 flex-none overflow-hidden rounded-md bg-[#f2f2f4]">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            {p.imageUrl && <img src={thumbSrc(p.imageUrl)} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />}
                          </span>
                          <span className="truncate">{p.name}</span>
                        </Link>
                      </td>
                      <td className="px-2 py-2">{n(p.quantity)}</td>
                      <td className="px-2 py-2">{n(p.orders)}</td>
                      <td className="px-2 py-2 font-semibold text-ink">{won(p.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* 시간대 / 요일 */}
        <div className={`${card} p-5`}>
          <div className="mb-2 flex items-baseline justify-between">
            <h2 className="text-[14px] font-bold text-ink">시간대별 결제 주문</h2>
            <span className="text-[12px] text-sub">{t.cnt ? `가장 많은 시간 ${peakHour}시` : "건수"}</span>
          </div>
          <MiniBars
            label="시간대별 결제 주문 건수"
            items={hours.map((v, h) => ({ label: h % 3 === 0 ? String(h) : "", tip: `${h}시~${h + 1}시`, value: v }))}
          />
          <div className="mt-5 mb-2 flex items-baseline justify-between">
            <h2 className="text-[14px] font-bold text-ink">요일별 결제 주문</h2>
            <span className="text-[12px] text-sub">건수</span>
          </div>
          <MiniBars label="요일별 결제 주문 건수" items={dows.map((v, i) => ({ label: WEEKDAYS[i], tip: `${WEEKDAYS[i]}요일`, value: v }))} />
        </div>
      </div>

      {/* 회원별 매출 순위 */}
      <section className={card}>
        <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 py-3.5">
          <h2 className="text-[14px] font-bold text-ink">
            회원별 매출 순위
            <span className="ml-2 text-[12px] font-normal text-sub">
              {range.from} ~ {range.to} · 결제완료 기준, 취소·입금대기 제외
            </span>
          </h2>
          <span className="text-[12px] text-sub">
            구매 회원 {n(members.buyers)}명{t.net > 0 && members.top10Net > 0 && ` · 상위 10명이 매출의 ${((members.top10Net / t.net) * 100).toFixed(1)}%`}
          </span>
        </div>
        {members.rows.length === 0 ? (
          <p className="border-t border-line py-10 text-center text-[13px] text-sub">이 기간에 결제한 회원이 없습니다.</p>
        ) : (
          <div className="border-t border-line">
            <MemberRankTable rows={members.rows} totalNet={t.net} linkMembers={can(admin, "members")} />
          </div>
        )}
        <p className="border-t border-line px-5 py-2.5 text-[12px] text-sub">
          {members.guestCnt > 0 && `비회원 주문 ${n(members.guestCnt)}건 · ${won(members.guestNet)}은 순위에서 제외했습니다. `}
          {members.rows.length >= MEMBER_RANK_LIMIT && `순매출이 큰 순서로 상위 ${MEMBER_RANK_LIMIT}명까지 보여 줍니다. `}
          {can(admin, "members") && "이름을 누르면 그 회원의 정보와 주문내역이 열립니다."}
        </p>
      </section>

      {/* 상세 표 */}
      <section className={card}>
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
          <h2 className="text-[14px] font-bold text-ink">{GROUP_LABEL[g]} 상세</h2>
          <a href={`/api/admin/stats/export?${qs(range)}`} className={adminBtn.small}>
            엑셀(CSV) 받기
          </a>
        </div>
        <div className="max-h-[520px] overflow-auto border-t border-line">
          <table className="w-full min-w-[1080px] text-[13px]">
            <thead className="sticky top-0 border-b border-line bg-[#fafafa] text-right text-[12px] text-sub">
              <tr>
                <th className={`${th} text-left`}>기간</th>
                <th className={th}>결제 주문</th>
                <th className={`${th} text-ink`}>순매출</th>
                {PAY_SERIES.map((s) => (
                  <th key={s.key} className={th}>
                    <i className="mr-1 inline-block h-2 w-2 rounded-[2px] align-middle" style={{ background: s.color }} />
                    {s.label}
                  </th>
                ))}
                <th className={th}>쿠폰할인</th>
                <th className={th}>부분취소·환불</th>
                <th className={th}>적립금 결제</th>
                <th className={th}>입금대기</th>
                <th className={th}>결제 후 취소</th>
                <th className={th}>미결제 취소</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line text-right tabular-nums text-ink">
              {[...rows].reverse().map((r) => {
                const b = bucket(r.key);
                const cut = r.partCancel + r.short;
                return (
                  <tr key={r.key} className="hover:bg-[#fafafa]">
                    <td className={`${td} text-left`}>
                      <Link href={b.href} className="underline decoration-[#ccc] underline-offset-2 hover:decoration-ink">
                        {b.long}
                      </Link>
                    </td>
                    <td className={td}>{r.cnt ? n(r.cnt) : <Zero />}</td>
                    <td className={`${td} font-semibold`}>{r.net ? n(r.net) : <Zero />}</td>
                    {PAY_SERIES.map((s) => (
                      <td key={s.key} className={td}>
                        {r[s.key] ? n(r[s.key]) : <Zero />}
                      </td>
                    ))}
                    <td className={td}>{r.coupon ? <span className="text-[#d93036]">−{n(r.coupon)}</span> : <Zero />}</td>
                    <td className={td}>{cut ? <span className="text-[#d93036]">−{n(cut)}</span> : <Zero />}</td>
                    <td className={td}>{r.points ? n(r.points) : <Zero />}</td>
                    <td className={td}>{cnt_amt(r.waitCnt, r.waitAmt)}</td>
                    <td className={td}>{cnt_amt(r.refundCnt, r.refundAmt)}</td>
                    <td className={td}>{r.dropCnt ? `${n(r.dropCnt)}건` : <Zero />}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="sticky bottom-0 border-t-2 border-line bg-[#fafafa] text-right font-bold tabular-nums text-ink">
              <tr>
                <td className={`${td} text-left`}>합계</td>
                <td className={td}>{n(t.cnt)}</td>
                <td className={td}>{n(t.net)}</td>
                {PAY_SERIES.map((s) => (
                  <td key={s.key} className={td}>
                    {n(t[s.key])}
                  </td>
                ))}
                <td className={td}>{t.coupon ? `−${n(t.coupon)}` : 0}</td>
                <td className={td}>{t.partCancel + t.short ? `−${n(t.partCancel + t.short)}` : 0}</td>
                <td className={td}>{n(t.points)}</td>
                <td className={td}>
                  {n(t.waitCnt)}건 · {n(t.waitAmt)}
                </td>
                <td className={td}>
                  {n(t.refundCnt)}건 · {n(t.refundAmt)}
                </td>
                <td className={td}>{n(t.dropCnt)}건</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <div className="border-t border-line px-5 py-3 text-[12px] leading-[1.7] text-sub">
          · <b>순매출</b> = 결제 완료된 주문(입금·준비·배송·완료)의 주문금액 − 쿠폰할인 − 부분취소. 적립금으로 낸 금액은 포함됩니다.
          <br />· <b>부분취소</b>는 결제완료 주문 안에서 취소·반품·품절 처리한 상품 금액입니다 (환불을 취소 금액보다 더 했거나 덜 받은 차액도 여기서 뺍니다).
          <br />· <b>취소</b>된 주문과 아직 돈이 안 들어온 <b>입금대기</b> 주문은 매출에 넣지 않고 따로 보여 줍니다.
          <br />· 취소는 <b>결제 후 취소</b>(입금된 뒤 취소 = 환불 대상)와 <b>미결제 취소</b>(카드 결제창 이탈·무통장 미입금 자동취소)로 나눴습니다. 취소율은 결제 후 취소만으로 계산합니다.
          <br />· {g === "day" ? "날짜를 누르면 그날 주문 목록(일일 매출)으로 이동합니다." : "기간을 누르면 그 기간의 일별 상세로 이동합니다."}
        </div>
      </section>
    </div>
  );
}
