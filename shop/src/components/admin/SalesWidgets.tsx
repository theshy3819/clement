"use client";

// 매출현황 화면의 움직이는 부분: 매출 추이 차트(금액/건수 전환·툴팁), 회원별 매출 순위(전체 보기)
import Link from "next/link";
import { useState } from "react";
import { won } from "@/lib/format";
import { PAY_SERIES } from "@/lib/sales-series";
import type { MemberRankRow } from "@/lib/server/admin/stats";

export type TrendRow = {
  key: string;
  /** 축에 쓰는 짧은 이름 */
  label: string;
  /** 툴팁에 쓰는 긴 이름 */
  title: string;
  card: number;
  bank: number;
  etc: number;
  net: number;
  cnt: number;
};

/** 눈금: 0 부터 4칸, 깔끔한 숫자로 */
function axis(max: number) {
  if (max <= 0) return { top: 4, step: 1 };
  const raw = max / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? raw);
  return { top: step * 4, step };
}

const compact = (v: number) => {
  if (Math.abs(v) >= 100_000_000) return `${(v / 100_000_000).toFixed(1).replace(/\.0$/, "")}억`;
  if (Math.abs(v) >= 10_000) return `${Math.round(v / 10_000).toLocaleString("ko-KR")}만`;
  return v.toLocaleString("ko-KR");
};

const seg = "inline-flex h-7 items-center rounded-full px-2.5 text-[12px] font-semibold";
const segOn = "bg-ink text-white";
const segOff = "bg-[#f2f2f4] text-sub hover:text-ink";

/**
 * 기간별 순매출 막대 (결제수단별로 쌓음) / 결제 주문 건수.
 * 막대에 마우스를 올리면 그 기간의 값이 뜬다. 정확한 값은 아래 상세 표에도 있다.
 */
