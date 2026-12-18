"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

/** 자동으로 넘어가는 간격 */
const INTERVAL_MS = 4000;
/** 손으로 넘긴 뒤 자동 넘김을 다시 시작하기까지 */
const RESUME_AFTER_TOUCH_MS = 6000;

const arrow =
  "absolute top-[32%] z-10 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full border border-line bg-white/95 text-ink shadow-md transition-colors hover:border-ink lg:top-[36%] lg:h-11 lg:w-11";

/**
 * 메인 REVIEW 줄: 양쪽 화살표로 한 장씩 넘기고, 가만히 두면 4초마다 다음 후기로 넘어간다.
 * 마지막에서 다음을 누르면(또는 자동으로) 처음으로 돌아간다. 마우스를 올리거나 만지는 동안,
 * 탭이 가려져 있는 동안, '동작 줄이기' 설정에서는 자동으로 넘기지 않는다. 손으로 밀어 넘기는 것도 그대로 된다.
 */
export function ReviewCarousel({ children }: { children: ReactNode }) {
  const track = useRef<HTMLDivElement>(null);
  const [paused, setPaused] = useState(false);
  const [scrollable, setScrollable] = useState(false);
  const resume = useRef<ReturnType<typeof setTimeout> | null>(null);

  const move = useCallback((dir: 1 | -1) => {
    const el = track.current;
    if (!el) return;
    const cards = el.children;
    // 한 장 폭 + 사이 간격
    const step = cards.length > 1 ? (cards[1] as HTMLElement).offsetLeft - (cards[0] as HTMLElement).offsetLeft : el.clientWidth;
    const max = el.scrollWidth - el.clientWidth;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let left = el.scrollLeft + dir * step;
    if (dir === 1 && el.scrollLeft >= max - 4) left = 0;
    else if (dir === -1 && el.scrollLeft <= 4) left = max;
    el.scrollTo({ left, behavior: reduce ? "auto" : "smooth" });
  }, []);

  // 카드가 화면 폭보다 적으면 화살표·자동 넘김이 필요 없다
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const check = () => setScrollable(el.scrollWidth - el.clientWidth > 4);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (paused || !scrollable) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => {
      if (!document.hidden) move(1);
    }, INTERVAL_MS);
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
      className="relative"
      aria-roledescription="carousel"
      onMouseEnter={hold}
      onMouseLeave={() => setPaused(false)}
      onFocus={hold}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setPaused(false)}
      onTouchStart={hold}
      onTouchEnd={releaseLater}
    >
      {/* 모바일: 한 장씩 크게 넘겨 보는 카드(다음 카드가 살짝 보이게), PC: 4~5열 */}
      <div
        ref={track}
        className="no-scrollbar -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-px-4 px-4 pb-1 lg:mx-0 lg:scroll-px-0 lg:gap-6 lg:px-0"
      >
        {children}
      </div>
      {scrollable && (
        <>
          <button type="button" aria-label="이전 후기" onClick={() => move(-1)} className={`${arrow} -left-1 lg:-left-5`}>
            <Chevron dir="left" />
          </button>
          <button type="button" aria-label="다음 후기" onClick={() => move(1)} className={`${arrow} -right-1 lg:-right-5`}>
            <Chevron dir="right" />
          </button>
        </>
      )}
    </div>
  );
}

function Chevron({ dir }: { dir: "left" | "right" }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={dir === "left" ? "m15 6-6 6 6 6" : "m9 6 6 6-6 6"} />
    </svg>
  );
}
