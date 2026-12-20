// 테마: 기본값, 설정 값 → CSS 변수, 색 대비 점검. 서버·클라이언트 공용 (설정 스키마는 lib/server/settings.ts 의 theme).
// 기본값은 app/globals.css 의 @theme 과 같게 둔다. 레이아웃이 themeCss·shopThemeCss 를 <style> 로 깔고,
// 관리자 디자인 설정의 미리 보기는 같은 값을 themeVars·shopThemeVars 로 받아 상자 하나에만 입힌다.
import { contrastRatio, mixHex, READABLE_CONTRAST } from "./color-contrast";

export const THEME_PRESETS = ["editorial", "soft"] as const;
export const THEME_FONTS = ["suit", "pretendard", "noto-sans-kr", "system"] as const;
export const THEME_RADII = ["none", "sm", "md", "lg"] as const;

export type ThemeSettings = {
  /** 화면 모양 묶음: editorial 각지고 굵은 제목 · soft 둥글고 부드러운 모양 */
  preset: (typeof THEME_PRESETS)[number];
  brand: string;
  brandSoft: string;
  brandBright: string;
  logo: string;
  ink: string;
  sub: string;
  line: string;
  sale: string;
  font: (typeof THEME_FONTS)[number];
  radius: (typeof THEME_RADII)[number];
  headerStyle: "light" | "dark";
  footerStyle: "light" | "dark";
};

export const DEFAULT_THEME: ThemeSettings = {
  preset: "editorial",
  brand: "#1f5c43",
  brandSoft: "#edf4f0",
  brandBright: "#7cc5a2",
  logo: "#111111",
  ink: "#1a1a1a",
  sub: "#666666",
  line: "#e6e6e3",
  sale: "#e5432d",
  font: "suit",
  radius: "md",
  headerStyle: "light",
  footerStyle: "dark",
};

const HEX6 = /^#[0-9a-f]{6}$/;

