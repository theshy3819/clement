"use client";

import { useState, type CSSProperties } from "react";
import { fontStylesheet, safeTheme, shopThemeVars, themeVars, type ThemeSettings } from "@/lib/theme";

type Props = {
  /** 지금 고치고 있는 값 (저장 전) */
  theme: ThemeSettings;
  /** 글자 로고 문구 */
  logoText: string;
  logoFont: "sans" | "serif";
  /** 올린 로고 (밝은 배경용 · 어두운 배경용). "" 이면 글자 로고 */
  logoUrl: string;
  logoDarkUrl: string;
  tagline: string;
  /** 메인 구역의 '전체 보기' 문구 */
  viewAllLabel: string;
};

const PRODUCTS = [
  { name: "린넨 셔츠", price: "39,000원", rate: "20%", badge: true },
  { name: "데일리 머그", price: "12,000원", rate: "", badge: false },
  { name: "코튼 에코백", price: "18,000원", rate: "10%", badge: false },
];

/**
 * 디자인 설정의 미리 보기: 고객 화면의 축소판.
 * 고객 화면과 같은 CSS 변수(lib/theme.ts 의 themeVars · shopThemeVars)를 이 상자에만 입히고 같은 클래스(globals.css)를 쓰므로,
 * 저장했을 때 실제 화면에 적용되는 색·모서리·글꼴·제목 모양이 그대로 보인다.
 */
