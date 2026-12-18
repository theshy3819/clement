// 상품유형(배지). 목록은 쇼핑몰 설정(settings.badges)에 있고, 상품에는 배지 id 만 저장한다 (products.badges). 서버·클라이언트 공용.
import { DEFAULT_THEME, normalizeHex } from "@/lib/theme";

export { normalizeHex };

/** 배지 id (products.badges 에 저장되는 값) */
export type Badge = string;

/** 배지 하나: id · 관리자 화면 이름 · 상품 사진 위에 찍히는 글자 · 배경색 · 글자색 (#rrggbb) */
export type BadgeDef = { id: Badge; label: string; text: string; bg: string; fg: string };

/** id 는 영문·숫자·-·_ 20자까지 (CSS 선택자와 주소 값에 그대로 쓴다) */
export const BADGE_ID = /^[A-Za-z0-9_-]{1,20}$/;
export const BADGES_MAX = 12;
export const BADGE_TEXT_MAX = 20;

/** 처음 목록: 흰 바탕에 테마 brand 색 글자 */
export const defaultBadges = (brand: string = DEFAULT_THEME.brand): BadgeDef[] => [
  { id: "HIT", label: "히트", text: "HIT", bg: "#ffffff", fg: brand },
  { id: "MD", label: "추천", text: "MD CHOICE", bg: "#ffffff", fg: brand },
  { id: "NEW", label: "신상품", text: "NEW", bg: "#ffffff", fg: brand },
  { id: "BEST", label: "인기", text: "BEST", bg: "#ffffff", fg: brand },
  { id: "HOT", label: "할인", text: "HOT", bg: "#ffffff", fg: brand },
];
export const DEFAULT_BADGES: BadgeDef[] = defaultBadges();

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * 예전 모양({ 배지 id: { bg, fg } })으로 저장된 값을 목록으로 바꾼다. 처음 목록에 있는 배지는 색만 덮고,
 * 처음 목록에 없지만 id 로 쓸 수 있는 것은 id 를 이름으로 삼아 뒤에 붙인다. 목록이면 그대로 돌려준다.
 */
export function badgeListOf(stored: unknown, base: BadgeDef[] = DEFAULT_BADGES): unknown {
  if (!isRecord(stored)) return stored;
  const color = (v: unknown) => (isRecord(v) ? { ...(typeof v.bg === "string" ? { bg: v.bg } : {}), ...(typeof v.fg === "string" ? { fg: v.fg } : {}) } : {});
  const known = new Set(base.map((b) => b.id));
  const extra = Object.keys(stored).filter((id) => !known.has(id) && BADGE_ID.test(id));
  return [...base.map((b) => ({ ...b, ...color(stored[b.id]) })), ...extra.map((id) => ({ id, label: id, text: id, bg: "#ffffff", fg: DEFAULT_THEME.brand, ...color(stored[id]) }))].slice(0, BADGES_MAX);
}

/** 상품 사진 위 배지에 붙이는 속성. 색은 쇼핑몰 레이아웃이 깐 CSS(badgeColorCss)가 이 속성을 보고 입힌다 */
export const badgeAttr = (id: Badge) => ({ "data-badge": id });

const HEX = /^#[0-9a-f]{6}$/i;

/**
 * 배지 색 CSS. (shop)/layout.tsx 가 <style> 로 넣는다. id 와 색은 저장할 때 검사하지만 여기서도 한 번 더 거른다
 * (형식이 아닌 값은 내보내지 않는다 → 그 배지는 카드의 기본 색으로 보인다).
 */
export const badgeColorCss = (badges: BadgeDef[]) =>
  badges
    .filter((b) => BADGE_ID.test(b.id) && HEX.test(b.bg) && HEX.test(b.fg))
    .map((b) => `:root [data-badge="${b.id}"]{background:${b.bg};color:${b.fg}}`)
    .join("");

/** 목록에 있는 배지만, 목록 순서대로 (설정에서 지운 배지가 상품에 남아 있어도 화면에 나오지 않게) */
export function knownBadges(ids: readonly string[] | null | undefined, badges: BadgeDef[]): BadgeDef[] {
  if (!ids?.length) return [];
  const have = new Set(ids);
  return badges.filter((b) => have.has(b.id));
}
