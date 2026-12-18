import type { Metadata } from "next";
import Link from "next/link";
import { videoEmbed } from "@/lib/video";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PixelEvent } from "@/components/analytics/MetaPixel";
import { ProductSlider } from "@/components/home/ProductSlider";
import { ActiveCategory } from "@/components/layout/MenuContext";
import { MemberPrice } from "@/components/product/MemberPrice";
import { RecentTracker } from "@/components/product/RecentTracker";
import { TrustPoints } from "@/components/product/TrustPoints";
import { WishButton } from "@/components/product/WishButton";
import { BuyBox } from "@/components/shop/BuyBox";
import { Container, Skeleton } from "@/components/shop/ui";
import { ProductGallery } from "@/components/product/ProductGallery";
import { ProductJsonLd } from "@/components/product/ProductJsonLd";
import { ProductQuestions } from "@/components/review/ProductQuestions";
import { ProductReviews } from "@/components/review/ProductReviews";
import { ReviewStrip } from "@/components/review/ReviewStrip";
import { DetailLayout } from "@/components/product/DetailLayout";
import { detailText, visibleBlocks } from "@/lib/detail-layout";
import { ProductNoticeTable } from "@/components/product/NoticeTable";
import { getCommerce } from "@/lib/commerce";
import { imageSources } from "@/lib/image";
import { findCategory } from "@/lib/commerce/home";
import { discountRate, won } from "@/lib/format";
import { getDetailBlocks } from "@/lib/server/content";
import { listProductReviewStrip } from "@/lib/server/reviews";
import { replyLabelOf } from "@/lib/reply-label";
import { getSettings } from "@/lib/server/settings";
import { productShippingText } from "@/lib/shipping-calc";

export async function generateMetadata({ params }: PageProps<"/product/[id]">): Promise<Metadata> {
  const product = await getCommerce().getProduct((await params).id);
  if (!product) return { title: "상품을 찾을 수 없습니다", robots: { index: false } };
  // 설명 글이 없으면 상세페이지 빌더의 글 블록을 검색엔진용 설명으로 쓴다
  const description = (product.description.replace(/\s+/g, " ").trim() || detailText(product.detailLayout)).slice(0, 120) || (product.priceInquiry ? product.name : `${product.name} - ${won(product.salePrice ?? product.price)}`);
  // 대표 이미지 없이 전환 썸네일만 넣은 상품은 그 첫 장으로 공유 미리보기를 만든다
  const photo = product.imageUrl ?? product.slides?.[0];
  return {
    title: product.name,
    description,
    // 검색엔진에 알리는 대표 주소 (광고 꼬리표가 붙은 주소로 들어와도 같은 상품으로 모인다)
    alternates: { canonical: `/product/${product.id}` },
    openGraph: { title: product.name, description, images: photo ? [photo] : undefined },
  };
}

export default function ProductPage(props: PageProps<"/product/[id]">) {
  return (
    <Container>
      <Suspense fallback={<ProductSkeleton />}>
        <ProductContent {...props} />
      </Suspense>
    </Container>
  );
}