export function ThemePreview({ theme, logoText, logoFont, logoUrl, logoDarkUrl, tagline, viewAllLabel }: Props) {
  const [mobile, setMobile] = useState(false);
  const t = safeTheme(theme);
  const vars = { ...themeVars(t), ...shopThemeVars(t), fontFamily: "var(--font-sans)" } as CSSProperties;
  const fontCss = fontStylesheet(t.font);
  const logo = (dark: boolean) => {
    const src = dark ? logoDarkUrl : logoUrl;
    return src ? (
      // eslint-disable-next-line @next/next/no-img-element -- 올린 로고는 저장소 주소가 여러 종류라 그대로 싣는다
      <img src={src} alt="" className="h-6 w-auto max-w-[140px] object-contain" />
    ) : (
      <span
        className={`block max-w-[60%] truncate text-[17px] leading-none ${logoFont === "serif" ? "font-logo font-semibold italic" : "font-extrabold uppercase tracking-[0.14em]"}`}
        style={{ color: "var(--logo-color, currentColor)" }}
      >
        {logoText}
      </span>
    );
  };
  const tab = (on: boolean) =>
    `h-8 rounded-md px-3 text-[12px] font-semibold transition-colors ${on ? "bg-ink text-white" : "text-sub hover:text-ink"}`;

  return (
    <div>
      {/* 미리 보기에서 고른 글꼴을 바로 보이게 그 글꼴의 파일을 불러온다 (저장한 글꼴은 화면 전체에 이미 실려 있다) */}
      {fontCss && <link rel="stylesheet" href={fontCss} precedence="default" />}
      <div className="mb-2 flex items-center justify-between gap-3">
        <p className="text-[12px] font-semibold text-sub">미리 보기</p>
        <div role="group" aria-label="미리 보기 화면 크기" className="flex rounded-lg border border-line bg-white p-0.5">
          <button type="button" aria-pressed={!mobile} onClick={() => setMobile(false)} className={tab(!mobile)}>
            PC
          </button>
          <button type="button" aria-pressed={mobile} onClick={() => setMobile(true)} className={tab(mobile)}>
            모바일
          </button>
        </div>
      </div>

      <div className="rounded-xl bg-[#f1f1f4] p-3 sm:p-5">
        {/* 꾸밈용 축소판이라 화면 읽기 프로그램에는 한 줄로만 알린다 (안의 글자는 예시) */}
        <div
          role="img"
          aria-label="저장하면 적용될 쇼핑몰 화면의 미리 보기"
          style={vars}
          className={`mx-auto overflow-hidden bg-white text-ink shadow-[0_10px_30px_-12px_rgba(0,0,0,0.25)] transition-[max-width] duration-300 ${mobile ? "max-w-[375px]" : "max-w-[760px]"}`}
        >
          <div aria-hidden>
            <div className="site-header flex h-12 items-center justify-between px-4">
              {logo(t.headerStyle === "dark")}
              {!mobile && (
                <ul className="hidden items-center gap-5 text-[12px] font-semibold tracking-[0.04em] sm:flex">
                  <li className="border-b-[1.5px] pb-0.5 font-extrabold" style={{ borderColor: "var(--header-accent)" }}>
                    신상품
                  </li>
                  <li>베스트</li>
                  <li>세일</li>
                </ul>
              )}
              <span className="text-[11px] opacity-70">검색 · 장바구니</span>
            </div>

            <div className="px-4 pb-6 pt-7">
              <div className="mb-5 text-center">
                <p className="section-heading text-[20px] text-ink">New Arrivals</p>
                <p className="mt-1 text-[12px] text-sub">이번 주에 들어온 상품</p>
                <span className="section-more mt-2.5 inline-flex items-center gap-1.5 border-b border-ink pb-0.5 text-[10px] font-semibold text-ink">
                  {viewAllLabel} <span>→</span>
                </span>
              </div>

              <div className={`grid gap-3 ${mobile ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-3"}`}>
                {PRODUCTS.slice(0, mobile ? 2 : 3).map((p, i) => (
                  <div key={p.name} className={!mobile && i === 2 ? "hidden sm:block" : ""}>
                    <div className="product-thumb relative grid aspect-square place-items-center overflow-hidden bg-[#eeeeec]">
                      {p.badge && (
                        <span className="absolute left-1.5 top-1.5 bg-white px-1.5 py-0.5 text-[10px] font-bold leading-none text-brand">
                          NEW
                        </span>
                      )}
                      <span className="text-[11px] text-[#aaa]">상품 사진</span>
                    </div>
                    <p className="mt-2 truncate text-[12px] text-ink">{p.name}</p>
                    <p className="text-[12px]">
                      {p.rate && <b className="mr-1 text-sale">{p.rate}</b>}
                      <b className="text-ink">{p.price}</b>
                    </p>
                    <p className="text-[11px] text-sub">후기 128</p>
                  </div>
                ))}
              </div>

              <div className="mt-5 flex flex-wrap items-center gap-2">
                <span className="inline-flex h-10 items-center rounded-lg bg-brand px-5 text-[13px] font-bold text-on-brand">구매하기</span>
                <span className="inline-flex h-10 items-center rounded-lg border border-ink bg-white px-4 text-[13px] font-bold text-ink">장바구니</span>
                <span className="inline-flex h-10 items-center rounded-lg border border-line px-3 text-[12px] text-sub">옵션 선택</span>
              </div>
              <p className="mt-3 rounded-md bg-brand-soft px-3 py-2 text-[12px] text-brand">12,000원 더 담으면 무료배송</p>
              <p className="mt-2 text-[12px] text-brand underline underline-offset-2">배송·교환 안내 보기</p>
            </div>

            <div className="flex items-center gap-2 bg-ink px-4 py-2 text-[11px] font-semibold tracking-[0.12em] text-white">
              <span className="text-brand-bright">●</span> FREE SHIPPING <span className="text-brand-bright">●</span> NEW IN
            </div>

            <div className="site-footer px-4 py-5 text-[11px] leading-5 text-white/60">
              <div className="flex h-6 items-center text-white">{logo(t.footerStyle === "dark")}</div>
              {tagline && <p className="mt-2 truncate">{tagline}</p>}
              <p className="mt-2 border-t border-white/15 pt-2">
                <span className="text-white/45">상호</span> 상점 이름 <span className="mx-1 text-white/30">·</span> <span className="text-white/80">이용약관</span>
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
