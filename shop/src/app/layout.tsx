import type { Metadata, Viewport } from "next";
import { Playfair_Display } from "next/font/google";
import { getSettings } from "@/lib/server/settings";
import { fontStylesheet, headerColor, themeCss } from "@/lib/theme";
import "./globals.css";

const logoFont = Playfair_Display({ subsets: ["latin"], style: ["italic"], weight: ["600"], variable: "--font-logo" });

/**
 * 공유 미리보기 이미지(og:image) 주소의 기준. 절대 주소여야 메신저·검색엔진이 읽는다.
 * SITE_URL → 호스팅이 넣어 주는 운영 도메인 → 없으면 정하지 않는다 (Next 기본값에 맡긴다). 특정 도메인을 코드에 적지 않는다
 */
function siteOrigin(): URL | undefined {
  const raw = process.env.SITE_URL?.trim() || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "");
  try {
    return raw ? new URL(raw) : undefined;
  } catch {
    return undefined;
  }
}

export async function generateMetadata(): Promise<Metadata> {
  const { shopName, seo } = await getSettings();
  // 링크 미리보기(카카오톡 등)의 제목·설명. 관리자 > 쇼핑몰 설정의 검색 노출 값을 쓰고, 비어 있으면 쇼핑몰 이름만 둔다.
  // 상품 페이지는 자기 openGraph 로 덮어쓴다.
  const ogTitle = seo.title || shopName;
  const description = seo.description || undefined;
  // 검색엔진 소유 확인 값 (관리자 > 검색 노출). 넣은 것만 메타 태그로 나간다
  const other = seo.naverVerify ? { "naver-site-verification": seo.naverVerify } : undefined;
  return {
    metadataBase: siteOrigin(),
    title: { default: ogTitle, template: `%s | ${shopName}` },
    description,
    // '검색엔진에 노출하지 않기'를 켠 상점은 모든 화면에 noindex 를 단다 (robots.txt 도 전체 차단: app/robots.ts)
    robots: seo.noindex ? { index: false, follow: false } : undefined,
    verification: seo.googleVerify || other ? { google: seo.googleVerify || undefined, other } : undefined,
    openGraph: { type: "website", locale: "ko_KR", siteName: shopName, title: ogTitle, description },
    twitter: { card: "summary_large_image", title: ogTitle, description },
  };
}

/** 브라우저 주소창 색은 헤더 바탕색을 따른다 (디자인 설정에서 헤더를 어둡게 하면 같이 어두워진다) */
export async function generateViewport(): Promise<Viewport> {
  const { theme } = await getSettings();
  return { width: "device-width", initialScale: 1, themeColor: headerColor(theme) };
}

/**
 * 공통 html·글꼴·색. 쇼핑몰 화면 틀은 (shop)/layout, 관리자 화면 틀은 admin/layout 에 있다.
 * 색과 글꼴은 쇼핑몰 설정의 디자인 값을 :root 변수로 깐다 (저장하면 다시 배포하지 않아도 바뀐다).
 * themeCss 는 #rrggbb 색과 정해진 글꼴 이름만 내보내므로 <style> 안에 그대로 넣어도 된다 (lib/theme.ts safeTheme).
 */
export default async function RootLayout({ children }: LayoutProps<"/">) {
  const { theme, integrations } = await getSettings();
  const fontCss = fontStylesheet(theme.font);
  return (
    // data-track-consent: 방문자 동의 뒤에만 측정하는 상점 표시 (lib/client/track-consent.ts 가 읽는다)
    <html lang="ko" className={`${logoFont.variable} antialiased`} data-track-consent={integrations.consentFirst ? "ask" : undefined}>
      <head>
        {/* 고른 글꼴의 파일만 불러온다 (기기 기본 글꼴이면 아무것도 불러오지 않는다) */}
        {fontCss && <link rel="stylesheet" href={fontCss} />}
        <style>{themeCss(theme)}</style>
      </head>
      <body className="min-h-dvh">{children}</body>
    </html>
  );
}
