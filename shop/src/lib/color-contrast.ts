// 색 대비 계산 (WCAG 2.x). 서버·클라이언트 공용. 색은 #rrggbb.

const channel = (v: number) => {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

/** 상대 휘도 0(검정)~1(흰색). 색이 아니면 null */
export function luminance(hex: string): number | null {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  if (!m) return null;
  const [r, g, b] = [m[1], m[2], m[3]].map((h) => channel(parseInt(h, 16)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** 두 색의 대비 1~21. 색이 아니면 null */
export function contrastRatio(a: string, b: string): number | null {
  const la = luminance(a);
  const lb = luminance(b);
  if (la === null || lb === null) return null;
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

/** 본문 글자 기준 (4.5:1) */
export const READABLE_CONTRAST = 4.5;

/** 흰 글자를 올려도 읽히는 배경색인지 (버튼·배지) */
export const readableOnWhiteText = (bg: string) => (contrastRatio(bg, "#ffffff") ?? 0) >= READABLE_CONTRAST;

const parse = (hex: string): [number, number, number] | null => {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : null;
};

/** 두 색을 섞는다. t = 0 이면 a, 1 이면 b. 색이 아니면 a 그대로 */
export function mixHex(a: string, b: string, t: number): string {
  const ca = parse(a);
  const cb = parse(b);
  if (!ca || !cb) return a;
  const k = Math.min(1, Math.max(0, t));
  return `#${ca.map((v, i) => Math.round(v + (cb[i] - v) * k).toString(16).padStart(2, "0")).join("")}`;
}

/** 대표 색 하나에서 연한 색(강조 상자 바탕)과 밝은 색(어두운 바탕 위 강조)을 만든다 */
export const brandTones = (brand: string) => ({ brandSoft: mixHex(brand, "#ffffff", 0.9), brandBright: mixHex(brand, "#ffffff", 0.45) });
