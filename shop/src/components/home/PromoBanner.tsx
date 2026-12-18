import Link from "next/link";
import type { Banner } from "@/lib/commerce";

/** BEST·후기 아래 띠 배너 (관리자 > 배너 관리의 '띠 배너') */
export function PromoBanner({ banner }: { banner: (Banner & { buttonLabel: string }) | null }) {
  if (!banner) return null;
  const external = /^https:\/\//.test(banner.href);
  return (
    <Link
      href={banner.href}
      {...(external && { target: "_blank", rel: "noopener noreferrer" })}
      style={{ background: banner.background }}
      className="reveal group flex items-center justify-between gap-4 border border-line px-6 py-6 transition-colors hover:border-ink lg:px-12 lg:py-9"
    >
      <div className="min-w-0">
        <p className="text-[18px] font-extrabold tracking-[-0.01em] text-ink lg:text-[26px]">{banner.title}</p>
        {banner.subtitle && <p className="mt-1 text-[13px] text-sub">{banner.subtitle}</p>}
      </div>
      <span className="shrink-0 bg-ink px-5 py-3 text-[12px] font-semibold tracking-[0.12em] text-white transition-colors group-hover:bg-brand group-hover:text-on-brand lg:px-7 lg:py-3.5 lg:text-[13px]">
        {banner.buttonLabel} →
      </span>
    </Link>
  );
}
