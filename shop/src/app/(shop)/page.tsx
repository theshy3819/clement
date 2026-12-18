import { HeroSlider } from "@/components/home/HeroSlider";
import { Marquee } from "@/components/home/Marquee";
import { ProductGrid, ProductSlider, RankSlider } from "@/components/home/ProductSlider";
import { PromoBanner } from "@/components/home/PromoBanner";
import { SectionBanner } from "@/components/home/SectionBanner";
import { SectionTitle } from "@/components/home/SectionTitle";
import { getCommerce } from "@/lib/commerce";
import { getStripBanner } from "@/lib/server/content";
import { getSettings } from "@/lib/server/settings";
import { shopNowLabelOf } from "@/lib/shop-copy";

/** 띠 배너 뒤에 깔 영문 낱말: 전체보기 주소의 분류 id. 없으면 제목 */
const bannerLabel = (moreHref: string | undefined, title: string) =>
  (moreHref?.match(/\/category\/([a-z0-9]+)/)?.[1] ?? title).toUpperCase();

/**
 * 메인 구성: 큰 배너 → 흐르는 띠 → 순위 진열(첫 번째 메인 진열) → 띠 배너
 * → 분류별 [가로 띠 배너 + 제목 + 상품 한 줄] 반복.
 * 진열 묶음·순서·개수는 관리자 > 메인 진열에서 정한다.
 * 내용이 없는 구역은 그리지 않는다.
 */
export default async function HomePage() {
  const commerce = getCommerce();
  const settings = await getSettings();
  const [banners, sections, strip] = await Promise.all([commerce.getHomeBanners(), commerce.getHomeSections(), getStripBanner()]);
  const [best, ...rest] = sections;

  return (
    <div className="space-y-20 lg:space-y-36">
      <div>
        <HeroSlider banners={banners} cta={shopNowLabelOf(settings.branding)} />
        {/* 문구는 관리자 > 환경설정 > 기본환경설정에서 정한다. 비우면 띠를 숨긴다 */}
        {settings.marquee.length > 0 && <Marquee items={settings.marquee} />}
      </div>

      {/* 진열은 한 화면에 PC 4개, 모바일 2개 기준 */}
      {best && (
        <section className="shell">
          <SectionTitle title={best.title} subtitle={best.subtitle} moreHref={best.moreHref} />
          <RankSlider products={best.products} label={best.title} />
        </section>
      )}


      {strip && (
        <div className="shell">
          <PromoBanner banner={strip} />
        </div>
      )}

      {rest.map((s, i) => (
        <section key={s.id}>
          <SectionBanner index={i + 1} label={bannerLabel(s.moreHref, s.title)} headline={s.subtitle || s.title} href={s.moreHref} imageUrl={s.bannerImageUrl} mobileImageUrl={s.bannerMobileImageUrl} />
          <div className="shell pt-12 lg:pt-20">
            <SectionTitle title={s.title} moreHref={s.moreHref} />
            {s.layout === "grid" ? <ProductGrid products={s.products} four /> : <ProductSlider products={s.products} label={s.title} />}
          </div>
        </section>
      ))}

    </div>
  );
}
