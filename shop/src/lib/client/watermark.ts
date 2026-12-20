"use client";

// 상세페이지 빌더의 워터마크: 사진 위에 스티커(상점 이름·로고·관리자가 올린 PNG)를 놓고 사진에 합쳐 새 사진으로 올린다.
// 화면 위에 겹쳐 보이게만 하면 '이미지 저장' 으로 원본을 가져갈 수 있으므로, 사진 자체에 그려 넣는다.
// 위치·크기는 사진 크기에 대한 비율로 다룬다 (같은 배치를 크기가 다른 사진에도 그대로 쓸 수 있게).

import { STORAGE } from "@/lib/app-keys";

/** 사진 위에 놓인 스티커 하나. x·y = 스티커 가운데(사진 가로·세로에 대한 비율), w = 스티커 폭(사진 가로에 대한 비율), o = 불투명도 */
export type Mark = { key: string; x: number; y: number; w: number; o: number };
export type Placement = Omit<Mark, "key">;

/** 화면에 보여 주고 사진에 그려 넣을 스티커 그림 */
export type StickerImage = { key: string; name: string; url: string; source: CanvasImageSource; width: number; height: number };

/** font = 서체 (sans 상점 기본 글꼴 · serif 로고 글꼴), spacing = 자간 (글자 크기에 대한 비율) */
export type TextSticker = { key: string; name: string; text: string; font: "sans" | "serif"; weight: number; spacing: number; color: string; place: Placement };

/** 기본 스티커를 만드는 데 쓰는 상점 정보 (설정의 상점 이름·로고·대표색. GET /api/admin/detail-stickers 가 같이 준다) */
export type WatermarkBrand = {
  /** 글자 로고 문구 (없으면 상점 이름) */
  name: string;
  /** 올린 로고 이미지. "" 이면 글자 스티커만 만든다 */
  logoUrl: string;
  logoFont: "sans" | "serif";
  /** 대표색 (#rrggbb) */
  color: string;
};

/** 글자 수에 맞춘 스티커 폭 (사진 가로에 대한 비율). 한글·한자는 두 칸으로 센다 */
function textWidth(text: string, perChar: number) {
  const cells = [...text].reduce((n, ch) => n + (ch.charCodeAt(0) > 0x2e7f ? 2 : 1), 0);
  return Math.min(0.6, Math.max(0.16, cells * perChar));
}

/**
 * 기본 스티커 (상점 이름을 그려서 만든다). 크기·투명도·서체가 정해져 있어 누르기만 하면 된다.
 * 이름 스티커는 상점 기본 글꼴로 가늘게, 로고 스티커는 머리글 로고처럼 굵고 자간을 넓게 그린다.
 */
export function builtinStickers(brand: WatermarkBrand): TextSticker[] {
  const text = brand.name.replace(/\s+/g, " ").trim().slice(0, 40);
  if (!text) return [];
  const color = /^#[0-9a-f]{6}$/i.test(brand.color) ? brand.color : "#111111";
  const thin = { x: 0.5, y: 0.5, w: textWidth(text, 0.044) };
  const bold = { x: 0.5, y: 0.5, w: textWidth(text, 0.052) };
  return [
    { key: "name-white", name: "이름 흰색", text, font: "sans", weight: 400, spacing: 0.02, color: "#ffffff", place: { ...thin, o: 0.75 } },
    { key: "name-black", name: "이름 검정", text, font: "sans", weight: 400, spacing: 0.02, color: "#111111", place: { ...thin, o: 0.45 } },
    { key: "logo-white", name: "로고 글자 흰색", text, font: brand.logoFont, weight: 800, spacing: 0.14, color: "#ffffff", place: { ...bold, o: 0.8 } },
    { key: "logo-color", name: "로고 글자 대표색", text, font: brand.logoFont, weight: 800, spacing: 0.14, color, place: { ...bold, o: 0.85 } },
  ];
}

/** 올린 로고 이미지 스티커의 key 와 기본 배치 */
export const LOGO_STICKER_KEY = "logo-image";
const LOGO_PLACE: Placement = { x: 0.5, y: 0.5, w: 0.25, o: 0.8 };

