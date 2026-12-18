"use client";

import { useEffect, useRef, useState } from "react";
import type { ProductReviewCard } from "@/lib/server/reviews";
import { ReviewSourceBadge } from "./ReviewCardView";
import { Stars, day } from "./Stars";
import { imageSources } from "@/lib/image";
import { DEFAULT_REPLY_LABEL } from "@/lib/reply-label";

type Props = {
  /** 사진 후기 수 (0 이면 이 구역을 그리지 않는다) */
  total: number;
  reviews: ProductReviewCard[];
  /** 답변 머리말 (설정 branding.replyLabel). 없으면 '판매자 답변' */
  replyLabel?: string;
};

/** 자동으로 한 화면 넘어가는 간격 */
const PAGE_MS = 5000;

/**
 * 상품 상세 구매 영역 아래 'PHOTO REVIEW' 줄. 사진이 있는 후기만 보여 주고, 하나도 없으면 구역 자체를 그리지 않는다
 * (사진 없는 후기는 아래쪽 구매후기의 '일반후기' 탭에서 본다).
 * 메인 후기 구역과 같은 2행 슬라이드: PC 한 화면 10개, 모바일 4개, 5초마다 한 화면씩 넘어간다.
 * 카드를 누르면 후기 하나를 크게(이전/다음은 이 줄의 순서: 고정 → 베스트 → 최신), '후기 전체보기'는 아래쪽 구매후기 목록으로 내려간다.
 */
export function ReviewStrip({ total, reviews, replyLabel = DEFAULT_REPLY_LABEL }: Props) {
  const track = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState({ now: 1, all: 1 });
  const [paused, setPaused] = useState(false);
  /** 크게 보고 있는 후기의 자리 (reviews 의 몇 번째인지) */
  const [active, setActive] = useState<number | null>(null);

  const measure = () => {
    const el = track.current;
    if (!el) return;
    const all = Math.max(1, Math.round(el.scrollWidth / el.clientWidth));
    const now = Math.min(all, Math.round(el.scrollLeft / el.clientWidth) + 1);
    setPage((p) => (p.now === now && p.all === all ? p : { now, all }));
  };
  const move = (dir: number) => {
    const el = track.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    if (dir > 0 && el.scrollLeft >= max - 2) el.scrollTo({ left: 0, behavior: "smooth" });
    else el.scrollBy({ left: dir * el.clientWidth, behavior: "smooth" });
  };

  // 크기가 바뀌면(처음 그려질 때 포함) 화면 수를 다시 센다
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const resize = new ResizeObserver(measure);
    resize.observe(el);
    return () => resize.disconnect();
  }, []);

  // 후기를 크게 보고 있는 동안에는 넘기지 않는다
  const stopped = paused || active !== null || page.all < 2;
  useEffect(() => {
    if (stopped || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => {
      if (!document.hidden) move(1);
    }, PAGE_MS);
    return () => clearInterval(t);
  }, [stopped]);

  if (total === 0 || !reviews.length) return null;

  return (
    <section id="photo-reviews" aria-labelledby="photo-review-title" className="mt-12 scroll-mt-20 lg:mt-16">
      <div className="mb-4 flex items-center justify-between gap-3 lg:mb-5">
        <h2 id="photo-review-title" className="text-[17px] font-extrabold tracking-tight text-ink lg:text-[20px]">
          PHOTO REVIEW <span className="ml-1 text-[14px] font-bold text-brand lg:text-[16px]">{total.toLocaleString()}</span>
        </h2>
        <a href="#reviews" className="grid h-9 place-items-center rounded-md border border-line px-3 text-[13px] text-ink hover:border-ink lg:h-10 lg:px-4">
          후기 전체보기
        </a>
      </div>

      {/* 손을 떼면 6초 뒤 자동 넘김을 다시 시작한다 (만진 뒤 영영 멈추지 않게) */}
      <div onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onTouchStart={() => setPaused(true)} onTouchEnd={() => window.setTimeout(() => setPaused(false), 6000)}>
        <div
          ref={track}
          onScroll={measure}
          // 한 줄에 다 들어가는 수(모바일 2개, PC 5개 이하)면 1행만 쓴다 (빈 둘째 줄이 자리를 차지하지 않게)
          className={`no-scrollbar -mx-4 grid snap-x snap-mandatory grid-flow-col ${reviews.length <= 2 ? "grid-rows-1" : "grid-rows-2"} ${reviews.length <= 5 ? "lg:grid-rows-1" : "lg:grid-rows-2"} gap-x-3 gap-y-6 overflow-x-auto scroll-px-4 px-4 [grid-auto-columns:calc((100%-12px)/2)] lg:mx-0 lg:scroll-px-0 lg:gap-x-5 lg:gap-y-8 lg:px-0 lg:[grid-auto-columns:calc((100%-80px)/5)]`}
        >
          {reviews.map((r, i) => (
            // 모바일 2칸·PC 5칸이 한 화면: 화면 첫 칸에서만 멈춘다
            <button
              key={r.id}
              type="button"
              onClick={() => setActive(i)}
              className={`group min-w-0 text-left ${i % 4 < 2 ? "snap-start" : ""} ${i % 10 < 2 ? "lg:snap-start" : "lg:snap-align-none"}`}
            >
              <span className="relative block aspect-square overflow-hidden bg-[#f5f5f5]">
                {/* eslint-disable-next-line @next/next/no-img-element -- 업로드 때 미리 만든 크기(srcset, src/lib/image.ts) */}
                <img
                  {...imageSources(r.images[0], "(min-width: 1024px) 18vw, 45vw")}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"
                />
                {r.images.length > 1 && (
                  <span className="absolute right-2 top-2 rounded-full bg-black/55 px-2 py-0.5 text-[11px] font-semibold text-white">+{r.images.length - 1}</span>
                )}
              </span>
              <span className="mt-2.5 flex items-center justify-between">
                <Stars rating={r.rating} />
                <span className="text-[11px] text-[#999]">{r.author}</span>
              </span>
              <span className="mt-1.5 line-clamp-2 break-words text-[13px] leading-[1.55] text-ink">{r.content}</span>
              <ReviewSourceBadge review={r} className="mt-1" />
            </button>
          ))}
        </div>

        {page.all > 1 && (
          <div className="mt-6 flex items-center justify-center gap-4 lg:mt-8">
            <ArrowButton label="이전 후기" onClick={() => move(-1)} d="M15 6l-6 6 6 6" />
            <span className="flex items-center gap-3 text-[13px] tabular-nums text-sub">
              <b className="font-semibold text-ink">{String(page.now).padStart(2, "0")}</b>
              <span className="relative h-px w-24 bg-line lg:w-40">
                <span className="absolute inset-y-0 left-0 bg-ink transition-[width] duration-300" style={{ width: `${(page.now / page.all) * 100}%` }} />
              </span>
              {String(page.all).padStart(2, "0")}
            </span>
            <ArrowButton label="다음 후기" onClick={() => move(1)} d="M9 6l6 6-6 6" />
          </div>
        )}
      </div>

      <Modal open={active !== null} onClose={() => setActive(null)} title="후기">
        {active !== null && reviews[active] && (
          <ReviewDetail
            key={reviews[active].id}
            review={reviews[active]}
            replyLabel={replyLabel}
            position={`${active + 1} / ${reviews.length}`}
            onPrev={active > 0 ? () => setActive(active - 1) : undefined}
            onNext={active < reviews.length - 1 ? () => setActive(active + 1) : undefined}
          />
        )}
      </Modal>
    </section>
  );
}

