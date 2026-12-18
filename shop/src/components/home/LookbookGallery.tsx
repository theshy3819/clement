import Link from "next/link";
import { imageSources } from "@/lib/image";
import type { LookbookItem } from "@/lib/server/content";
import { SectionTitle } from "./SectionTitle";

/**
 * 메인 갤러리(룩북). 카드(사진·문구·주소)는 관리자 > 배너 관리의 '갤러리 카드',
 * 구역 제목·설명은 쇼핑몰 설정의 lookbook. 노출 중인 카드가 없으면 구역을 그리지 않는다.
 * 좁은 화면은 옆으로 밀어 보고, 넓은 화면은 한 줄에 3장.
 */
export function LookbookGallery({ items, title, subtitle }: { items: LookbookItem[]; title: string; subtitle: string }) {
  if (!items.length) return null;
  return (
    <section aria-labelledby="home-lookbook">
      <SectionTitle id="home-lookbook" title={title} subtitle={subtitle || undefined} />
      <ul className="no-scrollbar -mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 lg:mx-0 lg:grid lg:grid-cols-3 lg:gap-5 lg:overflow-visible lg:px-0">
        {items.map((l) => {
          const external = /^https:\/\//.test(l.href);
          return (
            <li key={l.id} className="w-[72%] shrink-0 snap-start sm:w-[44%] lg:w-auto">
              <Link href={l.href} {...(external && { target: "_blank", rel: "noopener noreferrer" })} className="group relative block">
                <div className="aspect-[3/4] overflow-hidden" style={{ background: l.background }}>
                  {l.imageUrl && (
                    // eslint-disable-next-line @next/next/no-img-element -- 업로드 때 미리 만든 크기(srcset)
                    <img
                      {...imageSources(l.imageUrl, "(min-width: 1024px) 33vw, 72vw", { animate: true })}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"
                    />
                  )}
                </div>
                <p className="mt-3 text-[15px] font-bold text-ink">{l.title}</p>
                {l.desc && <p className="mt-0.5 text-[13px] text-sub">{l.desc}</p>}
                <span className="mt-2 inline-block text-[12px] font-semibold text-brand underline-offset-4 group-hover:underline">
                  {l.buttonLabel} <span aria-hidden>→</span>
                  {external && <span className="sr-only"> (새 창)</span>}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