/** "#fff" 같은 세 자리 색은 "#ffffff" 로 늘린다. 색이 아니면 null */
export const normalizeHex = (v: string): string | null => {
  const s = v.trim().toLowerCase();
  if (HEX6.test(s)) return s;
  if (/^#[0-9a-f]{3}$/.test(s)) return `#${[...s.slice(1)].map((c) => c + c).join("")}`;
  return null;
};

export type ThemeColorKey = "brand" | "brandSoft" | "brandBright" | "logo" | "ink" | "sub" | "line" | "sale";

const pick = <T extends string>(list: readonly T[], v: unknown, fallback: T): T => (list.includes(v as T) ? (v as T) : fallback);

/**
 * 어떤 값이 와도 쓸 수 있는 테마로 만든다: 색은 #rrggbb 로 다시 검사하고(아니면 기본값), 고르는 값은 목록에 있는 것만 받는다.
 * CSS·메일·이미지에 넣기 전에 반드시 이 함수를 거친다 (설정 값이 그대로 <style> 안에 들어가므로).
 */
export function safeTheme(input: Partial<Record<keyof ThemeSettings, unknown>> | null | undefined): ThemeSettings {
  const t = input ?? {};
  const color = (k: ThemeColorKey) => (typeof t[k] === "string" ? normalizeHex(t[k]) : null) ?? DEFAULT_THEME[k];
  return {
    preset: pick(THEME_PRESETS, t.preset, DEFAULT_THEME.preset),
    brand: color("brand"),
    brandSoft: color("brandSoft"),
    brandBright: color("brandBright"),
    logo: color("logo"),
    ink: color("ink"),
    sub: color("sub"),
    line: color("line"),
    sale: color("sale"),
    font: pick(THEME_FONTS, t.font, DEFAULT_THEME.font),
    radius: pick(THEME_RADII, t.radius, DEFAULT_THEME.radius),
    headerStyle: pick(["light", "dark"] as const, t.headerStyle, DEFAULT_THEME.headerStyle),
    footerStyle: pick(["light", "dark"] as const, t.footerStyle, DEFAULT_THEME.footerStyle),
  };
}

/** 바탕색 위에 올릴 글자색: 흰색과 진한 글자색 가운데 더 잘 읽히는 쪽 (흰색이 4.5:1 을 넘으면 흰색) */
export function onColor(bg: string, dark: string = DEFAULT_THEME.ink): string {
  const white = contrastRatio(bg, "#ffffff") ?? 21;
  if (white >= READABLE_CONTRAST) return "#ffffff";
  return (contrastRatio(bg, dark) ?? 0) > white ? dark : "#ffffff";
}

/** 흰 바탕에서 읽히는 강조 글자색: 4.5:1 을 못 넘으면 넘을 때까지 어둡게 섞는다 (메일 머리글·공유 이미지) */
export function readableOnWhite(color: string): string {
  let out = color;
  for (let step = 1; step <= 10 && (contrastRatio(out, "#ffffff") ?? 21) < READABLE_CONTRAST; step++) out = mixHex(color, "#000000", step / 10);
  return out;
}

/** 버튼에 마우스를 올렸을 때 색: 대표 색을 조금 어둡게. 이미 아주 어두운 색이면 조금 밝게 */
export function hoverColor(color: string): string {
  const onBlack = contrastRatio(color, "#000000") ?? 21;
  return onBlack < 1.6 ? mixHex(color, "#ffffff", 0.2) : mixHex(color, "#000000", 0.14);
}

const SYSTEM_FONTS = `system-ui, -apple-system, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif`;

/** 글꼴마다: CSS font-family 와 글꼴 파일을 불러오는 스타일시트 주소 (기기 기본 글꼴은 불러올 것이 없다) */
export const FONT_STACKS: Record<ThemeSettings["font"], { family: string; stylesheet: string | null }> = {
  suit: { family: `"SUIT", ${SYSTEM_FONTS}`, stylesheet: "https://cdn.jsdelivr.net/gh/sun-typeface/SUIT@2/fonts/static/woff2/SUIT.css" },
  pretendard: {
    family: `"Pretendard", ${SYSTEM_FONTS}`,
    stylesheet: "https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/pretendard-dynamic-subset.css",
  },
  "noto-sans-kr": { family: `"Noto Sans KR", ${SYSTEM_FONTS}`, stylesheet: "https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400;500;600;700;800&display=swap" },
  system: { family: SYSTEM_FONTS, stylesheet: null },
};

/** 고른 글꼴의 스타일시트 주소. 없으면 null */
export const fontStylesheet = (font: unknown): string | null => FONT_STACKS[pick(THEME_FONTS, font, DEFAULT_THEME.font)].stylesheet;

/** 모서리 설정 → Tailwind 둥글기 눈금(px). md 는 Tailwind 기본값 그대로라 따로 적지 않는다 */
const RADIUS_STEPS = ["xs", "sm", "md", "lg", "xl", "2xl", "3xl", "4xl"] as const;
export const RADIUS_SCALE: Record<ThemeSettings["radius"], readonly number[] | null> = {
  none: [0, 0, 0, 0, 0, 0, 0, 0],
  sm: [2, 2, 3, 4, 6, 8, 10, 12],
  md: null,
  lg: [4, 6, 10, 14, 18, 24, 32, 40],
};

/** 버튼·입력칸(rounded-lg)에 실제로 적용되는 둥글기(px). 관리자 화면 안내용 */
export const radiusPx = (radius: ThemeSettings["radius"]) => RADIUS_SCALE[radius]?.[3] ?? 8;

/**
 * 화면 모양 묶음이 정하는 값 (색·글꼴·모서리와 별개로 제목과 사진의 느낌을 바꾼다).
 * globals.css 의 .section-heading · .section-more · .product-thumb 가 읽는다.
 */
const PRESET_VARS: Record<ThemeSettings["preset"], Record<string, string>> = {
  editorial: {
    "--heading-weight": "800",
    "--heading-transform": "uppercase",
    "--heading-tracking": "0.06em",
    "--label-tracking": "0.2em",
    "--thumb-radius": "0px",
  },
  soft: {
    "--heading-weight": "700",
    "--heading-transform": "none",
    "--heading-tracking": "-0.01em",
    "--label-tracking": "0.04em",
    "--thumb-radius": "var(--radius-xl)",
  },
};

/** 화면 모양 묶음을 고르면 같이 맞춰 주는 값 (관리자 디자인 설정에서 묶음을 누를 때. 색은 건드리지 않는다) */
export const PRESET_DEFAULTS: Record<ThemeSettings["preset"], Pick<ThemeSettings, "radius" | "font" | "headerStyle" | "footerStyle">> = {
  editorial: { radius: "md", font: "suit", headerStyle: "light", footerStyle: "dark" },
  soft: { radius: "lg", font: "pretendard", headerStyle: "light", footerStyle: "light" },
};

type Vars = Record<string, string>;

/** 어디서나 쓰는 변수: 색과 글꼴 (고객 화면·관리자 화면 공통) */
export function themeVars(input: Parameters<typeof safeTheme>[0]): Vars {
  const t = safeTheme(input);
  return {
    "--color-brand": t.brand,
    "--color-brand-hover": hoverColor(t.brand),
    "--color-on-brand": onColor(t.brand, t.ink),
    "--color-brand-soft": t.brandSoft,
    "--color-brand-bright": t.brandBright,
    "--color-logo": t.logo,
    "--color-ink": t.ink,
    "--color-sub": t.sub,
    "--color-line": t.line,
    "--color-sale": t.sale,
    "--font-sans": FONT_STACKS[t.font].family,
  };
}

/** 고객 화면에만 까는 변수: 모서리 눈금, 헤더·푸터 바탕, 화면 모양 묶음 */
export function shopThemeVars(input: Parameters<typeof safeTheme>[0]): Vars {
  const t = safeTheme(input);
  const out: Vars = {};
  const scale = RADIUS_SCALE[t.radius];
  if (scale) RADIUS_STEPS.forEach((step, i) => (out[`--radius-${step}`] = `${scale[i]}px`));
  const darkHeader = t.headerStyle === "dark";
  out["--header-bg"] = darkHeader ? mixHex(t.ink, "#000000", 0.1) : "#ffffff";
  out["--header-fg"] = darkHeader ? "#ffffff" : t.ink;
  out["--header-logo"] = darkHeader ? "#ffffff" : t.logo;
  // 어두운 헤더에서는 대표 색 밑줄이 묻히므로 밝은 대표 색으로
  out["--header-accent"] = darkHeader ? t.brandBright : t.brand;
  const darkFooter = t.footerStyle === "dark";
  out["--footer-bg"] = darkFooter ? t.ink : mixHex(t.ink, "#ffffff", 0.955);
  out["--footer-fg"] = darkFooter ? "#ffffff" : t.ink;
  return { ...out, ...PRESET_VARS[t.preset] };
}

const block = (vars: Vars) => `:root{${Object.entries(vars).map(([k, v]) => `${k}:${v};`).join("")}}`;

/** 루트 레이아웃이 까는 <style> 내용 (색·글꼴). 값은 safeTheme 을 거쳐 #rrggbb 와 정해진 글꼴 이름만 들어간다 */
export const themeCss = (input: Parameters<typeof safeTheme>[0]) => block(themeVars(input));

/** 고객 화면 레이아웃이 까는 <style> 내용 (모서리·헤더·푸터·화면 모양) */
export const shopThemeCss = (input: Parameters<typeof safeTheme>[0]) => block(shopThemeVars(input));

/** 헤더 바탕색 (브라우저 주소창 색에 쓴다) */
export const headerColor = (input: Parameters<typeof safeTheme>[0]) => shopThemeVars(input)["--header-bg"];

export type ThemeWarning = { key: ThemeColorKey; message: string };

const ratioText = (n: number) => `${n.toFixed(1)}:1`;

/**
 * 읽기 어려운 색 조합을 찾는다 (관리자 디자인 설정의 경고). 저장을 막지는 않는다.
 * 기준: 본문 크기 글자 4.5:1, 굵고 큰 글자·선 3:1 (WCAG 2.x AA).
 */
export function themeWarnings(input: Parameters<typeof safeTheme>[0]): ThemeWarning[] {
  const t = safeTheme(input);
  const out: ThemeWarning[] = [];
  const ratio = (a: string, b: string) => contrastRatio(a, b) ?? 21;

  const brandOnWhite = ratio(t.brand, "#ffffff");
  if (brandOnWhite < READABLE_CONTRAST) {
    const dark = onColor(t.brand, t.ink) !== "#ffffff";
    out.push({
      key: "brand",
      message: dark
        ? `대표 색이 밝아 흰 바탕의 강조 글자·링크가 잘 보이지 않습니다 (대비 ${ratioText(brandOnWhite)}, 권장 4.5:1 이상). 구매 버튼 글자는 자동으로 어두운 색으로 바뀝니다.`
        : `대표 색이 밝아 버튼의 흰 글자와 강조 글자가 잘 보이지 않습니다 (대비 ${ratioText(brandOnWhite)}, 권장 4.5:1 이상). 조금 더 어두운 색을 골라 주세요.`,
    });
  }
  const brandOnSoft = ratio(t.brand, t.brandSoft);
  if (brandOnWhite >= READABLE_CONTRAST && brandOnSoft < READABLE_CONTRAST) {
    out.push({ key: "brandSoft", message: `연한 대표 색이 진해 그 위의 대표 색 글자가 잘 보이지 않습니다 (대비 ${ratioText(brandOnSoft)}). 더 연한 색을 골라 주세요.` });
  }
  const inkOnWhite = ratio(t.ink, "#ffffff");
  if (inkOnWhite < 7) out.push({ key: "ink", message: `본문 글자 색이 밝아 글이 흐리게 보입니다 (대비 ${ratioText(inkOnWhite)}, 권장 7:1 이상).` });
  const subOnWhite = ratio(t.sub, "#ffffff");
  if (subOnWhite < READABLE_CONTRAST) out.push({ key: "sub", message: `보조 글자 색이 밝아 설명·날짜가 잘 보이지 않습니다 (대비 ${ratioText(subOnWhite)}, 권장 4.5:1 이상).` });
  const saleOnWhite = ratio(t.sale, "#ffffff");
  if (saleOnWhite < 3) out.push({ key: "sale", message: `할인 색이 밝아 할인율이 잘 보이지 않습니다 (대비 ${ratioText(saleOnWhite)}, 권장 3:1 이상).` });
  const brightOnInk = ratio(t.brandBright, t.ink);
  if (brightOnInk < 3) out.push({ key: "brandBright", message: `밝은 대표 색이 어두워 어두운 바탕 위에서 묻힙니다 (대비 ${ratioText(brightOnInk)}, 권장 3:1 이상).` });
  if (t.headerStyle === "light") {
    const logoOnWhite = ratio(t.logo, "#ffffff");
    if (logoOnWhite < 3) out.push({ key: "logo", message: `로고 글자 색이 밝아 흰 헤더에서 잘 보이지 않습니다 (대비 ${ratioText(logoOnWhite)}, 권장 3:1 이상).` });
  }
  return out;
}
