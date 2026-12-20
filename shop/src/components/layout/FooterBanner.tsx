import Link from "next/link";
import { imageVariant } from "@/lib/image";

type Props = { title: string; href: string; imageUrl: string; mobileImageUrl: string | null };

/**
 * 푸터 바로 위 이미지 배너 (관리자 > 배너 관리의 '푸터 위 배너').
 * 이미지 원본 비율 그대로 화면(본문) 폭에 맞춰 줄어든다. 모바일 이미지를 따로 올리면 폭 768px 미만에서 그 이미지로 바뀐다.
 */
export function FooterBanner({ banner }: { banner: Props | null }) {
  if (!banner) return null;
  const external = /^https:\/\//.test(banner.href);
  const srcSet = (url: string) => (imageVariant(url, 800) === url ? undefined : `${imageVariant(url, 800)} 800w, ${url} 1600w`);
  return (
    <div className="shell mt-20 lg:mt-32">
      <Link href={banner.href} {...(external && { target: "_blank", rel: "noopener noreferrer" })} aria-label={external ? `${banner.title} (새 창)` : banner.title} className="block overflow-hidden">
        <picture>
          {banner.mobileImageUrl && <source media="(max-width: 767px)" srcSet={srcSet(banner.mobileImageUrl) ?? banner.mobileImageUrl} sizes="100vw" />}
          <img src={banner.imageUrl} srcSet={srcSet(banner.imageUrl)} sizes="(min-width: 1600px) 1600px, 100vw" alt={banner.title} loading="lazy" decoding="async" className="block h-auto w-full" />
        </picture>
      </Link>
    </div>
  );
}
