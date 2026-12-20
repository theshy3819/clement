// 테마 값 → CSS 변수, 색 대비 점검
import { describe, expect, it } from "vitest";
import { contrastRatio } from "./color-contrast";
import { parseTrustPoints, shopNowLabelOf, trustPointsText, viewAllLabelOf } from "./shop-copy";
import {
  DEFAULT_THEME,
  fontStylesheet,
  headerColor,
  hoverColor,
  onColor,
  PRESET_DEFAULTS,
  radiusPx,
  readableOnWhite,
  safeTheme,
  shopThemeCss,
  shopThemeVars,
  THEME_FONTS,
  THEME_PRESETS,
  THEME_RADII,
  themeCss,
  themeVars,
  themeWarnings,
} from "./theme";

describe("safeTheme", () => {
  it("색이 아닌 값·목록에 없는 값은 기본값으로 돌린다", () => {
    const t = safeTheme({ brand: "red", ink: "#12345", font: "comic", radius: "huge", preset: "x", headerStyle: "blue", footerStyle: null });
    expect(t).toEqual(DEFAULT_THEME);
  });

  it("세 자리 색과 대문자는 #rrggbb 소문자로 맞춘다", () => {
    expect(safeTheme({ brand: "#ABC", sale: " #FF0000 " })).toMatchObject({ brand: "#aabbcc", sale: "#ff0000" });
  });

  it("값이 없어도 기본 테마를 준다", () => {
    expect(safeTheme(null)).toEqual(DEFAULT_THEME);
    expect(safeTheme(undefined)).toEqual(DEFAULT_THEME);
  });
});

describe("themeCss", () => {
  it("설정의 색을 :root 변수로 내보낸다", () => {
    const css = themeCss({ ...DEFAULT_THEME, brand: "#3366cc", sale: "#cc0000" });
    expect(css.startsWith(":root{")).toBe(true);
    expect(css).toContain("--color-brand:#3366cc;");
    expect(css).toContain("--color-sale:#cc0000;");
    expect(css).toContain("--font-sans:");
  });

  it("기본 테마의 값은 globals.css 의 @theme 기본값과 같다", () => {
    const v = themeVars(DEFAULT_THEME);
    expect(v["--color-brand"]).toBe("#1f5c43");
    expect(v["--color-brand-hover"]).toBe("#1b4f3a");
    expect(v["--color-on-brand"]).toBe("#ffffff");
    expect(v["--color-line"]).toBe("#e6e6e3");
  });

  it("style 태그를 닫거나 다른 규칙을 끼워 넣는 값은 나가지 않는다", () => {
    const evil = "#fff;}</style><script>alert(1)</script>";
    const input = { ...DEFAULT_THEME, brand: evil, ink: "red;} body{display:none", font: evil, radius: evil, preset: evil, headerStyle: evil } as never;
    for (const css of [themeCss(input), shopThemeCss(input)]) {
      expect(css).not.toMatch(/[<>]/);
      expect(css).not.toContain("script");
      expect(css).not.toContain("display:none");
      // 규칙은 :root 하나뿐이다
      expect(css.match(/[{}]/g)).toEqual(["{", "}"]);
    }
    expect(themeCss(input)).toBe(themeCss(DEFAULT_THEME));
  });

  it("고를 수 있는 모든 조합이 :root 규칙 하나로 나온다", () => {
    for (const preset of THEME_PRESETS)
      for (const font of THEME_FONTS)
        for (const radius of THEME_RADII) {
          const css = themeCss({ ...DEFAULT_THEME, preset, font, radius }) + shopThemeCss({ ...DEFAULT_THEME, preset, font, radius, headerStyle: "dark", footerStyle: "light" });
          expect(css).toMatch(/^:root\{[^{}<>]+\}:root\{[^{}<>]+\}$/);
        }
  });
});

