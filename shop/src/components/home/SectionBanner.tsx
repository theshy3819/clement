import Link from "next/link";
import { imageSources } from "@/lib/image";

const two = (n: number) => String(n).padStart(2, "0");

/**
 * 분류 구역 위에 놓는 가로 띠 배너.
 * - 관리자가 사진을 올렸으면 사진만 보여 준다 (PC 1920×400, 모바일 720×280 비율). 글자는 사진에 들어 있다고 보고 겹쳐 쓰지 않는다.
 * - 사진이 없으면 글자로만 그린다. 번갈아 어두운 띠 · 밝은 띠. 뒤에 깔리는 큰 글자는 장식이라 화면 읽기에서 뺀다.
 */
export function SectionBanner({
  index,
  label,
  headline,
  href,
  imageUrl,
  mobileImageUrl,
}: {
  index: number;
  label: string;
  headline: string;
  href?: string;
  imageUrl?: string;
  mobileImageUrl?: string;
}) {
  const dark = index % 2 === 1;
  const image = mobileImageUrl ?? imageUrl;
  const pc = mobileImageUrl && imageUrl ? imageSources(imageUrl, "100vw") : null;
  const body = image ? (
    <div className="reveal group relative aspect-[720/280] w-full overflow-hidden bg-[#ecebe6] lg:aspect-[1920/400]">
      {/* 모바일용 사진이 따로 있으면 PC 폭(lg)부터만 PC 사진으로 바꾼다 */}
      <picture>
        {pc && <source media="(min-width: 1024px)" srcSet={pc.srcSet ?? pc.src} sizes="100vw" />}
        <img
          {...imageSources(image, "100vw")}
          alt={href ? "" : headline}
          loading="lazy"
          decoding="async"
          className="absolute inset-0 h-full w-full object-cover transition-transform duration-[1600ms] ease-out group-hover:scale-[1.03]"
        />
      </picture>
    </div>
  ) : (
    <div
      className={`reveal group relative flex h-[150px] items-center overflow-hidden lg:h-[240px] ${dark ? "bg-ink text-white" : "bg-[#ecebe6] text-ink"}`}
    >
      <span
        aria-hidden
        className={`pointer-events-none absolute -right-4 top-1/2 -translate-y-1/2 select-none whitespace-nowrap text-[110px] font-extrabold uppercase leading-none tracking-[-0.04em] transition-transform duration-700 ease-out group-hover:-translate-x-6 lg:text-[230px] ${
          dark ? "text-white/[0.07]" : "text-black/[0.06]"
        }`}
      >
        {label}
      </span>
      <div className="shell relative">
        <p className={`text-[11px] font-semibold uppercase tracking-[0.26em] lg:text-[12px] ${dark ? "text-white/60" : "text-sub"}`}>
          Collection {two(index)} — {label}
        </p>
        <p className="mt-2.5 text-[22px] font-extrabold leading-tight tracking-[-0.01em] lg:mt-4 lg:text-[40px]">{headline}</p>
      </div>
    </div>
  );
  return href ? (
    <Link href={href} aria-label={`${label} 전체보기`} className="block">
      {body}
    </Link>
  ) : (
    body
  );
}
