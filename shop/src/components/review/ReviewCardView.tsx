import Link from "next/link";
import { won } from "@/lib/format";
import { imageSources, thumbSrc } from "@/lib/image";
import type { ReviewCard } from "@/lib/server/reviews";
import { Stars, day } from "./Stars";

const badge = "inline-block shrink-0 rounded bg-[#f1f1f4] px-1.5 py-0.5 text-[11px] font-semibold leading-4 text-sub";

/** 이전 쇼핑몰에서 옮겨 온 후기 표시. 가져온 후기에는 고객 화면 어디서나 붙인다 */
export function ImportedBadge({ className = "" }: { className?: string }) {
  return (
    <span title="이 쇼핑몰로 옮기기 전, 이전 쇼핑몰에서 작성된 후기입니다." className={`${badge} ${className}`}>
      이전 쇼핑몰 후기
    </span>
  );
}

/** 관리자가 다른 상품에서 옮긴 구매 후기 표시. 이 상품을 구매하고 쓴 후기가 아니므로 고객 화면 어디서나 붙인다 */
export function MovedBadge({ className = "" }: { className?: string }) {
  return (
    <span title="다른 상품을 구매한 고객이 쓴 후기를 이 상품으로 옮긴 것입니다. 구매 후기 평균에는 넣지 않습니다." className={`${badge} ${className}`}>
      다른 상품에서 옮겨진 후기
    </span>
  );
}

/** 구매 인증 후기가 아닌 후기의 출처 표시: 가져온 후기 · 다른 상품에서 옮겨진 후기. 구매 인증 후기에는 아무것도 붙이지 않는다 */
export function ReviewSourceBadge({ review, className }: { review: { source?: "purchase" | "imported"; moved?: boolean }; className?: string }) {
  if (review.source === "imported") return <ImportedBadge className={className} />;
  return review.moved ? <MovedBadge className={className} /> : null;
}

/**
 * 카드 위쪽 칸: 고객이 올린 사진이 있으면 그 사진, 없으면 후기 글을 담은 칸.
 * 사진 없는 후기에 상품 사진을 대신 넣지 않는다 (고객이 찍은 사진처럼 보이면 안 된다).
 */
export function ReviewTile({ review, sizes, className = "" }: { review: ReviewCard; sizes: string; className?: string }) {
  const src = review.images[0];
  if (!src) {
    return (
      <div className={`flex flex-col overflow-hidden bg-[#f6f6f7] p-4 lg:p-5 ${className}`}>
        <span aria-hidden className="text-[28px] font-bold leading-none text-black/15">
          &ldquo;
        </span>
        <p className="mt-1 line-clamp-6 whitespace-pre-line break-words text-[13px] leading-[1.65] text-ink lg:text-[14px]">{review.content}</p>
      </div>
    );
  }
  return (
    <div className={`relative overflow-hidden bg-[#f2f2f2] ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element -- 업로드 때 미리 만든 크기(srcset, src/lib/image.ts) */}
      <img {...imageSources(src, sizes)} alt="고객이 올린 후기 사진" loading="lazy" decoding="async" className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.04]" />
      {review.images.length > 1 && <span className="absolute right-2.5 top-2.5 rounded-full bg-black/55 px-2 py-0.5 text-[11px] font-semibold text-white">+{review.images.length - 1}</span>}
    </div>
  );
}

/** 후기 카드 (후기 전체보기, 메인의 가로 넘김 줄): 사진 또는 글 칸 · 별점 · 내용 · 작성자 · 상품 */
export function ReviewCardView({ review }: { review: ReviewCard }) {
  const { product } = review;
  const hasPhoto = review.images.length > 0;
  return (
    <article className="flex h-full flex-col">
      <ReviewTile review={review} sizes="(min-width: 1024px) 25vw, 50vw" className="aspect-[4/5] rounded-xl lg:aspect-square" />

      <div className="flex items-center justify-between gap-2 pt-3.5 lg:pt-4">
        <Stars rating={review.rating} />
        <time dateTime={review.createdAt} className="text-[12px] text-[#999]">
          {day(review.createdAt)}
        </time>
      </div>

      {/* 글만 있는 후기는 위 칸에 이미 글이 있다 */}
      {hasPhoto && <p className="mt-2 line-clamp-3 break-words text-[14px] leading-[1.6] text-ink lg:line-clamp-4 lg:text-[15px]">{review.content}</p>}

      <p className="mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[12px] text-sub">
        <b className="font-semibold text-ink">{review.author}</b>
        {review.optionName && review.optionName !== "기본" && <span className="min-w-0 break-all">· 옵션 {review.optionName}</span>}
        <ReviewSourceBadge review={review} />
      </p>

      {/* 카드 높이가 달라도 상품 줄은 아래에 맞춘다 */}
      <div className="min-h-3.5 flex-1" />
      <Link href={`/product/${product.id}`} className="flex items-center gap-2.5 border-t border-line pt-3 transition-colors hover:text-brand">
        <span className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-md" style={{ background: product.tone }}>
          {product.imageUrl && (
            // eslint-disable-next-line @next/next/no-img-element -- 작은 썸네일
            <img src={thumbSrc(product.imageUrl)} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
          )}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-[13px] text-ink">{product.name}</span>
          <span className="block text-[13px] font-bold">{won(product.price)}</span>
        </span>
      </Link>
    </article>
  );
}
