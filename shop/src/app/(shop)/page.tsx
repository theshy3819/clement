import { BrandRow } from "@/components/home/BrandRow";
import { Faq } from "@/components/home/Faq";
import { HeroSlider } from "@/components/home/HeroSlider";
import { HomePopups } from "@/components/home/HomePopups";
import { LookbookGallery } from "@/components/home/LookbookGallery";
import { Marquee } from "@/components/home/Marquee";
import { ProductGrid, ProductSlider, RankSlider } from "@/components/home/ProductSlider";
import { PromoBanner } from "@/components/home/PromoBanner";
import { ReviewSection } from "@/components/home/ReviewSection";
import { SectionBanner } from "@/components/home/SectionBanner";
import { SectionTitle } from "@/components/home/SectionTitle";
import { getCommerce } from "@/lib/commerce";
import { links } from "@/lib/links";
import { listBrands } from "@/lib/server/brands";
import { getActivePopups, getLookbook, getPublicFaqs, getStripBanner } from "@/lib/server/content";
import { listHomeReviews } from "@/lib/server/reviews";
import { getSettings } from "@/lib/server/settings";
import { shopNowLabelOf } from "@/lib/shop-copy";

/** 띠 배너 뒤에 깔 영문 낱말: 전체보기 주소의 분류 id. 없으면 제목 */
const bannerLabel = (moreHref: string | undefined, title: string) =>
  (moreHref?.match(/\/category\/([a-z0-9]+)/)?.[1] ?? title).toUpperCase();

/** 메인 '자주 묻는 질문'에 보일 최대 개수 */
const HOME_FAQ_MAX = 8;
/** 격자 후기: 2행 × (PC 5칸 · 모바일 2칸)이 한 화면이라 두 수의 공배수로 받는다 */
const GRID_REVIEW_COUNT = 40;

/**
 * 메인 구성: 큰 배너 → 흐르는 띠 → 순위 진열(첫 번째 메인 진열) → 브랜드 → 띠 배너
 * → 분류별 [가로 띠 배너 + 제목 + 상품 한 줄] 반복 → 후기 → 갤러리(룩북) → 자주 묻는 질문.
 * 진열 묶음·순서·개수는 관리자 > 메인 진열, 갤러리 카드는 배너 관리, 메인에 보일 질문은 FAQ 관리에서 정한다.
 * 내용이 없는 구역은 그리지 않는다.
 */
export default async function HomePage() {
  const commerce = getCommerce();
  const settings = await getSettings();
  const grid = settings.home.reviewLayout === "grid";
  const [banners, sections, reviews, strip, popups, brands, lookbook, faqs] = await Promise.all([
    commerce.getHomeBanners(),
    commerce.getHomeSections(),
    grid ? listHomeReviews(GRID_REVIEW_COUNT) : listHomeReviews(),
    getStripBanner(),
    getActivePopups(),
    listBrands(),
    getLookbook(),
    getPublicFaqs(),
  ]);
  const [best, ...rest] = sections;
  const homeFaqs = faqs.filter((f) => f.featured).slice(0, HOME_FAQ_MAX);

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

      <BrandRow brands={brands} />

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

      {/* 구역마다 따로 감싼다: 내용이 없어 안 그려지는 구역이 빈 간격을 남기지 않게 */}
      {reviews.length > 0 && (
        <div className="shell">
          <ReviewSection reviews={reviews} layout={settings.home.reviewLayout} moreHref={links.review} />
        </div>
      )}
      {lookbook.length > 0 && (
        <div className="shell">
          <LookbookGallery items={lookbook} title={settings.lookbook.title} subtitle={settings.lookbook.subtitle} />
        </div>
      )}
      {homeFaqs.length > 0 && (
        <div className="shell">
          <Faq items={homeFaqs} />
        </div>
      )}
      <HomePopups popups={popups} mode={settings.popup.mode} />
    </div>
  );
}
