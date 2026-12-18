"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ReviewSourceBadge, ReviewTile } from "@/components/review/ReviewCardView";
import { Stars } from "@/components/review/Stars";
import type { ReviewCard } from "@/lib/server/reviews";

function GridCard({ r }: { r: ReviewCard }) {
  const hasPhoto = r.images.length > 0;
  return (
    <Link href={`/product/${r.product.id}`} className="group block">
      {/* 사진 없는 후기는 글을 담은 칸으로 (상품 사진을 대신 넣지 않는다) */}
      <ReviewTile review={r} sizes="(min-width: 1024px) 18vw, 45vw" className="aspect-square" />
      <span className="mt-2.5 flex items-center justify-between gap-2">
        <Stars rating={r.rating} />
        <span className="text-[11px] text-[#999]">{r.author}</span>
      </span>
      {hasPhoto && <span className="mt-1.5 line-clamp-2 break-words text-[13px] leading-[1.55] text-ink">{r.content}</span>}
      <span className="mt-1 block truncate text-[12px] text-sub">{r.product.name}</span>
      <ReviewSourceBadge review={r} className="mt-1" />
    </Link>
  );
}

/** 자동으로 한 화면 넘어가는 간격 */
const PAGE_MS = 5000;
/** 손으로 넘긴 뒤 자동 넘김을 다시 시작하기까지 */
const RESUME_AFTER_TOUCH_MS = 6000;

const navBtn = "grid h-10 w-10 place-items-center border border-line text-ink transition-colors hover:border-ink";

/**
 * 후기를 2행으로 깔고 (PC 5칸, 모바일 2칸) 5초마다 한 화면씩 넘긴다. 끝에서는 처음으로 돌아간다.
 * 마우스를 올리거나 만지는 동안, 탭이 가려져 있는 동안, '동작 줄이기' 설정에서는 자동으로 넘기지 않는다.
 * 손을 떼면 6초 뒤 다시 넘기기 시작한다. 한 화면에 다 들어오면 넘김 버튼을 그리지 않는다.
 */
export function ReviewSlider({ reviews }: { reviews: ReviewCard[] }) {
  const track = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState({ now: 1, all: 1 });
  const [paused, setPaused] = useState(false);
  const resume = useRef<ReturnType<typeof setTimeout> | null>(null);

  const measure = useCallback(() => {
    const el = track.current;
    if (!el || !el.clientWidth) return;
    const all = Math.max(1, Math.round(el.scrollWidth / el.clientWidth));
    const now = Math.min(all, Math.round(el.scrollLeft / el.clientWidth) + 1);
    setPage((p) => (p.now === now && p.all === all ? p : { now, all }));
  }, []);

  const move = useCallback((dir: number) => {
    const el = track.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
    if (dir > 0 && el.scrollLeft >= max - 2) el.scrollTo({ left: 0, behavior });
    else if (dir < 0 && el.scrollLeft <= 2) el.scrollTo({ left: max, behavior });
    else el.scrollBy({ left: dir * el.clientWidth, behavior });
  }, []);

  // 크기가 바뀌면(처음 그려질 때 포함) 화면 수를 다시 센다
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const resize = new ResizeObserver(measure);
    resize.observe(el);
    return () => resize.disconnect();
  }, [measure]);

  const scrollable = page.all > 1;
  useEffect(() => {
    if (paused || !scrollable || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => {
      if (!document.hidden) move(1);
    }, PAGE_MS);
    return () => clearInterval(t);
  }, [paused, scrollable, move]);

  useEffect(() => () => void (resume.current && clearTimeout(resume.current)), []);

  const hold = () => {
    if (resume.current) clearTimeout(resume.current);
    setPaused(true);
  };
  const releaseLater = () => {
    if (resume.current) clearTimeout(resume.current);
    resume.current = setTimeout(() => setPaused(false), RESUME_AFTER_TOUCH_MS);
  };

  return (
    <div
      onMouseEnter={hold}
      onMouseLeave={() => setPaused(false)}
      onFocus={hold}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setPaused(false)}
      onTouchStart={hold}
      onTouchEnd={releaseLater}
      onTouchCancel={releaseLater}
    >
      <div
        ref={track}
        onScroll={measure}
        className="no-scrollbar -mx-4 grid snap-x snap-mandatory grid-flow-col grid-rows-2 gap-x-3 gap-y-7 overflow-x-auto scroll-px-4 px-4 [grid-auto-columns:calc((100%-12px)/2)] lg:mx-0 lg:scroll-px-0 lg:gap-x-5 lg:gap-y-9 lg:px-0 lg:[grid-auto-columns:calc((100%-80px)/5)]"
      >
        {reviews.map((r, i) => (
          // 모바일 2칸·PC 5칸이 한 화면: 화면 첫 칸에서만 멈춘다
          <div key={r.id} className={`min-w-0 ${i % 4 < 2 ? "snap-start" : ""} ${i % 10 < 2 ? "lg:snap-start" : "lg:snap-align-none"}`}>
            <GridCard r={r} />
          </div>
        ))}
      </div>
      {scrollable && (
        <div className="mt-7 flex items-center justify-center gap-4 lg:mt-9">
          <button type="button" aria-label="이전 후기" onClick={() => move(-1)} className={navBtn}>
            <span aria-hidden>←</span>
          </button>
          <span className="flex items-center gap-3 text-[13px] tabular-nums text-sub" aria-label={`${page.all}쪽 중 ${page.now}쪽`}>
            <b className="font-semibold text-ink">{String(page.now).padStart(2, "0")}</b>
            <span className="relative h-px w-24 bg-line lg:w-40">
              <span className="absolute inset-y-0 left-0 bg-ink transition-[width] duration-300" style={{ width: `${(page.now / page.all) * 100}%` }} />
            </span>
            {String(page.all).padStart(2, "0")}
          </span>
          <button type="button" aria-label="다음 후기" onClick={() => move(1)} className={navBtn}>
            <span aria-hidden>→</span>
          </button>
        </div>
      )}
    </div>
  );
}
