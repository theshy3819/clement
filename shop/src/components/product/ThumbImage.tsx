"use client";

import { useEffect, useRef, useState } from "react";
import { imageSources, listAnimationSrc } from "@/lib/image";

/** 전환 썸네일이 한 장에서 다음 장으로 넘어가는 간격 */
export const SLIDE_INTERVAL_MS = 2000;

/**
 * 화면의 모든 전환 썸네일이 같은 순간에 넘어가도록 시계 하나를 같이 쓴다.
 * 카드마다 따로 타이머를 돌리면 사진을 다 받은 시점이 제각각이라 엇박자로 넘어간다.
 * 시각(Date.now)을 간격으로 나눈 몫(tick)을 모두에게 알리고, 카드는 tick 으로 몇 번째 장인지 정한다.
 */
const subscribers = new Set<(tick: number) => void>();
let clock: ReturnType<typeof setTimeout> | null = null;
const tickNow = () => Math.floor(Date.now() / SLIDE_INTERVAL_MS);
function scheduleTick() {
  // 다음 간격 경계(2초 단위)에 맞춰 깨어난다 (setInterval 처럼 밀리지 않는다)
  clock = setTimeout(() => {
    const t = tickNow();
    for (const f of subscribers) f(t);
    scheduleTick();
  }, SLIDE_INTERVAL_MS - (Date.now() % SLIDE_INTERVAL_MS) + 10);
}
function subscribeTick(f: (tick: number) => void) {
  subscribers.add(f);
  if (!clock) scheduleTick();
  return () => {
    subscribers.delete(f);
    if (subscribers.size === 0 && clock) {
      clearTimeout(clock);
      clock = null;
    }
  };
}

/** '동작 줄이기'나 데이터 절약 모드를 켠 사람에게는 움직이지 않는다 */
function motionAllowed() {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  return !(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
}

/**
 * 상품 대표 사진 <img>.
 * - slides(전환 썸네일 2~5장)가 있으면: 첫 장을 보여 주고, 화면에 보이는 동안 2초마다 다음 장으로 바꾼다.
 *   나머지 장은 화면에 들어온 뒤에야 받고, 다 받은 뒤에 넘기기 시작하므로 받는 동안 빈칸이 생기지 않는다.
 *   넘기는 시점은 공용 시계(subscribeTick)에 맞추므로 늦게 받은 카드도 다음 경계부터 다른 카드와 같은 장으로 함께 넘어간다.
 *   화면의 <img> 와 같은 크기 후보(srcset)로 미리 받으므로 바꿀 때는 이미 받은 파일을 그대로 쓴다. 움짤보다 훨씬 가볍다.
 * - animate: 움직이는 큰 사진을 그대로 보여 준다 (상세 페이지).
 * - 목록(animate 아님): 정지 사진을 먼저 보여 주고, 움직이는 사진이면 카드가 화면에 보이는 동안만
 *   목록용 작은 움직이는 사진(-m640)으로 바꾼다. 화면 밖으로 나가면 정지 사진으로 돌아간다.
 *   미리 받아 본 뒤에 바꾸므로 받는 동안 빈칸이 생기지 않고, 파일이 없으면(예전에 올린 사진) 정지 사진 그대로 둔다.
 */
export function ThumbImage({
  url,
  slides,
  alt,
  sizes,
  animate = false,
  priority = false,
  className,
}: {
  url: string;
  slides?: string[];
  alt: string;
  sizes: string;
  animate?: boolean;
  priority?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLImageElement>(null);
  const slideList = slides && slides.length >= 2 ? slides : null;
  const slideKey = slideList?.join("|") ?? "";
  const moving = animate || slideList ? null : listAnimationSrc(url);
  const [playing, setPlaying] = useState(false);
  const [slide, setSlide] = useState(0);

  // 움짤: 화면에 보일 때만 작은 움직이는 사진으로
  useEffect(() => {
    const el = ref.current;
    if (!moving || !el || !motionAllowed()) return;

    let visible = false;
    let state: "idle" | "loading" | "ready" | "failed" = "idle";
    let pre: HTMLImageElement | null = null;
    const io = new IntersectionObserver(
      ([entry]) => {
        visible = entry.isIntersecting;
        if (!visible) return setPlaying(false);
        if (state === "ready") return setPlaying(true);
        if (state !== "idle") return;
        state = "loading";
        pre = new Image();
        pre.onload = () => {
          state = "ready";
          if (visible) setPlaying(true);
        };
        pre.onerror = () => {
          state = "failed";
        };
        pre.src = moving;
      },
      { threshold: 0.25 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      if (pre) pre.onload = pre.onerror = null;
      setPlaying(false);
    };
  }, [moving]);

  // 전환 썸네일: 화면에 보일 때 나머지 장을 받고, 받은 장들만 2초마다 차례로 (공용 시계에 맞춰 모든 카드가 함께)
  useEffect(() => {
    const el = ref.current;
    const list = slideKey ? slideKey.split("|") : [];
    if (list.length < 2 || !el || !motionAllowed()) return;

    let visible = false;
    let started = false;
    let ready: number[] = [0];
    let unsubscribe: (() => void) | null = null;
    const pres: HTMLImageElement[] = [];
    const run = () => {
      if (unsubscribe || !visible || ready.length < 2) return;
      // 지금 바로 바꾸지 않고 다음 경계에서 다른 카드와 함께 넘어간다
      unsubscribe = subscribeTick((t) => setSlide(ready[t % ready.length]));
    };
    const stop = () => {
      unsubscribe?.();
      unsubscribe = null;
    };
    const preload = () => {
      started = true;
      let left = list.length - 1;
      const loaded: number[] = [];
      list.slice(1).forEach((src, j) => {
        const s: { src: string; srcSet?: string; sizes?: string } = imageSources(src, sizes, { animate });
        const pre = new Image();
        pres.push(pre);
        const done = (ok: boolean) => {
          if (ok) loaded.push(j + 1);
          if (--left > 0) return;
          ready = [0, ...loaded.sort((a, b) => a - b)];
          run();
        };
        pre.onload = () => done(true);
        pre.onerror = () => done(false);
        // 화면의 <img> 와 같은 후보에서 고르도록 sizes → srcset → src 순으로 넣는다
        if (s.sizes) pre.sizes = s.sizes;
        if (s.srcSet) pre.srcset = s.srcSet;
        pre.src = s.src;
      });
    };
    const io = new IntersectionObserver(
      ([entry]) => {
        visible = entry.isIntersecting;
        if (!visible) return stop();
        if (!started) preload();
        run();
      },
      { threshold: 0.25 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      stop();
      for (const p of pres) p.onload = p.onerror = null;
      setSlide(0);
    };
  }, [slideKey, sizes, animate]);

  const sources = slideList
    ? imageSources(slideList[slide] ?? slideList[0], sizes, { animate })
    : playing && moving
      ? { src: moving }
      : imageSources(url, sizes, { animate });
  return (
    // eslint-disable-next-line @next/next/no-img-element -- 업로드 때 미리 만든 크기(srcset)를 쓴다 (src/lib/image.ts)
    <img
      ref={ref}
      {...sources}
      alt={alt}
      loading={priority ? "eager" : "lazy"}
      fetchPriority={priority ? "high" : undefined}
      decoding="async"
      className={className}
    />
  );
}