async function ProductContent({ params }: PageProps<"/product/[id]">) {
  const { id } = await params;
  const commerce = getCommerce();
  const [product, tree] = await Promise.all([
    commerce.getProduct(id),
    commerce.getCategories(),
  ]);
  if (!product) notFound();
  // 공통 상단·하단 이미지: 이 상품 분류에 따로 둔 것이 있으면 그것, 없으면 전체 공통 (캐시된 조회)
  const blocks = await getDetailBlocks(product.categoryId);
  const settings = await getSettings();
  const { trustPoints } = settings.branding;

  const cat = findCategory(tree, product.categoryId);
  const rate = discountRate(product.price, product.salePrice);
  const top = product.showDetailTop ? blocks.top : [];
  const bottom = product.showDetailBottom ? blocks.bottom : [];
  const hasLayout = visibleBlocks(product.detailLayout).length > 0;
  // 상품 문구는 옵션 위에 따로 나오므로, 아래 '상품 정보'가 비었는지는 사진·빌더·동영상으로만 본다
  const hasBody = hasLayout || product.detailImages.length > 0 || !!videoEmbed(product.videoUrl);

  return (
    <div className="pt-4 lg:pt-10">
      {/* 헤더 메뉴에 이 상품의 분류를 표시한다 */}
      <ActiveCategory id={product.categoryId} />
      {/* 구조화 데이터 (검색 결과의 가격·재고·별점). 후기 요약을 읽는 동안 화면을 기다리게 하지 않는다 */}
      <Suspense fallback={null}>
        <ProductJsonLd
          product={product}
          crumbs={cat ? [...(cat.parent ? [{ name: cat.parent.name, path: `/category/${cat.parent.id}` }] : []), { name: cat.category.name, path: `/category/${cat.category.id}` }] : []}
        />
      </Suspense>
      {/* 메타 픽셀: 상품 조회. 상품 번호는 카탈로그 피드(/feed/meta.csv)의 id 와 같다 */}
      {!product.priceInquiry && (
        <PixelEvent key={product.id} event="ViewContent" name={product.name} items={[{ id: product.id, quantity: 1, item_price: product.salePrice ?? product.price }]} value={product.salePrice ?? product.price} />
      )}
      {cat && (
        <nav aria-label="경로" className="mb-3 flex gap-1.5 text-[12px] text-sub">
          {cat.parent && (
            <>
              <Link href={`/category/${cat.parent.id}`} className="hover:text-ink">
                {cat.parent.name}
              </Link>
              <span aria-hidden>›</span>
            </>
          )}
          <Link href={`/category/${cat.category.id}`} className="hover:text-ink">
            {cat.category.name}
          </Link>
        </nav>
      )}

      {/* 넓은 화면에서 대표 사진 칸이 너무 커지지 않게 폭을 묶는다 (사진 칸 580px). 칸이 클수록 사진이 늘어나 흐려지고 GIF 의 점묘가 도드라진다 */}
      <div className="mx-auto grid max-w-[1208px] gap-6 lg:grid-cols-2 lg:gap-12">
        <ProductGallery product={product} />

        <div>
          {product.brand && (
            <Link href={`/brand/${encodeURIComponent(product.brand)}`} className="mb-1 inline-block text-[13px] font-semibold text-sub hover:text-ink">
              {product.brand} ›
            </Link>
          )}
          <div className="flex items-start justify-between gap-3">
            <h1 className="text-[20px] font-bold leading-snug text-ink lg:text-[24px]">{product.name}</h1>
            <WishButton productId={product.id} />
          </div>
          {product.priceInquiry ? (
            // 가격 문의 상품: 가격을 보여 주지 않는다 (구매 상자가 상품 문의로 안내한다)
            <p className="mt-3 text-[24px] font-extrabold text-ink">가격 문의</p>
          ) : (
            <div className="mt-3">
              {rate > 0 && <p className="text-[14px] text-[#999] line-through">{won(product.price)}</p>}
              <p className="text-[24px] font-extrabold text-ink">
                {rate > 0 && <span className="mr-1.5 text-brand">{rate}%</span>}
                {won(product.salePrice ?? product.price)}
              </p>
              {/* 회원 등급가: 등급 할인이 있는 회원에게만 브라우저에서 그린다 (이 화면은 모두에게 같은 캐시로 나간다) */}
              <MemberPrice price={product.salePrice ?? product.price} benefitPriced={product.benefitPriced} named className="mt-1 text-[15px]" />
              {rate > 0 && product.saleEndsAt !== undefined && (
                <p className="mt-1.5 inline-flex items-center gap-1.5 rounded bg-brand-soft px-2 py-1 text-[12px] font-semibold text-brand">
                  기간한정{product.saleEndsAt && <span className="font-normal">· {saleEndText(product.saleEndsAt)}까지</span>}
                </p>
              )}
            </div>
          )}

          {/* 배송비 한 줄: 상품별 배송비(무료배송·개별 배송비)를 반영한다 */}
          {!product.priceInquiry && (
            <p className="mt-3 text-[13px] text-sub">
              <span className="mr-2 font-semibold text-ink">배송비</span>
              {productShippingText({ shippingType: product.shippingType ?? "default", shippingExtra: product.shippingExtra ?? 0 }, settings.shipping)}
            </p>
          )}

          <div className="mt-5 border-t border-line" />

          {/* 상품 문구(상세 설명 글): 옵션 위. 아래쪽 '상품 정보'에는 넣지 않는다 */}
          {product.description.trim() && (
            <p className="mt-5 whitespace-pre-line break-words text-[14px] leading-6 text-sub">{product.description.trim()}</p>
          )}

          {/* 구매 안내: 모바일은 옵션 위, PC 는 구매 버튼 아래 */}
          <TrustPoints points={trustPoints} className="mt-5 lg:hidden" />
          <RecentTracker productId={product.id} />
          <BuyBox product={product} />
          <TrustPoints points={trustPoints} className="mt-6 hidden lg:block" />
        </div>
      </div>

      {/* 구매 영역 바로 아래: 사진 후기 줄. 사진 후기가 없으면 아무것도 그리지 않는다 (전체 후기는 아래쪽 구매후기) */}
      <Suspense fallback={null}>
        <PhotoReviews productId={id} />
      </Suspense>

      {/* 관련상품 (관리자 > 상품 수정에서 고른 것). 없으면 아무것도 그리지 않는다 */}
      <Suspense fallback={null}>
        <RelatedProducts productId={id} />
      </Suspense>

      <section className="mt-14 border-t border-line pt-8 lg:mt-20">
        <h2 className="mb-4 text-[16px] font-bold text-ink">상품 정보</h2>
        <div className="mx-auto max-w-[860px]">
          <DetailImages srcs={top} />
          <ProductVideo url={product.videoUrl} name={product.name} />
          {/* 상세페이지 빌더로 만든 내용이 있으면 상세 이미지 목록 대신 그것을 보여 준다 */}
          {hasLayout ? <DetailLayout blocks={product.detailLayout} productName={product.name} /> : <DetailImages srcs={product.detailImages} />}
          {!hasBody && <p className="my-8 text-[14px] text-sub">상세 설명이 준비 중입니다.</p>}
          <DetailImages srcs={bottom} />
        </div>
      </section>

      {/* 상품정보제공고시: 항목은 상품 종류의 고시 틀을 따른다 */}
      <ProductNoticeTable kind={product.kind} notice={product.notice} />

      <ProductReviews productId={id} />
      <ProductQuestions productId={id} />

    </div>
  );
}

