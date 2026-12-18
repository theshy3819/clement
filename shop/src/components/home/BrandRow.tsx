import Link from "next/link";
import { SectionTitle } from "./SectionTitle";

/** 브랜드 이름에서 원 안에 넣을 머리글자 (영문은 단어 첫 글자 2개, 한글은 앞 2자) */
function initials(name: string) {
  const words = name.trim().split(/[\s&·.]+/).filter(Boolean);
  if (/^[A-Za-z0-9]/.test(name) && words.length > 1) return (words[0][0] + words[1][0]).toUpperCase();
  return name.trim().slice(0, 2).toUpperCase();
}

/** 메인 BRAND 구역: 동그란 칸에 브랜드 머리글자 · 이름 · 상품 수. 브랜드가 없으면 구역을 숨긴다 */
export function BrandRow({ brands }: { brands: { name: string; count: number }[] }) {
  if (!brands.length) return null;
  return (
    <section className="shell" aria-labelledby="home-brands">
      <SectionTitle id="home-brands" title="BRAND" subtitle="브랜드별로 모아보세요" moreHref="/brand" />
      <ul className="no-scrollbar -mx-4 flex gap-4 overflow-x-auto px-4 lg:mx-0 lg:flex-wrap lg:justify-center lg:gap-x-9 lg:gap-y-10 lg:px-0">
        {brands.slice(0, 12).map((b) => (
          <li key={b.name} className="shrink-0">
            <Link href={`/brand/${encodeURIComponent(b.name)}`} className="group flex w-[92px] flex-col items-center text-center lg:w-[136px]">
              <span className="grid aspect-square w-full place-items-center rounded-full border border-line bg-white font-logo text-[24px] italic text-ink transition-colors duration-300 group-hover:border-brand group-hover:bg-brand group-hover:text-on-brand lg:text-[34px]">
                {initials(b.name)}
              </span>
              <span className="mt-3 line-clamp-1 text-[12px] font-semibold uppercase tracking-[0.06em] text-ink lg:text-[13px]">{b.name}</span>
              <span className="mt-0.5 text-[11px] text-sub">상품 {b.count}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
