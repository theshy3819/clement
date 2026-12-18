"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { ChatIcon, InstagramIcon } from "../icons";

/** 입력이 많은 화면에서는 버튼이 입력칸·안내문을 가리지 않도록 숨긴다 */
const HIDDEN_ON = ["/checkout", "/cart", "/order", "/orders", "/mypage", "/login", "/join"];
/** 이만큼 내려가면 TOP 버튼이 나타난다 (px) */
const TOP_AFTER = 400;

const round = "grid h-12 w-12 place-items-center rounded-full shadow-lg transition-transform hover:-translate-y-0.5";
const kakaoClass = `${round} bg-[#FEE500] text-[#191919]`;

/**
 * 오른쪽 아래 버튼: 카카오톡 상담 · 인스타그램 · 맨 위로(TOP).
 * 주소는 관리자 > 쇼핑몰 설정 > 상담·SNS 버튼. 주소가 비어 있는 버튼은 그리지 않는다. TOP 은 조금 내려가면 나타난다.
 * 카카오톡 주소가 쇼핑몰 안의 화면(/ 로 시작, 예: 상담 안내 공지)이면 새 창 없이 그 화면으로 이동한다.
 */
export function FloatingButtons({ kakaoUrl, instagramUrl }: { kakaoUrl: string; instagramUrl: string }) {
  const pathname = usePathname();
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > TOP_AFTER);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  if (HIDDEN_ON.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return null;

  const toTop = () => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
  };

  return (
    // z-20: 헤더(z-40)·메뉴·모달보다 아래에 깔린다. 칸 자체는 누르기를 받지 않아(pointer-events-none) 숨은 TOP 자리 뒤의 화면을 그대로 누를 수 있다
    <div className="pointer-events-none fixed bottom-20 right-4 z-20 flex flex-col gap-2.5 lg:bottom-8 lg:right-8">
      {kakaoUrl &&
        (kakaoUrl.startsWith("/") ? (
          <Link href={kakaoUrl} aria-label="카카오톡 상담 안내" className={`pointer-events-auto ${kakaoClass}`}>
            <ChatIcon width={22} height={22} />
          </Link>
        ) : (
          <a href={kakaoUrl} target="_blank" rel="noopener noreferrer" aria-label="카카오톡 채팅 상담 (새 창)" className={`pointer-events-auto ${kakaoClass}`}>
            <ChatIcon width={22} height={22} />
          </a>
        ))}
      {instagramUrl && (
        <a
          href={instagramUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="인스타그램 (새 창)"
          className={`pointer-events-auto ${round} bg-[radial-gradient(circle_at_30%_110%,#fdf497_0%,#fd5949_45%,#d6249f_60%,#285AEB_90%)] text-white`}
        >
          <InstagramIcon width={22} height={22} />
        </a>
      )}
      <button
        type="button"
        onClick={toTop}
        aria-label="맨 위로"
        // 숨어 있는 동안은 초점·낭독에서도 뺀다
        tabIndex={scrolled ? 0 : -1}
        aria-hidden={!scrolled}
        className={`${round} border border-line bg-white text-[11px] font-bold tracking-wide text-ink transition-[opacity,transform] duration-200 motion-reduce:transition-none ${
          scrolled ? "pointer-events-auto opacity-100" : "opacity-0"
        }`}
      >
        <span className="flex flex-col items-center leading-none">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="m6 14 6-6 6 6" />
          </svg>
          TOP
        </span>
      </button>
    </div>
  );
}