async function PhotoReviews({ productId }: { productId: string }) {
  const n = Number(productId);
  const { total, reviews } = Number.isInteger(n) && n > 0 ? await listProductReviewStrip(n) : { total: 0, reviews: [] };
  return <ReviewStrip total={total} reviews={reviews} replyLabel={replyLabelOf((await getSettings()).branding)} />;
}

async function RelatedProducts({ productId }: { productId: string }) {
  const related = await getCommerce().getRelatedProducts(productId);
  if (!related.length) return null;
  return (
    <section aria-labelledby="related-title" className="mt-14 lg:mt-20">
      <h2 id="related-title" className="mb-5 text-center text-[16px] font-bold text-ink lg:mb-7 lg:text-[18px]">
        관련상품
      </h2>
      <ProductSlider products={related} label="관련상품" />
    </section>
  );
}

/** 상세페이지 이미지는 사이 간격 없이 이어 붙인다 (한 장의 긴 상세처럼 보이게) */
function DetailImages({ srcs }: { srcs: string[] }) {
  if (!srcs.length) return null;
  return (
    <div>
      {srcs.map((src, i) => (
        // eslint-disable-next-line @next/next/no-img-element -- 업로드 때 미리 만든 크기(srcset). GIF 는 여기서만 움직인다
        <img key={`${src}-${i}`} {...imageSources(src, "(min-width: 860px) 860px, 100vw", { animate: true })} alt="" loading="lazy" decoding="async" className="block w-full" />
      ))}
    </div>
  );
}

function ProductSkeleton() {
  return (
    <div className="mx-auto grid max-w-[1208px] gap-6 pt-8 lg:grid-cols-2 lg:gap-12 lg:pt-14">
      <Skeleton className="aspect-square rounded-2xl" />
      <div>
        <Skeleton className="h-7 w-3/4" />
        <Skeleton className="mt-4 h-8 w-1/3" />
        <Skeleton className="mt-8 h-24" />
        <Skeleton className="mt-6 h-12" />
      </div>
    </div>
  );
}

/** 기간 할인 끝 시각 (예: 7월 30일(목) 오후 4:41) */
function saleEndText(iso: string) {
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "long",
    day: "numeric",
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  })
    .format(new Date(iso))
    .replace("일 (", "일(");
}

/** 상품 동영상: 유튜브·비메오는 16:9 iframe(지연 로딩), 인스타그램은 바로가기 */
function ProductVideo({ url, name }: { url: string; name: string }) {
  const v = videoEmbed(url);
  if (!v) return null;
  if (v.kind === "link")
    return (
      <p className="my-8 text-center">
        <a href={v.href} target="_blank" rel="noopener noreferrer" className="inline-flex h-11 items-center rounded-lg border border-ink px-5 text-[14px] font-semibold text-ink hover:bg-[#f6f6f6]">
          {v.label} ↗
        </a>
      </p>
    );
  return (
    <div className="my-8 aspect-video w-full overflow-hidden rounded-lg bg-black">
      <iframe
        src={v.src}
        title={`${name} ${v.title}`}
        loading="lazy"
        allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen"
        referrerPolicy="strict-origin-when-cross-origin"
        className="h-full w-full"
      />
    </div>
  );
}
