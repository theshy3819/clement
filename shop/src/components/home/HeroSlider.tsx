"use client";

import Link from "next/link";
import { heroTextLayout } from "@/lib/hero-text";
import { imageSources } from "@/lib/image";
import { DEFAULT_SHOP_NOW_LABEL } from "@/lib/shop-copy";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Banner } from "@/lib/commerce";

/** 자동으로 넘어가는 간격 */
const INTERVAL_MS = 5500;
/** 손으로 만진 뒤 자동 넘김을 다시 시작하기까지 */
const RESUME_AFTER_TOUCH_MS = 6000;

const two = (n: number) => String(n).padStart(2, "0");


/** <picture> 의 PC 용 <source> 속성 */
function pcSource(url: string) {
  const { src, srcSet } = imageSources(url, "100vw");
  return { srcSet: srcSet ?? src, sizes: "100vw" };
}

/** 배너 한 장의 크기: PC 는 1920×600 비율(좁은 PC 화면에서는 글자·버튼이 겹치지 않게 최소 420px), 모바일은 720×767 비율 */
const SLIDE =
  "group relative aspect-[720/767] max-h-[720px] w-full shrink-0 snap-start overflow-hidden text-white lg:aspect-[1920/600] lg:max-h-none lg:min-h-[420px]";

const DESKTOP = "(min-width: 1024px)";
const watchDesktop = (fn: () => void) => {
  const mq = window.matchMedia(DESKTOP);
  mq.addEventListener("change", fn);
  return () => mq.removeEventListener("change", fn);
};

/**
 * 모션 배너: 관리자가 올린 HTML 을 격리된 틀(sandbox, 스크립트만 허용)에 띄운다. 쇼핑몰의 쿠키·화면에는 닿지 못한다.
 * 화면 폭에 맞는 파일 하나만 받도록 브라우저에서 PC/모바일을 고른 뒤에 그린다 (서버에서는 그리지 않는다).
 * 누르기·밀기는 틀이 가로채지 않고 바깥의 배너 링크·슬라이드가 받는다.
 */
function MotionFrame({ pc, mobile, title, eager }: { pc: string; mobile?: string; title: string; eager: boolean }) {
  const desktop = useSyncExternalStore<boolean | null>(
    watchDesktop,
    () => window.matchMedia(DESKTOP).matches,
    () => null,
  );
  if (desktop === null) return null;
  return (
    <iframe
      key={desktop ? "pc" : "m"}
      src={desktop ? pc : (mobile ?? pc)}
      title={title}
      sandbox="allow-scripts"
      loading={eager ? "eager" : "lazy"}
      tabIndex={-1}
      className="pointer-events-none absolute inset-0 h-full w-full border-0"
    />
  );
}

/**
 * 메인 큰 배너: 화면 가득(좌우 여백 없음, PC 1920×600 비율), 헤더 바로 아래에서 시작한다 (헤더와 겹치지 않음).
 * 글자는 흰색이고 자리는 배너마다 정한다 (가로 3 × 세로 3, 기본 왼쪽 아래). 밝은 배너에서도 읽히도록 글자 쪽에 어두운 막을 깐다.
 * 여러 장이면 저절로 넘어간다. 마우스를 올린 동안, 손으로 만진 뒤 잠깐, 탭이 가려진 동안, 멈춤 버튼을 누른 뒤, '동작 줄이기' 설정에서는 넘기지 않는다.
 */
