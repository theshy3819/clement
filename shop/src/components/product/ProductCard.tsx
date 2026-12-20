import Link from "next/link";
import type { Product } from "@/lib/commerce";
import { badgeAttr } from "@/lib/badges";
import { discountRate, won } from "@/lib/format";
import { MemberPrice } from "./MemberPrice";
import { ThumbImage } from "./ThumbImage";

/** 목록 카드 기준 화면 폭 (그리드 2열 → PC 4~5열) */
const CARD_SIZES = "(min-width: 1536px) 20vw, (min-width: 1024px) 25vw, 50vw";

/**
 * 상품 대표 사진. sizes 로 화면 폭에 맞는 크기만 받는다.
 * 목록은 정지 사진을 먼저 보여 주고 화면에 보이는 카드만 작은 움직이는 사진으로 바꾼다. animate 면 움직이는 큰 사진 (ThumbImage.tsx).
 * 전환 썸네일(product.slides)이 있으면 대표 사진 대신 그 사진들을 2초마다 차례로 보여 준다 (목록·상세 모두).
 * priority: 첫 화면에 바로 보이는 사진(상세 대표 사진·목록 첫 줄)은 미루지 않고 먼저 받는다.
 */
export function ProductThumb({
  product,
  className = "",
  sizes = CARD_SIZES,
  animate = false,
  priority = false,
  rank,
}: {
  product: Product;
  className?: string;
  sizes?: string;
  animate?: boolean;
  priority?: boolean;
  /** 순위 진열일 때 왼쪽 위 순위 */
  rank?: number;
}) {
  return (
    // 배경은 상품별 색(product.tone) 대신 흰색으로 통일한다
    <div className={`product-thumb relative aspect-square overflow-hidden bg-white ${className}`}>
      {product.imageUrl || product.slides ? (
        <ThumbImage
          url={product.imageUrl ?? product.slides![0]}
          slides={product.slides}
          alt={product.name}
          sizes={sizes}
          animate={animate}
          priority={priority}
          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"
        />
      ) : (
        <div className="grid h-full w-full place-items-center transition-transform duration-500 group-hover:scale-[1.04]">
          {/* 사진이 없는 상품 자리 (상품 종류와 상관없이 같은 글자) */}
          <span aria-hidden className="font-logo text-[clamp(14px,3vw,22px)] italic tracking-widest text-black/20">
            NO IMAGE
          </span>
        </div>
      )}
      {rank ? (
        <span
          className={`absolute left-0 top-0 grid h-10 w-10 place-items-center text-[15px] font-extrabold tabular-nums lg:h-12 lg:w-12 lg:text-[17px] ${
            rank <= 3 ? "bg-brand text-on-brand" : "bg-white text-ink"
          }`}
        >
          {String(rank).padStart(2, "0")}
        </span>
      ) : product.badges?.length ? (
        <div className="absolute left-2.5 right-2.5 top-2.5 flex flex-wrap gap-1">
          {product.badges.map((b) => (
            // 글자와 색은 관리자 > 상품 배지 (색은 쇼핑몰 레이아웃이 깐 CSS 가 data-badge 로 입힌다. 그 CSS 가 없는 화면은 아래 기본 색)
            <span key={b.id} {...badgeAttr(b.id)} className="bg-white px-1.5 py-1 text-[10px] font-bold uppercase leading-none tracking-[0.06em] text-brand">
              {b.text}
            </span>
          ))}
        </div>
      ) : null}
      {product.soldOut && (
        <div className="absolute inset-0 grid place-items-center bg-white/55 text-[13px] font-bold tracking-[0.2em] text-ink">
          SOLD OUT
        </div>
      )}
    </div>
  );
}

export function ProductCard({ product, priority = false, rank }: { product: Product; priority?: boolean; rank?: number }) {
  const rate = discountRate(product.price, product.salePrice);
  return (
    <Link href={`/product/${product.id}`} className="group block">
      <ProductThumb product={product} priority={priority} rank={rank} />
      <div className="mt-3 lg:mt-3.5">
        {product.brand && <p className="mb-1 truncate text-[11px] font-semibold uppercase tracking-[0.1em] text-sub">{product.brand}</p>}
        <p className="line-clamp-2 text-[13px] leading-[1.45] text-ink underline-offset-4 group-hover:underline lg:text-[14px]">{product.name}</p>
        {/* 상품 문구 (상품 등록의 '상품 문구'). 한 줄로, 길면 말줄임 */}
        {product.phrase && <p className="mt-1 truncate text-[12px] leading-[1.45] text-sub lg:text-[13px]">{product.phrase}</p>}
        {product.priceInquiry ? (
          // 가격 문의 상품: 가격을 보여 주지 않는다
          <p className="mt-1.5 text-[14px] font-bold text-ink lg:text-[15px]">가격 문의</p>
        ) : (
          <p className="mt-1.5 flex flex-wrap items-baseline gap-x-1.5 text-[14px] font-bold text-ink lg:text-[15px]">
            {rate > 0 && <span className="text-sale">{rate}%</span>}
            <span>{won(product.salePrice ?? product.price)}</span>
            {rate > 0 && <span className="text-[12px] font-normal text-[#aaa] line-through">{won(product.price)}</span>}
          </p>
        )}
        {/* 등급 할인이 있는 회원에게만 보이는 한 줄 (비회원은 아무것도 그리지 않는다) */}
        {!product.priceInquiry && <MemberPrice price={product.salePrice ?? product.price} benefitPriced={product.benefitPriced} className="mt-0.5 text-[12px] lg:text-[13px]" />}
      </div>
    </Link>
  );
}