describe("shopThemeVars", () => {
  it("모서리 설정이 둥글기 눈금을 바꾼다 (둥글게 = Tailwind 기본값이라 적지 않는다)", () => {
    expect(shopThemeVars({ ...DEFAULT_THEME, radius: "none" })["--radius-lg"]).toBe("0px");
    expect(shopThemeVars({ ...DEFAULT_THEME, radius: "sm" })["--radius-lg"]).toBe("4px");
    expect(shopThemeVars({ ...DEFAULT_THEME, radius: "md" })["--radius-lg"]).toBeUndefined();
    expect(shopThemeVars({ ...DEFAULT_THEME, radius: "lg" })["--radius-lg"]).toBe("14px");
    expect(THEME_RADII.map(radiusPx)).toEqual([0, 4, 8, 14]);
  });

  it("헤더·푸터 바탕을 밝게/어둡게 바꾸면 글자색도 같이 바뀐다", () => {
    const light = shopThemeVars({ ...DEFAULT_THEME, headerStyle: "light", footerStyle: "light" });
    const dark = shopThemeVars({ ...DEFAULT_THEME, headerStyle: "dark", footerStyle: "dark" });
    expect(light["--header-bg"]).toBe("#ffffff");
    expect(light["--header-logo"]).toBe(DEFAULT_THEME.logo);
    expect(dark["--header-fg"]).toBe("#ffffff");
    expect(dark["--header-accent"]).toBe(DEFAULT_THEME.brandBright);
    expect(dark["--footer-bg"]).toBe(DEFAULT_THEME.ink);
    for (const v of [light, dark]) {
      expect(contrastRatio(v["--header-bg"], v["--header-fg"])!).toBeGreaterThan(7);
      expect(contrastRatio(v["--footer-bg"], v["--footer-fg"])!).toBeGreaterThan(7);
    }
    expect(headerColor({ ...DEFAULT_THEME, headerStyle: "dark" })).toBe(dark["--header-bg"]);
  });

  it("화면 모양 묶음마다 제목 모양이 다르다", () => {
    const editorial = shopThemeVars({ ...DEFAULT_THEME, preset: "editorial" });
    const soft = shopThemeVars({ ...DEFAULT_THEME, preset: "soft" });
    expect(editorial["--heading-transform"]).toBe("uppercase");
    expect(soft["--heading-transform"]).toBe("none");
    expect(soft["--thumb-radius"]).not.toBe(editorial["--thumb-radius"]);
    expect(Object.keys(editorial).sort()).toEqual(Object.keys(soft).sort());
  });

  it("묶음을 고를 때 같이 맞추는 값은 모두 고를 수 있는 값이다", () => {
    for (const p of THEME_PRESETS) expect(safeTheme({ ...DEFAULT_THEME, preset: p, ...PRESET_DEFAULTS[p] })).toMatchObject(PRESET_DEFAULTS[p]);
  });
});

