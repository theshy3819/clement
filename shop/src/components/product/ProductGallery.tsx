"use client";

import { useRef, useState } from "react";
import type { ProductDetail } from "@/lib/commerce/types";
import { imageSources, thumbSrc } from "@/lib/image";
import { ProductThumb } from "./ProductCard";

/** 상세 사진: 모바일 화면 가득, PC 는 화면 절반 (넓은 화면에서는 580px 로 묶인다 — product/[id]/page.tsx) */
const GALLERY_SIZES = "(min-width: 1280px) 580px, (min-width: 1024px) 50vw, 100vw";

/**
 * 상품 상세 사진. 대표 사진 + 추가 사진을 한 칸에서 넘겨 본다.
 * 모바일: 옆으로 밀어 넘기기(장수 표시), PC: 아래 썸네일을 눌러 바꾸기.
 * (사진을 세로로 쌓지 않아 구매 영역 바로 아래에 후기가 보이게 한다)
 */
export function ProductGallery({ product }: { product: ProductDetail }) {
  const track = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const extra = product.images;
  if (!extra.length) return <ProductThumb product={product} className="" sizes={GALLERY_SIZES} animate priority />;

  const count = extra.length + 1;
  const go = (i: number) => {
    const el = track.current;
    if (!el) return;
    el.scrollTo({ left: i * el.clientWidth, behavior: "smooth" });
    setIndex(i);
  };

  return (
    <div>
      <div className="relative">
        <div
          ref={track}
          onScroll={(e) => {
            const el = e.currentTarget;
            setIndex(Math.round(el.scrollLeft / el.clientWidth));
          }}
          className="no-scrollbar flex snap-x snap-mandatory overflow-x-auto"
          aria-label="상품 사진"
        >
          <div className="w-full shrink-0 snap-center">
            <ProductThumb product={product} className="rounded-none" sizes={GALLERY_SIZES} animate priority />
          </div>
          {extra.map((src, i) => (
            <div key={src} className="aspect-square w-full shrink-0 snap-center bg-[#f5f5f5]">
              {/* eslint-disable-next-line @next/next/no-img-element -- 업로드 때 미리 만든 크기(srcset) */}
              <img {...imageSources(src, GALLERY_SIZES, { animate: true })} alt={`${product.name} 사진 ${i + 2}`} loading="lazy" decoding="async" className="h-full w-full object-cover" />
            </div>
          ))}
        </div>
        <span className="absolute bottom-3 right-3 rounded-full bg-black/55 px-2.5 py-1 text-[11px] font-semibold tabular-nums text-white lg:hidden">
          {index + 1} / {count}
        </span>
      </div>

      <div className="mt-3 hidden grid-cols-6 gap-2 lg:grid">
        {[product.imageUrl ?? null, ...extra].map((src, i) => (
          <button
            key={`${src}-${i}`}
            type="button"
            aria-label={`사진 ${i + 1} 보기`}
            aria-current={index === i}
            onClick={() => go(i)}
            className={`aspect-square overflow-hidden border-2 ${index === i ? "border-ink" : "border-transparent opacity-70 hover:opacity-100"}`}
            style={{ background: product.tone }}
          >
            {src && (
              // eslint-disable-next-line @next/next/no-img-element -- 작은 썸네일
              <img src={thumbSrc(src)} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
            )}
          </button>
        ))}
      </div>
    </div>
  );
}