/** 관리자가 올린 스티커의 기본 배치 */
export const UPLOADED_PLACE: Placement = { x: 0.5, y: 0.5, w: 0.25, o: 0.8 };

/** 글자를 이 크기(px)로 그려 둔다. 사진 폭 1600 의 절반 넘게 키워도 흐려지지 않을 만큼 */
const TEXT_PX = 320;
/** iOS Safari 캔버스 면적 한도(약 1,670만 px)보다 작게 */
const MAX_CANVAS_PIXELS = 16_000_000;

/** 화면에 적용된 테마 글꼴을 그대로 쓴다 (--font-sans 상점 기본 글꼴, --font-logo 로고 글꼴). 못 읽으면 흔한 글꼴로 */
function fontFamily(font: TextSticker["font"]) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(font === "serif" ? "--font-logo" : "--font-sans").trim();
  return v || (font === "serif" ? `Georgia, "Nanum Myeongjo", serif` : `"Pretendard", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif`);
}

/** 자간을 줄 수 있으면 준다 (letterSpacing 을 모르는 브라우저는 자간 없이 그린다) */
function setSpacing(ctx: CanvasRenderingContext2D, px: number) {
  if ("letterSpacing" in ctx) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${px}px`;
}

async function renderText(s: TextSticker): Promise<StickerImage> {
  const font = `${s.weight} ${TEXT_PX}px ${fontFamily(s.font)}`;
  const spacing = Math.round(TEXT_PX * s.spacing);
  try {
    await document.fonts.load(font, s.text);
  } catch {
    // 글꼴을 못 받으면 비슷한 기본 글꼴로 그린다
  }
  const probe = document.createElement("canvas").getContext("2d")!;
  probe.font = font;
  setSpacing(probe, spacing);
  const m = probe.measureText(s.text);
  // 글자 모양에 꼭 맞게 자르고 둘레에 조금 여유를 둔다
  const pad = Math.round(TEXT_PX * 0.06);
  const left = Math.ceil(m.actualBoundingBoxLeft);
  const width = Math.ceil(left + m.actualBoundingBoxRight) + pad * 2;
  const height = Math.ceil(m.actualBoundingBoxAscent + m.actualBoundingBoxDescent) + pad * 2;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  ctx.font = font;
  setSpacing(ctx, spacing);
  ctx.fillStyle = s.color;
  ctx.textBaseline = "alphabetic";
  ctx.fillText(s.text, pad + left, pad + Math.ceil(m.actualBoundingBoxAscent));
  return { key: s.key, name: s.name, url: canvas.toDataURL("image/png"), source: canvas, width, height };
}

export type BuiltinSticker = { image: StickerImage; place: Placement };

/** 기본 스티커 그림 만들기: 올린 로고 이미지가 있으면 맨 앞에, 이어서 상점 이름 글자 스티커 */
export async function renderBuiltinStickers(brand: WatermarkBrand): Promise<BuiltinSticker[]> {
  const out: BuiltinSticker[] = [];
  if (brand.logoUrl) {
    try {
      const bmp = await loadBitmap(brand.logoUrl);
      out.push({ image: { key: LOGO_STICKER_KEY, name: "로고 이미지", url: brand.logoUrl, source: bmp, width: bmp.width, height: bmp.height }, place: LOGO_PLACE });
    } catch {
      // 로고를 못 읽으면(다른 사이트 주소, 브라우저가 못 그리는 형식) 글자 스티커만 쓴다
    }
  }
  const texts = builtinStickers(brand);
  const images = await Promise.all(texts.map(renderText));
  images.forEach((image, i) => out.push({ image, place: texts[i].place }));
  return out;
}

/**
 * 사진을 캔버스에 그릴 수 있게 읽는다. 다른 사이트 사진은 그 사이트가 허락(CORS)해야 읽힌다.
 * 빌더가 같은 주소를 이미 CORS 없이 받아 두었을 수 있으므로 캐시를 쓰지 않고 다시 받는다.
 */
export async function loadBitmap(url: string): Promise<ImageBitmap> {
  let res: Response;
  try {
    res = await fetch(url, { mode: "cors", cache: "no-cache" });
  } catch {
    throw new Error("사진을 읽지 못했습니다. 다른 사이트에 있는 사진은 워터마크를 넣을 수 없으니 사진을 다시 올려 주세요.");
  }
  if (!res.ok) throw new Error(`사진을 읽지 못했습니다 (${res.status}).`);
  return createImageBitmap(await res.blob());
}

/** 올린 스티커 그림 읽기 */
export async function loadUploadedSticker(s: { id: number; name: string; src: string }): Promise<StickerImage> {
  const bmp = await loadBitmap(s.src);
  return { key: `up-${s.id}`, name: s.name, url: s.src, source: bmp, width: bmp.width, height: bmp.height };
}

/** 사진 + 스티커들 → 새 사진 파일 (WebP, 못 만들면 JPG) */
export async function composeWatermark(photo: ImageBitmap, marks: Mark[], stickers: Map<string, StickerImage>, name = "watermark"): Promise<File> {
  const W = photo.width;
  const H = photo.height;
  if (W * H > MAX_CANVAS_PIXELS) throw new Error("사진이 너무 커서 워터마크를 넣을 수 없습니다.");
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("이 브라우저에서는 워터마크를 넣을 수 없습니다.");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(photo, 0, 0);
  for (const m of marks) {
    const s = stickers.get(m.key);
    if (!s) continue;
    const w = m.w * W;
    const h = (w * s.height) / s.width;
    ctx.globalAlpha = m.o;
    ctx.drawImage(s.source, m.x * W - w / 2, m.y * H - h / 2, w, h);
  }
  ctx.globalAlpha = 1;
  const toBlob = (type: string) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.95));
  let blob = await toBlob("image/webp");
  // WebP 를 못 만드는 브라우저는 PNG 를 돌려준다 (크다) → JPG 로
  if (!blob || blob.type !== "image/webp") blob = await toBlob("image/jpeg");
  if (!blob) throw new Error("워터마크 사진을 만들지 못했습니다.");
  const ext = blob.type === "image/webp" ? "webp" : "jpg";
  return new File([blob], `${name}.${ext}`, { type: blob.type });
}

/** 사진 가장자리에서 띄우는 거리 (사진 폭에 대한 비율) */
const EDGE = 0.04;
export const PLACES = {
  center: "가운데",
  tl: "왼쪽 위",
  tr: "오른쪽 위",
  bl: "왼쪽 아래",
  br: "오른쪽 아래",
} as const;
export type PlaceKey = keyof typeof PLACES;

/** 정해진 자리로 옮긴 가운데 좌표. ratio = 사진 가로/세로, sRatio = 스티커 가로/세로 */
export function placeAt(p: PlaceKey, w: number, ratio: number, sRatio: number): { x: number; y: number } {
  if (p === "center") return { x: 0.5, y: 0.5 };
  const hFrac = (w / sRatio) * ratio; // 스티커 높이 (사진 세로에 대한 비율)
  const edgeY = EDGE * ratio;
  const x = p === "tl" || p === "bl" ? EDGE + w / 2 : 1 - EDGE - w / 2;
  const y = p === "tl" || p === "tr" ? edgeY + hFrac / 2 : 1 - edgeY - hFrac / 2;
  return { x, y };
}

const LAST_KEY = STORAGE.adminWatermarkLast;
/** 스티커마다 마지막으로 쓴 배치를 기억한다 (다음 사진에서 누르면 같은 자리·크기로) */
export function lastPlacement(key: string): Placement | null {
  try {
    const all = JSON.parse(localStorage.getItem(LAST_KEY) || "{}") as Record<string, Placement>;
    const p = all[key];
    return p && [p.x, p.y, p.w, p.o].every((n) => typeof n === "number" && Number.isFinite(n)) ? p : null;
  } catch {
    return null;
  }
}
export function rememberPlacement(m: Mark) {
  try {
    const all = JSON.parse(localStorage.getItem(LAST_KEY) || "{}") as Record<string, Placement>;
    all[m.key] = { x: m.x, y: m.y, w: m.w, o: m.o };
    localStorage.setItem(LAST_KEY, JSON.stringify(all));
  } catch {
    // 저장 공간이 없으면 기억하지 않는다
  }
}
