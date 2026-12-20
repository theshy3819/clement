"use client";

import { Children, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

/** 자동으로 한 칸 넘어가는 간격 */
const AUTO_MS = 4000;

/**
 * 가로로 넘기는 한 줄 진열의 틀.
 * - 시간이 지나면 한 칸씩 저절로 넘어가고, 끝에 닿으면 처음으로 돌아간다.
 *   마우스를 올리거나 손으로 넘기기 시작하면 멈추고, 화면에 보일 때만 움직인다.
 * - PC 에서는 양옆에 넘기는 버튼을 둔다 (한 번에 한 화면). 모바일은 손으로 넘긴다.
 * - twoRowsOnMobile: PC 폭(lg) 아래에서는 한 화면에 2개씩 두 줄(1 2 / 3 4)로 놓고, 네 개 한 묶음씩 넘긴다. PC 는 그대로 한 줄.
 */
export function SlideTrack({
  children,
  itemClassName,
  label,
  twoRowsOnMobile = false,
}: {
  children: ReactNode;
  itemClassName: string;
  label: string;
  twoRowsOnMobile?: boolean;
}) {
  const track = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ start: true, end: true });
  /** 첫 카드의 폭 = 정사각형 사진의 높이. 버튼을 사진 가운데 높이에 맞춘다 */
  const [thumb, setThumb] = useState(0);
  const [paused, setPaused] = useState(false);
  const [visible, setVisible] = useState(false);

  const measure = () => {
    const el = track.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    const start = el.scrollLeft <= 1;
    const end = el.scrollLeft >= max - 1;
    setEdge((prev) => (prev.start === start && prev.end === end ? prev : { start, end }));
    setThumb((el.firstElementChild as HTMLElement | null)?.offsetWidth ?? 0);
  };

  /** dir: -1 이전, 1 다음. page 면 한 화면, 아니면 한 칸 */
  const move = (dir: number, page: boolean) => {
    const el = track.current;
    if (!el) return;
    const gap = parseFloat(getComputedStyle(el).columnGap) || 0;
    const card = (el.firstElementChild as HTMLElement | null)?.offsetWidth ?? el.clientWidth;
    // 두 줄 모양(모바일)일 때는 항상 한 묶음(두 칸)씩 넘긴다
    const step = getComputedStyle(el).display === "grid" ? 2 * (card + gap) : (page ? el.clientWidth : card) + gap;
    el.scrollBy({ left: dir * step, behavior: "smooth" });
  };

  // 크기가 바뀌면 버튼 위치·끝 여부를 다시 잰다 (observe 직후 한 번 불린다)
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const resize = new ResizeObserver(measure);
    resize.observe(el);
    const seen = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { threshold: 0.4 });
    seen.observe(el);
    return () => {
      resize.disconnect();
      seen.disconnect();
    };
  }, []);

  useEffect(() => {
    if (paused || !visible) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => {
      const el = track.current;
      if (!el) return;
      const max = el.scrollWidth - el.clientWidth;
      if (max <= 1) return;
      if (el.scrollLeft >= max - 1) el.scrollTo({ left: 0, behavior: "smooth" });
      else move(1, false);
    }, AUTO_MS);
    return () => clearInterval(t);
  }, [paused, visible]);

  return (
    <div
      role="group"
      aria-roledescription="carousel"
      aria-label={label}
      className="relative"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      onTouchStart={() => setPaused(true)}
    >
      <div
        ref={track}
        onScroll={measure}
        className={`no-scrollbar -mx-4 snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain scroll-px-4 px-4 lg:mx-0 lg:scroll-px-0 lg:gap-5 lg:px-0 ${
          twoRowsOnMobile ? "grid grid-rows-[auto_auto] gap-y-8 [grid-auto-columns:calc((100%-12px)/2)] lg:flex" : "flex"
        }`}
      >
        {Children.map(children, (child, i) =>
          twoRowsOnMobile ? (
            // 네 개 한 묶음: 앞의 둘은 윗줄, 뒤의 둘은 아랫줄. 묶음의 첫 칸에서만 멈춘다 (PC 는 칸마다)
            <div
              style={{ "--r": i % 4 < 2 ? 1 : 2, "--c": Math.floor(i / 4) * 2 + (i % 2) + 1 } as CSSProperties}
              className={`shrink-0 [grid-column:var(--c)] [grid-row:var(--r)] ${i % 4 === 0 ? "snap-start" : "lg:snap-start"} ${itemClassName}`}
            >
              {child}
            </div>
          ) : (
            <div className={`shrink-0 snap-start ${itemClassName}`}>{child}</div>
          ),
        )}
      </div>

      {[-1, 1].map((d) => {
        const off = d < 0 ? edge.start : edge.end;
        return (
          <button
            key={d}
            type="button"
            aria-label={d < 0 ? `${label} 이전 상품` : `${label} 다음 상품`}
            disabled={off}
            onClick={() => move(d, true)}
            style={{ top: thumb / 2 }}
            className={`absolute hidden h-12 w-12 -translate-y-1/2 place-items-center bg-white text-[16px] text-ink shadow-[0_2px_12px_rgba(0,0,0,0.14)] transition-[opacity,background-color,color] duration-200 hover:bg-ink hover:text-white lg:grid ${
              d < 0 ? "left-3" : "right-3"
            } ${off || !thumb ? "pointer-events-none opacity-0" : "opacity-100"}`}
          >
            <span aria-hidden>{d < 0 ? "←" : "→"}</span>
          </button>
        );
      })}
    </div>
  );
}