function ArrowButton({ label, onClick, d }: { label: string; onClick: () => void; d: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="grid h-10 w-10 place-items-center border border-line text-ink transition-colors hover:border-ink"
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d={d} />
      </svg>
    </button>
  );
}

function ReviewDetail({ review: r, replyLabel, position, onPrev, onNext }: { review: ProductReviewCard; replyLabel: string; position: string; onPrev?: () => void; onNext?: () => void }) {
  // ←/→ 로 이전·다음 후기
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft" && onPrev) onPrev();
      else if (e.key === "ArrowRight" && onNext) onNext();
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onPrev, onNext]);
  const nav = "h-9 rounded-md border border-line px-3 text-[13px] text-ink hover:border-ink disabled:border-line disabled:text-[#ccc]";
  return (
    <div>
      {r.images.length > 0 && (
        <div className="no-scrollbar -mx-5 mb-4 flex snap-x snap-mandatory gap-2 overflow-x-auto px-5">
          {r.images.map((src) => (
            // eslint-disable-next-line @next/next/no-img-element -- 회원 업로드 이미지
            <img key={src} {...imageSources(src, "(min-width: 640px) 420px, 85vw", { animate: true })} alt="후기 사진" decoding="async" className="aspect-square w-[85%] shrink-0 snap-center rounded-lg object-cover sm:w-[70%]" />
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Stars rating={r.rating} />
        <span className="text-[12px] text-sub">
          {r.best && <span className="mr-1.5 rounded bg-brand-soft px-1.5 py-0.5 text-[11px] font-bold text-brand">BEST</span>}
          {r.author} · {day(r.createdAt)}
        </span>
        <ReviewSourceBadge review={r} />
      </div>
      {r.optionName && r.optionName !== "기본" && <p className="mt-1 text-[12px] text-[#999]">옵션: {r.optionName}</p>}
      <p className="mt-3 whitespace-pre-line text-[14px] leading-6 text-ink">{r.content}</p>
      {r.reply && (
        <div className="mt-4 rounded-lg bg-[#f7f7f8] p-3.5">
          <p className="text-[12px] font-bold text-ink">{replyLabel}</p>
          <p className="mt-1 whitespace-pre-line text-[13px] leading-6 text-sub">{r.reply}</p>
        </div>
      )}
      {(onPrev || onNext) && (
        <div className="mt-5 flex items-center justify-between border-t border-line pt-4">
          <button type="button" disabled={!onPrev} onClick={onPrev} className={nav}>
            ‹ 이전 후기
          </button>
          <span className="text-[12px] tabular-nums text-sub">{position}</span>
          <button type="button" disabled={!onNext} onClick={onNext} className={nav}>
            다음 후기 ›
          </button>
        </div>
      )}
    </div>
  );
}

/** 브라우저 기본 dialog: Esc·포커스 가두기를 그대로 쓴다. 바깥(배경)을 눌러도 닫힌다 */
function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      className={`m-auto max-h-[88dvh] w-[calc(100%-24px)] overflow-hidden rounded-2xl max-w-[520px] bg-white p-0 backdrop:bg-black/50`}
    >
      <div className="flex max-h-[88dvh] flex-col">
        <div className="flex shrink-0 items-center justify-between border-b border-line px-5 py-3.5">
          <h3 className="text-[15px] font-bold text-ink">{title}</h3>
          <button type="button" aria-label="닫기" onClick={onClose} className="grid h-8 w-8 place-items-center rounded-md text-sub hover:bg-[#f0f0f2] hover:text-ink">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-5">{children}</div>
      </div>
    </dialog>
  );
}