describe("색 계산", () => {
  it("대표 색 위 글자는 흰색과 어두운 색 중 읽히는 쪽을 고른다", () => {
    expect(onColor("#1f5c43")).toBe("#ffffff");
    expect(onColor("#ffd400")).toBe(DEFAULT_THEME.ink);
    expect(onColor("#ffd400", "#222222")).toBe("#222222");
    for (const bg of ["#000000", "#ffffff", "#ff6600", "#8a8a8a", "#00c2a8", "#5b3fd1"]) {
      expect(contrastRatio(bg, onColor(bg))!).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("마우스를 올린 색은 원래 색과 다르고, 아주 어두운 색은 밝아진다", () => {
    expect(hoverColor("#1f5c43")).toBe("#1b4f3a");
    expect(hoverColor("#000000")).toBe("#333333");
    expect(hoverColor("#ffffff")).not.toBe("#ffffff");
  });

  it("흰 바탕 글자로 쓸 색은 4.5:1 을 넘길 때까지 어둡게 한다 (이미 넘으면 그대로)", () => {
    expect(readableOnWhite("#1f5c43")).toBe("#1f5c43");
    for (const c of ["#ffd400", "#7cc5a2", "#ffffff", "#ff9900"]) expect(contrastRatio(readableOnWhite(c), "#ffffff")!).toBeGreaterThanOrEqual(4.5);
  });

  it("글꼴 파일 주소는 https 이고 기기 기본 글꼴은 없다", () => {
    expect(fontStylesheet("system")).toBeNull();
    for (const f of THEME_FONTS.filter((x) => x !== "system")) expect(fontStylesheet(f)).toMatch(/^https:\/\//);
    expect(fontStylesheet("nope")).toBe(fontStylesheet(DEFAULT_THEME.font));
  });
});

describe("themeWarnings", () => {
  const keys = (t: Partial<typeof DEFAULT_THEME>) => themeWarnings({ ...DEFAULT_THEME, ...t }).map((w) => w.key);

  it("기본 테마와 묶음 기본값에는 경고가 없다", () => {
    expect(themeWarnings(DEFAULT_THEME)).toEqual([]);
    for (const p of THEME_PRESETS) expect(themeWarnings({ ...DEFAULT_THEME, preset: p, ...PRESET_DEFAULTS[p] })).toEqual([]);
  });

  it("흰 글자 대비가 4.5:1 에 못 미치는 대표 색을 알린다", () => {
    const [w] = themeWarnings({ ...DEFAULT_THEME, brand: "#ffd400" });
    expect(w.key).toBe("brand");
    expect(w.message).toContain("4.5:1");
    // 4.5:1 바로 아래(#777777 = 4.48:1)는 알리고, 바로 위(#767676 = 4.54:1)는 알리지 않는다
    expect(keys({ brand: "#777777", brandSoft: "#ffffff" })).toContain("brand");
    expect(keys({ brand: "#767676", brandSoft: "#ffffff" })).not.toContain("brand");
  });

  it("밝은 본문·보조·할인 색, 진한 연한 색, 어두운 밝은 색, 흰 헤더의 밝은 로고 색을 알린다", () => {
    expect(keys({ ink: "#888888" })).toContain("ink");
    expect(keys({ sub: "#bbbbbb" })).toContain("sub");
    expect(keys({ sale: "#ffcccc" })).toContain("sale");
    expect(keys({ brandSoft: "#2a6a50" })).toContain("brandSoft");
    expect(keys({ brandBright: "#222222" })).toContain("brandBright");
    expect(keys({ logo: "#eeeeee" })).toContain("logo");
    expect(keys({ logo: "#eeeeee", headerStyle: "dark" })).not.toContain("logo");
  });

  it("색이 아닌 값이 와도 죽지 않는다", () => {
    expect(themeWarnings({ ...DEFAULT_THEME, brand: "#12" })).toEqual([]);
    expect(themeWarnings(null)).toEqual([]);
  });
});

describe("상점이 바꾸는 문구", () => {
  it("비워 두면 기본 문구를 쓴다", () => {
    expect(shopNowLabelOf({ shopNowLabel: "  " })).toBe("SHOP NOW");
    expect(shopNowLabelOf({ shopNowLabel: "보러 가기" })).toBe("보러 가기");
    expect(viewAllLabelOf(null)).toBe("VIEW ALL");
    expect(viewAllLabelOf({ viewAllLabel: "전체 보기" })).toBe("전체 보기");
  });

  it("구매 안내는 한 줄에 '제목 | 설명' 으로 읽고 다시 같은 글로 돌려준다", () => {
    const text = "당일 출고 | 오후 2시 전 주문\n\n 무료배송 \n | 제목 없는 줄\n교환·반품 | 7일 이내 | 왕복 배송비";
    const points = parseTrustPoints(text);
    expect(points).toEqual([
      { title: "당일 출고", desc: "오후 2시 전 주문" },
      { title: "무료배송", desc: "" },
      { title: "교환·반품", desc: "7일 이내 | 왕복 배송비" },
    ]);
    expect(parseTrustPoints(trustPointsText(points))).toEqual(points);
    expect(parseTrustPoints("a\nb\nc\nd\ne")).toHaveLength(4);
  });
});