export function SalesTrend({
  rows,
  note,
  groups,
}: {
  rows: TrendRow[];
  note: string;
  groups: { label: string; href: string; active: boolean }[];
}) {
  const [metric, setMetric] = useState<"amt" | "cnt">("amt");
  const [hover, setHover] = useState<number | null>(null);
  const valueOf = (r: TrendRow) => (metric === "amt" ? r.net : r.cnt);
  const { top, step } = axis(Math.max(0, ...rows.map(valueOf)));
  const ticks = [0, 1, 2, 3, 4].map((i) => i * step);
  const every = Math.max(1, Math.ceil(rows.length / 10));
  const h = hover !== null ? rows[hover] : null;
  const hoverPct = h ? Math.min(72, (valueOf(h) / top) * 100) : 0;
  const tipSide = hover === null ? "" : hover < rows.length / 3 ? "left-0" : hover >= (rows.length * 2) / 3 ? "right-0" : "left-1/2 -translate-x-1/2";

  return (
    <figure>
      <figcaption className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="text-[14px] font-bold text-ink">매출 추이</span>
          <span className="ml-2 text-[12px] text-sub">{note}</span>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {groups.map((g) => (
            <Link key={g.label} href={g.href} scroll={false} aria-current={g.active ? "true" : undefined} className={`${seg} ${g.active ? segOn : segOff}`}>
              {g.label}
            </Link>
          ))}
          <span className="w-2" />
          {(
            [
              ["amt", "금액"],
              ["cnt", "건수"],
            ] as const
          ).map(([k, label]) => (
            <button key={k} type="button" aria-pressed={metric === k} onClick={() => setMetric(k)} className={`${seg} ${metric === k ? segOn : segOff}`}>
              {label}
            </button>
          ))}
        </div>
      </figcaption>

      <div className="mb-2 flex min-h-5 flex-wrap gap-x-4 gap-y-1 text-[12px] text-ink">
        {metric === "amt" ? (
          PAY_SERIES.map((s) => (
            <span key={s.key} className="inline-flex items-center gap-1.5">
              <i className="inline-block h-2.5 w-2.5 rounded-[3px]" style={{ background: s.color }} />
              {s.label}
            </span>
          ))
        ) : (
          <span className="text-sub">결제완료 주문 건수</span>
        )}
      </div>

      <div className="flex gap-2">
        {/* 세로 눈금 */}
        <div className="relative h-[260px] w-9 shrink-0 text-right text-[11px] tabular-nums text-sub" aria-hidden>
          {ticks.map((t, i) => (
            <span key={i} className="absolute right-0 translate-y-1/2 leading-none" style={{ bottom: `${(i / 4) * 100}%` }}>
              {metric === "amt" ? compact(t) : t.toLocaleString("ko-KR")}
            </span>
          ))}
        </div>
        <div
          className="relative h-[260px] min-w-0 flex-1"
          role="img"
          aria-label={`기간별 ${metric === "amt" ? "순매출(결제수단별 누적)" : "결제 주문 건수"} 막대 차트. 자세한 값은 아래 상세 표에 있습니다.`}
          onMouseLeave={() => setHover(null)}
        >
          {ticks.map((_, i) => (
            <div
              key={i}
              className={`pointer-events-none absolute inset-x-0 border-t ${i === 0 ? "border-[#c2c2c2]" : "border-[#ececec]"}`}
              style={{ bottom: `${(i / 4) * 100}%` }}
            />
          ))}
          <div className="relative flex h-full">
            {rows.map((r, i) => {
              const total = valueOf(r);
              const parts = metric === "amt" ? PAY_SERIES.map((s) => ({ color: s.color, v: r[s.key] })).filter((x) => x.v > 0) : total > 0 ? [{ color: PAY_SERIES[0].color, v: total }] : [];
              return (
                <div
                  key={r.key}
                  className={`flex h-full min-w-0 flex-1 items-end justify-center px-px ${hover === i ? "bg-black/[0.04]" : ""}`}
                  onMouseEnter={() => setHover(i)}
                  onClick={() => setHover(i)}
                >
                  {total > 0 && (
                    <div className="flex w-full max-w-[24px] flex-col-reverse gap-[2px]" style={{ height: `${(total / top) * 100}%`, minHeight: 2 }}>
                      {parts.map((x, j) => (
                        <div
                          key={x.color}
                          className={j === parts.length - 1 ? "rounded-t-[4px]" : ""}
                          style={{ background: x.color, flex: `${x.v} 0 0`, minHeight: 1 }}
                        />
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {h && hover !== null && (
            <div
              className="pointer-events-none absolute z-10 w-0"
              style={{ left: `${((hover + 0.5) / rows.length) * 100}%`, bottom: `calc(${hoverPct}% + 8px)` }}
            >
              <div className={`absolute bottom-0 w-max rounded-lg bg-ink px-3 py-2 text-[12px] leading-5 text-white shadow-lg ${tipSide}`}>
                <p className="font-bold">{h.title}</p>
                {metric === "amt" ? (
                  <>
                    {PAY_SERIES.filter((s) => h[s.key] > 0).map((s) => (
                      <p key={s.key} className="flex items-center gap-1.5">
                        <i className="inline-block h-2 w-2 rounded-[2px]" style={{ background: s.color }} />
                        <span className="text-white/80">{s.label}</span>
                        <span className="ml-auto pl-3 tabular-nums">{won(h[s.key])}</span>
                      </p>
                    ))}
                    <p className="mt-0.5 border-t border-white/20 pt-0.5 font-semibold tabular-nums">
                      순매출 {won(h.net)} · {h.cnt.toLocaleString("ko-KR")}건
                    </p>
                  </>
                ) : (
                  <p className="tabular-nums">
                    결제 주문 {h.cnt.toLocaleString("ko-KR")}건 · {won(h.net)}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
      <div className="mt-1.5 flex gap-2 text-[11px] text-sub" aria-hidden>
        <span className="w-9 shrink-0" />
        <div className="flex min-w-0 flex-1">
          {rows.map((r, i) => (
            <span key={r.key} className="min-w-0 flex-1 overflow-visible whitespace-nowrap text-center">
              {i % every === 0 ? r.label : ""}
            </span>
          ))}
        </div>
      </div>
    </figure>
  );
}

const RANK_FOLD = 20;

/** 회원별 매출 순위 표. 처음엔 상위 20명, 누르면 전체(상위 100명) */
export function MemberRankTable({ rows, totalNet, linkMembers }: { rows: MemberRankRow[]; totalNet: number; linkMembers: boolean }) {
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, RANK_FOLD);
  const topNet = rows[0]?.net ?? 0;
  const who = (r: MemberRankRow) => (
    <>
      <b className="font-semibold text-ink">{r.name ?? "탈퇴 회원"}</b>
      {r.label && <span className="ml-1.5 text-[12px] text-sub">{r.label}</span>}
    </>
  );
  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-[13px]">
          <thead className="border-b border-line bg-[#fafafa] text-right text-[12px] text-sub">
            <tr>
              <th className="w-10 px-4 py-2.5 text-center font-semibold">#</th>
              <th className="px-4 py-2.5 text-left font-semibold">회원</th>
              <th className="px-4 py-2.5 font-semibold">결제 주문</th>
              <th className="px-4 py-2.5 font-semibold">순매출</th>
              <th className="px-4 py-2.5 font-semibold">객단가</th>
              <th className="px-4 py-2.5 font-semibold">매출 비중</th>
              <th className="px-4 py-2.5 font-semibold">결제 후 취소</th>
              <th className="px-4 py-2.5 font-semibold">마지막 주문</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line text-right tabular-nums">
            {shown.map((r, i) => (
              <tr key={r.customerId} className="hover:bg-[#fafafa]">
                <td className="px-4 py-2 text-center text-sub">{i + 1}</td>
                <td className="max-w-[320px] truncate px-4 py-2 text-left">
                  {linkMembers ? (
                    <Link href={`/admin/members/${r.customerId}`} className="hover:underline" title="회원 정보·주문내역 보기">
                      {who(r)}
                    </Link>
                  ) : (
                    who(r)
                  )}
                </td>
                <td className="px-4 py-2">{r.cnt.toLocaleString("ko-KR")}건</td>
                <td className="px-4 py-2 font-semibold text-ink">{won(r.net)}</td>
                <td className="px-4 py-2">{won(Math.round(r.net / Math.max(1, r.cnt)))}</td>
                <td className="px-4 py-2">
                  <span className="mr-2 inline-block h-1.5 w-[60px] overflow-hidden rounded-full bg-[#eeeeee] align-middle">
                    <i className="block h-full rounded-full bg-[#555]" style={{ width: `${topNet > 0 ? Math.max(0, (r.net / topNet) * 100) : 0}%` }} />
                  </span>
                  {(totalNet > 0 ? (r.net / totalNet) * 100 : 0).toFixed(1)}%
                </td>
                <td className={`px-4 py-2 ${r.refundCnt ? "text-[#d93036]" : "text-[#bbb]"}`}>{r.refundCnt ? `${r.refundCnt}건` : "0"}</td>
                <td className="px-4 py-2 text-sub">{r.lastDay}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > RANK_FOLD && (
        <div className="border-t border-line px-4 py-2.5 text-right">
          <button type="button" onClick={() => setAll((v) => !v)} className="inline-flex h-8 items-center rounded-md border border-line bg-white px-2.5 text-[12px] font-semibold text-ink hover:border-ink">
            {all ? `상위 ${RANK_FOLD}명만 보기` : `전체 보기 (상위 ${rows.length}명)`}
          </button>
        </div>
      )}
    </>
  );
}
