"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/client/api";
import { ReviewSourceBadge } from "./ReviewCardView";
import { Stars, day } from "./Stars";
import { useHashScroll } from "./useHashScroll";
import { thumbSrc } from "@/lib/image";
import { DEFAULT_REPLY_LABEL } from "@/lib/reply-label";

type Review = {
  id: number;
  rating: number;
  content: string;
  images: string[];
  author: string;
  optionName: string | null;
  createdAt: string;
  reply: string | null;
  best?: boolean;
  repliedAt: string | null;
  /** imported = 이전 쇼핑몰에서 옮겨 온 후기 */
  source?: "purchase" | "imported";
  /** 관리자가 다른 상품에서 옮긴 구매 후기 */
  moved?: boolean;
};
/** count·photoCount 는 보이는 후기 전체, avg·dist·rated 는 이 상품의 구매 인증 후기만, imported 는 이전 쇼핑몰 후기, moved 는 다른 상품에서 옮겨진 후기 */
type Summary = { count: number; avg: number; dist: number[]; photoCount: number; rated: number; imported: { count: number; avg: number }; moved?: { count: number } };
type Res = { page: number; pages: number; total: number; reviews: Review[]; summary: Summary | null; replyLabel?: string };
type Sort = "recent" | "high" | "low";
type Kind = "all" | "photo" | "text";

const SORTS: [Sort, string][] = [
  ["recent", "최신순"],
  ["high", "별점 높은순"],
  ["low", "별점 낮은순"],
];

