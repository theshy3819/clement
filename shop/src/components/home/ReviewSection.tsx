import { ReviewCardView } from "@/components/review/ReviewCardView";
import { links } from "@/lib/links";
import type { ReviewCard } from "@/lib/server/reviews";
import { ReviewCarousel } from "./ReviewCarousel";
import { ReviewSlider } from "./ReviewSlider";
import { SectionTitle } from "./SectionTitle";

/**
 * 메인 후기 구역. layout 은 설정의 home.reviewLayout:
 * grid = 2행 격자를 한 화면씩 넘김, carousel = 큰 카드 한 줄을 한 장씩 넘김.
 * 이전 쇼핑몰에서 가져온 후기에는 카드마다 표시가 붙는다.
 */
export function ReviewSection({ reviews, layout = "grid", moreHref = links.review }: { reviews: ReviewCard[]; layout?: "grid" | "carousel"; moreHref?: string }) {
  if (!reviews.length) return null;
  return (
    <section aria-labelledby="home-reviews" className="reveal">
      <SectionTitle id="home-reviews" title="REVIEW" subtitle="고객님이 직접 남긴 후기예요" moreHref={moreHref} />
      {layout === "carousel" ? (
        <ReviewCarousel>
          {reviews.map((r) => (
            <div key={r.id} className="w-[78%] shrink-0 snap-start sm:w-[46%] lg:w-[calc((100%-72px)/4)] 2xl:w-[calc((100%-96px)/5)]">
              <ReviewCardView review={r} />
            </div>
          ))}
        </ReviewCarousel>
      ) : (
        <ReviewSlider reviews={reviews} />
      )}
    </section>
  );
}
