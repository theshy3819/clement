// 디자인 설정(branding · theme)의 저장·읽기: 새로 생긴 항목의 기본값, 잘못된 값 거르기
import { describe, expect, it } from "vitest";
import { DEFAULT_THEME, themeCss } from "@/lib/theme";
import { DEFAULT_SETTINGS, parseSettingsPatch, resolveSettings } from "./settings";

describe("branding 설정", () => {
  it("예전에 저장한 값(새 항목 없음)도 깨지지 않고 새 항목은 기본값으로 채운다", () => {
    const { settings, broken } = resolveSettings({ branding: { logoText: "MAPLE", tagline: "소개" } });
    expect(broken).toEqual([]);
    expect(settings.branding).toMatchObject({ logoText: "MAPLE", tagline: "소개", shopNowLabel: "", viewAllLabel: "", trustPoints: [] });
  });

  it("처음 값에는 구매 안내 문구가 없다 (상점이 직접 적는다)", () => {
    expect(DEFAULT_SETTINGS.branding.trustPoints).toEqual([]);
  });

  it("구매 안내는 4줄까지, 제목은 40자까지 받는다", () => {
    const point = { title: "당일 출고", desc: "오후 2시 전 주문" };
    const ok = parseSettingsPatch({ branding: { ...DEFAULT_SETTINGS.branding, trustPoints: [point, { title: " 무료배송 ", desc: "" }] } });
    expect(ok.branding?.trustPoints).toEqual([point, { title: "무료배송", desc: "" }]);
    expect(() => parseSettingsPatch({ branding: { ...DEFAULT_SETTINGS.branding, trustPoints: Array(5).fill(point) } })).toThrow("4줄까지");
    expect(() => parseSettingsPatch({ branding: { ...DEFAULT_SETTINGS.branding, trustPoints: [{ title: "가".repeat(41), desc: "" }] } })).toThrow("40자까지");
  });
});

describe("theme 설정", () => {
  it("색이 아닌 값은 저장할 때 거절한다", () => {
    expect(() => parseSettingsPatch({ theme: { ...DEFAULT_THEME, brand: "red;}</style>" } })).toThrow("#000000 형식");
    expect(parseSettingsPatch({ theme: { ...DEFAULT_THEME, brand: "#ABC" } }).theme?.brand).toBe("#aabbcc");
  });

  it("DB 에 잘못된 값이 들어 있어도 구역만 기본값으로 돌아가고, CSS 로는 안전한 값만 나간다", () => {
    const stored = { theme: { ...DEFAULT_THEME, brand: "</style><script>" } };
    const { settings, broken } = resolveSettings(stored);
    expect(broken).toEqual(["theme"]);
    expect(settings.theme).toEqual(DEFAULT_THEME);
    // 검사를 거치지 않은 값이 그대로 와도 themeCss 가 한 번 더 거른다
    expect(themeCss(stored.theme)).toBe(themeCss(DEFAULT_THEME));
  });
});
