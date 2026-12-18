/** 로고에 필요한 값 (쇼핑몰 설정의 shopName · branding 에서 만든다: logoProps) */
export type LogoProps = {
  /** 올린 로고 이미지 주소. null 이면 글자 로고 */
  src: string | null;
  /** 글자 로고 문구이자 이미지의 대체 글 */
  text: string;
  /** 글자 로고 서체: sans 굵은 고딕 · serif 기울인 명조 */
  font?: "sans" | "serif";
};

/**
 * 설정에서 로고 값을 만든다. dark = 어두운 배경(푸터)용: 어두운 배경용 로고를 올렸을 때만 이미지를 쓰고, 없으면 글자 로고
 * (밝은 배경용 이미지를 어두운 바탕에 올리면 안 보일 수 있다).
 */
export function logoProps(
  shopName: string,
  branding: { logoUrl: string; logoDarkUrl: string; logoText: string; logoFont: "sans" | "serif" },
  dark = false,
): LogoProps {
  return { src: (dark ? branding.logoDarkUrl : branding.logoUrl) || null, text: branding.logoText.trim() || shopName, font: branding.logoFont };
}

/**
 * 로고. 관리자가 올린 이미지가 있으면 그 이미지를, 없으면 쇼핑몰 이름을 글자 로고로 그린다.
 * 크기는 바깥 상자의 높이·글자 크기를 따른다. 글자 로고의 색은 바깥이 --logo-color 를 정해 두었으면 그 색
 * (헤더: 디자인 설정의 로고 글자 색), 아니면 바깥 글자색을 그대로 따른다 (푸터).
 */
export function Logo({ src, text, font = "sans", className = "" }: LogoProps & { className?: string }) {
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element -- 로고는 작은 고정 이미지라 최적화 불필요
    return <img src={src} alt={text} decoding="async" className={`h-full w-auto max-w-full object-contain ${className}`} />;
  }
  return (
    <span
      className={`block max-w-full truncate leading-none ${font === "serif" ? "font-logo font-semibold italic tracking-[0.01em]" : "font-sans font-extrabold uppercase tracking-[0.14em]"} ${className}`}
      style={{ fontSize: font === "serif" ? "0.7em" : "0.6em", color: "var(--logo-color, currentColor)" }}
    >
      {text}
    </span>
  );
}