/** 상품 상세 아래쪽 후기 목록: 전체후기 · 포토후기 · 일반후기(사진 없는 후기) 탭 */
export function ProductReviews({ productId }: { productId: string }) {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [kind, setKind] = useState<Kind>("all");
  const [sort, setSort] = useState<Sort>("recent");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [replyLabel, setReplyLabel] = useState(DEFAULT_REPLY_LABEL);
  const seq = useRef(0);

  const load = useCallback(
    async (p: number) => {
      const mine = ++seq.current; // 필터를 빠르게 바꿀 때 늦게 온 이전 응답은 버린다
      setLoading(true);
      setError(false);
      try {
        const qs = new URLSearchParams({ page: String(p), sort, ...(kind !== "all" ? { kind } : {}) });
        const r = await api<Res>(`/api/products/${productId}/reviews?${qs}`);
        if (mine !== seq.current) return;
        if (r.summary) setSummary(r.summary);
        if (r.replyLabel) setReplyLabel(r.replyLabel);
        setReviews((prev) => (p === 1 ? r.reviews : [...prev, ...r.reviews]));
        setPage(r.page);
        setPages(r.pages);
        setTotal(r.total);
      } catch {
        if (mine === seq.current) setError(true);
      } finally {
        if (mine === seq.current) setLoading(false);
      }
    },
    [productId, kind, sort],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 필터가 바뀌면 첫 페이지를 다시 불러온다
    load(1);
  }, [load]);

  useHashScroll("reviews", !loading);

  return (
    <section id="reviews" className="mt-14 scroll-mt-20 border-t border-line pt-8 lg:mt-20">
      <h2 className="mb-5 text-[16px] font-bold text-ink">
        후기 <span className="text-brand">{summary?.count ?? 0}</span>
      </h2>

      {/* 평균 별점과 분포는 이 상품을 구매한 고객의 후기만으로 낸다 (가져온 후기·다른 상품에서 옮겨진 후기 제외) */}
      {summary && summary.rated > 0 && (
        <div className="mb-6 flex flex-col gap-5 rounded-2xl bg-[#f7f7f8] p-5 sm:flex-row sm:items-center sm:gap-10">
          <div className="flex flex-col items-center gap-1.5 sm:w-40">
            <p className="text-[32px] font-extrabold leading-none text-ink">{summary.avg.toFixed(1)}</p>
            <Stars rating={summary.avg} size="md" />
            <p className="text-[12px] text-sub">구매 후기 {summary.rated.toLocaleString()}개 평균</p>
          </div>
          <ul className="flex-1 space-y-1.5">
            {[5, 4, 3, 2, 1].map((n) => {
              const c = summary.dist[n - 1] ?? 0;
              const pct = summary.rated ? Math.round((c / summary.rated) * 100) : 0;
              return (
                <li key={n} className="flex items-center gap-2 text-[12px] text-sub">
                  <span className="w-6 shrink-0">{n}점</span>
                  <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-line">
                    <span className="block h-full rounded-full bg-brand" style={{ width: `${pct}%` }} />
                  </span>
                  <span className="w-8 shrink-0 text-right tabular-nums">{c}</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {summary && summary.imported.count > 0 && (
        <p className="mb-6 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-line px-4 py-3 text-[12px] leading-5 text-sub">
          <span className="rounded bg-[#f1f1f4] px-1.5 py-0.5 text-[11px] font-semibold">이전 쇼핑몰 후기</span>
          <span>
            {summary.imported.count.toLocaleString()}개 · 평균 {summary.imported.avg.toFixed(1)}점. 이전 쇼핑몰에서 작성된 후기를 옮겨 온 것으로, 위 구매 후기 평균에는 넣지 않았어요.
          </span>
        </p>
      )}

      {summary && (summary.moved?.count ?? 0) > 0 && (
        <p className="mb-6 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-line px-4 py-3 text-[12px] leading-5 text-sub">
          <span className="rounded bg-[#f1f1f4] px-1.5 py-0.5 text-[11px] font-semibold">다른 상품에서 옮겨진 후기</span>
          <span>{summary.moved!.count.toLocaleString()}개. 다른 상품을 구매한 고객의 후기를 옮겨 온 것으로, 구매 후기 평균에는 넣지 않았어요.</span>
        </p>
      )}

      {summary && summary.count > 0 && (
        <div className="mb-2 flex flex-wrap items-end justify-between gap-x-2 gap-y-3 border-b border-line">
          <div role="tablist" aria-label="후기 종류" className="flex gap-5 lg:gap-7">
            {(
              [
                ["all", "전체후기", summary.count],
                ["photo", "포토후기", summary.photoCount],
                ["text", "일반후기", summary.count - summary.photoCount],
              ] as const
            ).map(([v, label, n]) => (
              <button
                key={v}
                type="button"
                role="tab"
                aria-selected={kind === v}
                onClick={() => setKind(v)}
                className={`-mb-px border-b-2 pb-3 text-[14px] lg:text-[15px] ${kind === v ? "border-ink font-bold text-ink" : "border-transparent text-sub hover:text-ink"}`}
              >
                {label} <span className={`tabular-nums ${kind === v ? "text-brand" : ""}`}>{n.toLocaleString()}</span>
              </button>
            ))}
          </div>
          <select
            aria-label="후기 정렬"
            value={sort}
            onChange={(e) => setSort(e.target.value as Sort)}
            className="mb-2.5 h-8 rounded-lg border border-line bg-white px-2 text-[12px] text-ink"
          >
            {SORTS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </div>
      )}

      {error ? (
        <p className="py-10 text-center text-[13px] text-sub">
          후기를 불러오지 못했습니다.{" "}
          <button type="button" className="underline" onClick={() => load(1)}>
            다시 시도
          </button>
        </p>
      ) : !loading && reviews.length === 0 ? (
        <p className="py-10 text-center text-[13px] text-sub">{kind === "photo" ? "포토후기가 아직 없습니다." : kind === "text" ? "일반후기가 아직 없습니다." : "아직 작성된 후기가 없습니다. 구매 후 첫 후기를 남겨 주세요."}</p>
      ) : (
        <ul className="divide-y divide-line">
          {reviews.map((r) => (
            <li key={r.id} className="py-5">
              <div className="flex flex-wrap items-center gap-2">
                <Stars rating={r.rating} />
                <span className="text-[12px] text-sub">
                  {r.best && <span className="mr-1.5 rounded bg-brand-soft px-1.5 py-0.5 text-[11px] font-bold text-brand">BEST</span>}
                  {r.author} · {day(r.createdAt)}
                </span>
                <ReviewSourceBadge review={r} />
              </div>
              {r.optionName && <p className="mt-1 text-[12px] text-[#999]">옵션: {r.optionName}</p>}
              <p className="mt-2 whitespace-pre-line text-[14px] leading-6 text-ink">{r.content}</p>
              {r.images.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {r.images.map((src) => (
                    <a key={src} href={src} target="_blank" rel="noopener noreferrer" className="block h-20 w-20 overflow-hidden rounded-lg bg-[#f2f2f2]">
                      {/* eslint-disable-next-line @next/next/no-img-element -- 회원 업로드 이미지 */}
                      <img src={thumbSrc(src)} alt="후기 사진" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                    </a>
                  ))}
                </div>
              )}
              {r.reply && (
                <div className="mt-3 rounded-lg bg-[#f7f7f8] p-3.5">
                  <p className="text-[12px] font-bold text-ink">
                    {replyLabel} {r.repliedAt && <span className="ml-1 font-normal text-[#999]">{day(r.repliedAt)}</span>}
                  </p>
                  <p className="mt-1 whitespace-pre-line text-[13px] leading-6 text-sub">{r.reply}</p>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {loading && <p className="py-6 text-center text-[13px] text-sub">불러오는 중…</p>}
      {!loading && !error && page < pages && (
        <button
          type="button"
          onClick={() => load(page + 1)}
          className="mt-4 h-11 w-full rounded-lg border border-line text-[13px] font-semibold text-ink hover:border-ink"
        >
          후기 더 보기 ({reviews.length}/{total})
        </button>
      )}
    </section>
  );
}
