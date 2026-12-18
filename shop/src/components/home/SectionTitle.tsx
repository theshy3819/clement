import Link from "next/link";
import { getSettings } from "@/lib/server/settings";
import { viewAllLabelOf } from "@/lib/shop-copy";

/**
 * 메인 구역 제목: 가운데 정렬, 큰 제목 + 한 줄 설명 + 전체보기.
 * 제목의 굵기·자간·대문자 여부는 화면 모양 묶음이 정하고(globals.css .section-heading), 전체보기 문구는 설정(branding.viewAllLabel)에서 온다.
 */
export async function SectionTitle({ id, title, subtitle, moreHref }: { id?: string; title: string; subtitle?: string; moreHref?: string }) {
  const moreLabel = moreHref ? viewAllLabelOf((await getSettings()).branding) : "";
  return (
    <div className="reveal mb-8 text-center lg:mb-14">
      <h2 id={id} className="section-heading scroll-mt-28 text-[24px] text-ink lg:text-[38px]">
        {title}
      </h2>
      {subtitle && <p className="mt-2 text-[13px] text-sub lg:mt-3.5 lg:text-[15px]">{subtitle}</p>}
      {moreHref && (
        <Link
          href={moreHref}
          className="section-more mt-4 inline-flex items-center gap-2 border-b border-ink pb-1 text-[11px] font-semibold text-ink transition-[gap,color,border-color] duration-300 hover:gap-3.5 hover:border-brand hover:text-brand lg:mt-6 lg:text-[12px]"
        >
          {moreLabel} <span aria-hidden>→</span>
        </Link>
      )}
    </div>
  );
}