export function HeroSlider({ banners, cta = DEFAULT_SHOP_NOW_LABEL }: { banners: Banner[]; /** 배너의 이동 문구 (설정 branding.shopNowLabel) */ cta?: string }) {
  const track = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  /** 마우스가 올라가 있음 */
  const [hover, setHover] = useState(false);
  /** 손으로 만지는 중이거나 방금 만짐 */
  const [touched, setTouched] = useState(false);
  /** 고객이 멈춤 버튼을 누름 */
  const [stopped, setStopped] = useState(false);
  const resume = useRef<ReturnType<typeof setTimeout> | null>(null);
  const paused = hover || touched || stopped;

  const go = (i: number) => {
    const el = track.current;
    if (el) el.scrollTo({ left: i * el.clientWidth, behavior: "smooth" });
  };

  const count = banners.length;

  useEffect(() => {
    if (paused || count < 2) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // index 가 바뀌면(손으로 넘김 포함) 간격을 처음부터 다시 센다. 탭이 가려져 있는 동안은 건너뛴다
    const t = setInterval(() => {
      if (!document.hidden) go((index + 1) % count);
    }, INTERVAL_MS);
    return () => clearInterval(t);
  }, [index, paused, count]);

  useEffect(() => () => void (resume.current && clearTimeout(resume.current)), []);

  // 손을 댄 동안은 멈추고, 손을 뗀 뒤 잠깐 지나면 다시 넘긴다 (한 번 만지면 영영 멈추지 않게)
  const hold = () => {
    if (resume.current) clearTimeout(resume.current);
    setTouched(true);
  };
  const release = () => {
    if (resume.current) clearTimeout(resume.current);
    resume.current = setTimeout(() => setTouched(false), RESUME_AFTER_TOUCH_MS);
  };

  if (!count) return null;
  const many = count > 1;
  return (
    <section
      aria-roledescription="carousel"
      aria-label="메인 배너"
      className="relative bg-ink"
      // 터치 기기가 흉내 내는 마우스 이벤트(떠나는 이벤트가 오지 않는다)에 멈춘 채로 남지 않게 진짜 마우스만 본다
      onPointerEnter={(e) => e.pointerType === "mouse" && setHover(true)}
      onPointerLeave={() => setHover(false)}
      onTouchStart={hold}
      onTouchEnd={release}
      onTouchCancel={release}
    >
      <div
        ref={track}
        onScroll={(e) => {
          const el = e.currentTarget;
          setIndex(Math.round(el.scrollLeft / el.clientWidth));
        }}
        className="no-scrollbar flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain"
      >
        {banners.map((b, i) => {
          const text = heroTextLayout(b.textAlign, b.textValign);
          const external = /^https:\/\//.test(b.href);
          return (
          <Link
            key={b.id}
            href={b.href}
            {...(external && { target: "_blank", rel: "noopener noreferrer" })}
            aria-label={`${i + 1} / ${count}: ${b.title.replace("\n", " ")}${external ? " (새 창)" : ""}`}
            className={SLIDE}
          >
            <div className="absolute inset-0" style={{ background: b.background }}>
              {b.htmlUrl && <MotionFrame pc={b.htmlUrl} mobile={b.mobileHtmlUrl} title={b.title.replace("\n", " ")} eager={i === 0} />}
              {!b.htmlUrl && (b.mobileImageUrl ?? b.imageUrl) && (
                // 모바일용 이미지가 따로 있으면 PC 폭(lg)부터만 PC 이미지로 바꾼다. 첫 배너는 첫 화면이라 먼저 받는다
                <picture>
                  {b.mobileImageUrl && b.imageUrl && <source media="(min-width: 1024px)" {...pcSource(b.imageUrl)} />}
                  <img
                    {...imageSources((b.mobileImageUrl ?? b.imageUrl)!, "100vw")}
                    alt=""
                    loading={i === 0 ? "eager" : "lazy"}
                    fetchPriority={i === 0 ? "high" : undefined}
                    decoding="async"
                    className="h-full w-full object-cover transition-transform duration-[1600ms] ease-out group-hover:scale-[1.03]"
                  />
                </picture>
              )}
            </div>
            {/* 글자가 들어간 이미지 배너는 제목을 겹치지 않고 이미지만 보여 준다 */}
            {b.hideText || b.htmlUrl ? null : (
              <>
                <div className={`absolute inset-0 ${text.scrim}`} aria-hidden />

                {/* 아래 여백은 번호·막대 표시 자리. 오른쪽 정렬은 PC 의 이전·다음 버튼과 겹치지 않게 더 띄운다 */}
                <div className={`shell absolute inset-0 pb-24 pt-10 lg:pt-[clamp(40px,4vw,72px)] ${text.align === "right" ? "lg:pb-28" : "lg:pb-[clamp(64px,5vw,96px)]"} ${text.box}`}>
                  {b.eyebrow && (
                    <p className="mb-4 text-[12px] font-semibold uppercase tracking-[0.28em] text-white/80 lg:mb-3 lg:text-[13px]">{b.eyebrow}</p>
                  )}
                  <p className="whitespace-pre-line text-[40px] font-extrabold uppercase leading-[1.04] tracking-[-0.02em] sm:text-[56px] lg:text-[clamp(36px,3.6vw,72px)]">
                    {b.title}
                  </p>
                  {b.subtitle && <p className="mt-5 max-w-[32em] text-[14px] leading-relaxed text-white/80 lg:mt-3 lg:text-[clamp(14px,1.1vw,17px)]">{b.subtitle}</p>}
                  <span className="mt-7 inline-flex items-center gap-3 border-b border-white/80 pb-1.5 text-[12px] font-semibold tracking-[0.22em] transition-[gap] duration-300 group-hover:gap-5 lg:mt-5 lg:text-[13px]">
                    {cta} <span aria-hidden>→</span>
                  </span>
                </div>
              </>
            )}
          </Link>
          );
        })}
      </div>

      {many && (
        <div className="shell pointer-events-none absolute inset-x-0 bottom-8 flex items-center gap-5 text-white lg:bottom-10">
          <button
            type="button"
            aria-pressed={stopped}
            aria-label="자동 넘김 멈춤"
            title={stopped ? "자동 넘김 다시 시작" : "자동 넘김 멈춤"}
            onClick={() => setStopped((v) => !v)}
            className="pointer-events-auto -ml-2 grid h-9 w-9 place-items-center text-white/80 transition-colors hover:text-white motion-reduce:hidden"
          >
            <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden>
              {stopped ? <path d="M2.5 1v10l8-5z" /> : <path d="M2 1h3v10H2zM7 1h3v10H7z" />}
            </svg>
          </button>
          <p className="-ml-3 text-[12px] font-semibold tabular-nums tracking-[0.18em]" aria-hidden>
            {two(index + 1)} <span className="text-white/50">/ {two(count)}</span>
          </p>
          <div className="pointer-events-auto flex flex-1 gap-1.5 lg:max-w-[420px]">
            {Array.from({ length: count }, (_, i) => (
              <button
                key={i}
                type="button"
                aria-label={`${i + 1}번 배너 보기`}
                aria-current={i === index}
                onClick={() => go(i)}
                className="group/dot h-6 flex-1"
              >
                <span className={`block h-[2px] transition-colors duration-300 ${i === index ? "bg-white" : "bg-white/30 group-hover/dot:bg-white/60"}`} />
              </button>
            ))}
          </div>
          <div className="pointer-events-auto ml-auto hidden gap-2 lg:flex">
            {[-1, 1].map((d) => (
              <button
                key={d}
                type="button"
                aria-label={d < 0 ? "이전 배너" : "다음 배너"}
                onClick={() => go((index + d + count) % count)}
                className="grid h-11 w-11 place-items-center border border-white/40 text-[15px] transition-colors hover:bg-white hover:text-ink"
              >
                {d < 0 ? "←" : "→"}
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
