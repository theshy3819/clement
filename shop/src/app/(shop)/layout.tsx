import { Suspense, type ReactNode } from "react";
import { MetaPixel } from "@/components/analytics/MetaPixel";
import { AnnouncementBar } from "@/components/layout/AnnouncementBar";
import { BottomTabBar } from "@/components/layout/BottomTabBar";
import { FloatingButtons } from "@/components/layout/FloatingButtons";
import { Footer } from "@/components/layout/Footer";
import { FooterBanner } from "@/components/layout/FooterBanner";
import { Header } from "@/components/layout/Header";
import { logoProps } from "@/components/layout/Logo";
import { MenuProvider, RouteWatcher } from "@/components/layout/MenuContext";
import { SideMenu } from "@/components/layout/SideMenu";
import { badgeColorCss } from "@/lib/badges";
import { getCommerce } from "@/lib/commerce";
import { getFooterBanner } from "@/lib/server/content";
import { siteUrl } from "@/lib/server/mail/send";
import { getSettings } from "@/lib/server/settings";
import { shopThemeCss } from "@/lib/theme";

/** 이 쇼핑몰 안의 주소(예: 카톡 상담 안내 공지 https://shop.example.com/notice/5)면 경로만 남긴다 → 버튼이 새 창 없이 그 화면으로 이동한다 */
function ownPath(url: string) {
  try {
    const u = new URL(url);
    return u.origin === new URL(siteUrl()).origin ? `${u.pathname}${u.search}${u.hash}` : url;
  } catch {
    return url;
  }
}

export default async function ShopLayout({ children }: { children: ReactNode }) {
  const [categories, settings, footerBanner] = await Promise.all([getCommerce().getCategories(), getSettings(), getFooterBanner()]);
  const { shopName, branding, theme } = settings;

  return (
    <MenuProvider>
      {/* 설정 값으로 만드는 CSS 변수. 색·글꼴은 루트 레이아웃이 깔고, 여기서는 고객 화면에만 쓰는 값을 더한다:
          모서리·헤더·푸터·화면 모양(shopThemeCss)과 상품 사진 위 배지 색. 둘 다 내보내기 전에 값을 다시 거른다 */}
      <style>{shopThemeCss(theme) + badgeColorCss(settings.badges)}</style>
      {settings.announcement && <AnnouncementBar text={settings.announcement} />}
      <Header logo={logoProps(shopName, branding, theme.headerStyle === "dark")} shopName={shopName} categories={categories} />
      <main>{children}</main>
      <FooterBanner banner={footerBanner} />
      <Footer logo={logoProps(shopName, branding, theme.footerStyle === "dark")} shopName={shopName} tagline={branding.tagline} company={settings.company} />
      {/* 화면 주소(usePathname)로 숨김 여부를 정하므로 Suspense 안에서 */}
      <Suspense fallback={null}>
        <FloatingButtons kakaoUrl={ownPath(settings.sns.kakaoUrl)} instagramUrl={settings.sns.instagramUrl} />
        <MetaPixel />
        <RouteWatcher />
      </Suspense>
      <BottomTabBar />
      <SideMenu categories={categories} signupBonus={settings.points.signupBonus} />
    </MenuProvider>
  );
}
