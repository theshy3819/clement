import sharp from "sharp";
import { LIST_ANIMATION_SUFFIX, LIST_ANIMATION_WIDTH, VARIANT_WIDTHS } from "../image";
import { composeGif, gifNeedsCompose } from "./gif-frames";

// 업로드 사진 변환 (이름 규칙은 src/lib/image.ts).
// - 정지 사진: 방향(EXIF) 바로잡고 메타데이터(촬영 위치 등)를 지운 뒤 WebP 로 1600·800·400 세 크기를 만든다.
// - 움직이는 사진(GIF·애니메이션 WebP): 큰 사진은 움직이는 WebP(가로 최대 1280)로, 800·400 은 첫 장면 정지 사진으로 만든다.
//   상점 설정(media.animatedMode)이 original 이면 큰 사진만 올린 파일 그대로 둔다(다시 압축하지 않아 화질은 원본과 같고 용량은 크다).
//   목록 카드용으로 가로 640 움직이는 WebP(-m640)도 하나 만든다. 목록은 정지 사진을 먼저 보여 주고 화면에 보이는 카드만 이걸로 바꾼다.
//   GIF 의 점묘(디더링)는 변환 전에 지운다 — 그대로 두면 고른 면이 자글자글해 보인다.
//   첫 장면은 꽉 찬 사진이고 다음 장면이 누끼(투명 배경)인 GIF 는 sharp 가 배경을 검정으로 굳히므로 장면을 직접 합친다 (gif-frames.ts).
// - 오래된 사이트 사진은 조금 깨진 경우가 많아 경고 수준 손상은 받아 준다(failOn: error).
// - WebP 는 가로·세로 16383px 까지만 되므로, 아주 긴 상세 이미지는 JPG(점진적)로 만든다.
// - 글자·도형 위주의 PNG(배너·안내 그림)는 손실 압축하면 글자 가장자리가 번지므로 near-lossless WebP 로 만든다.

const FULL_WIDTH = 1600;
// 흔한 원본 폭(가로 1000 안팎)은 줄이지 않고 그대로 쓴다. 다시 줄이면 그만큼 흐려진다
const ANIMATED_WIDTH = 1280;
const WEBP_MAX = 16383;
// 화질 설정. 용량이 조금 늘더라도 깨져 보이지 않는 쪽을 택한다.
// - smartSubsample: 색 정보를 줄일 때 경계를 살린다 (빨간 글자·로고 가장자리가 번지지 않게)
// - GIF 는 점묘(디더링) 때문에 압축이 잘 안 돼, 품질을 낮추면 얼룩이 크게 진다 (q75 에서 원본 대비 손실이 정지 사진의 10배쯤이었다)
const DEFAULT_STILL_QUALITY = 90;
const STILL_WEBP = { effort: 4, smartSubsample: true } as const;
const STILL_JPEG = { mozjpeg: true, progressive: true } as const;
// 글자가 든 PNG: 눈에 보이지 않는 만큼만 값을 다듬는 무손실 계열 (quality 가 다듬는 정도. 60 이면 원본과 구별되지 않는다)
const GRAPHIC_WEBP = { nearLossless: true, quality: 60, effort: 4 } as const;
const ANIMATED_WEBP = { quality: 90, effort: 4, loop: 0, smartSubsample: true } as const;
const LIST_ANIMATION_WEBP = { quality: 85, effort: 4, loop: 0, smartSubsample: true } as const;

/**
 * 펼친 화소 수 한도 (움직이는 사진은 모든 장면의 합). 이보다 큰 파일은 읽지 않고 거절한다 —
 * 작은 파일로 서버 메모리를 다 쓰게 만드는 압축 폭탄을 막는다. 가로 1600 상세 이미지라면 세로 16만 px 까지 받는다.
 */
export const LIMIT_INPUT_PIXELS = 268_402_689;
const READ = { failOn: "error", limitInputPixels: LIMIT_INPUT_PIXELS } as const;

export type ImageExt = "webp" | "jpg" | "gif";
const TYPES: Record<ImageExt, string> = { webp: "image/webp", jpg: "image/jpeg", gif: "image/gif" };

/** 파일마다 확장자가 다를 수 있다 (움직이는 GIF 를 원본 그대로 두면 큰 사진만 gif, 나머지는 webp) */
export type EncodedFile = { suffix: string; ext: ImageExt; body: Buffer; type: string };
/** ext 는 큰 사진(suffix "")의 확장자 */
export type EncodedImage = { flag: "s" | "a"; ext: ImageExt; files: EncodedFile[] };

export type EncodeOptions = {
  /** 움직이는 사진의 큰 사진: webp 움직이는 WebP 로 변환(기본) · original 올린 파일 그대로 */
  animated?: "webp" | "original";
  /** 정지 사진 품질 60~100 (기본 90) */
  stillQuality?: number;
};

const scaledHeight = (w: number, h: number, maxW: number) => (w > maxW ? Math.round((h * maxW) / w) : h);

/** 글자·도형 그림으로 보는 기준: 가장 많이 쓰인 색 GRAPHIC_TOP 가지가 화소의 GRAPHIC_SHARE 이상을 차지한다 */
const GRAPHIC_TOP = 16;
const GRAPHIC_SHARE = 0.9;
/** near-lossless 결과가 손실 압축의 이 배수 이하일 때만 near-lossless 를 쓴다 */
const GRAPHIC_MAX_RATIO = 1.5;

/**
 * 글자·도형 위주 그림인지. 배너·안내 그림은 바탕색과 글자색 몇 가지가 화면 대부분을 차지하고(가장자리의 중간색만 조금),
 * 사진은 흰 배경 위의 상품 사진이라도 상품 부분의 색이 화소마다 달라 몇 가지 색으로는 덮이지 않는다.
 * 표본은 색을 섞지 않고(최근접) 뽑아 원래 색 그대로 센다.
 */
async function looksGraphic(input: Buffer): Promise<boolean> {
  const { data } = await sharp(input, { pages: 1, ...READ })
    .resize({ width: 256, height: 256, fit: "inside", kernel: "nearest", withoutEnlargement: true })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const counts = new Map<number, number>();
  for (let i = 0; i < data.length; i += 4) {
    const c = data.readUInt32LE(i);
    counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  const top = [...counts.values()].sort((a, b) => b - a).slice(0, GRAPHIC_TOP);
  return top.reduce((a, b) => a + b, 0) >= (data.length / 4) * GRAPHIC_SHARE;
}

export async function encodeImage(input: Buffer, opts: EncodeOptions = {}): Promise<EncodedImage> {
  const quality = Math.min(100, Math.max(60, Math.round(opts.stillQuality ?? DEFAULT_STILL_QUALITY)));
  const meta = await sharp(input, { animated: true, ...READ }).metadata();
  const pages = meta.pages ?? 1;
  // 방향 정보가 90도 회전(5~8)이면 가로·세로가 바뀐다
  const swap = (meta.orientation ?? 1) >= 5;
  const width = (swap ? meta.height : meta.width) ?? 0;
  const frameHeight = (swap ? meta.width : (meta.pageHeight ?? meta.height)) ?? 0;
  if (!width || !frameHeight) throw new Error("이미지 크기를 읽지 못했습니다.");

  const animated = pages > 1 && scaledHeight(width, frameHeight, ANIMATED_WIDTH) <= WEBP_MAX;
  const fullW = animated ? ANIMATED_WIDTH : FULL_WIDTH;
  const ext: ImageExt = !animated && scaledHeight(width, frameHeight, FULL_WIDTH) > WEBP_MAX ? "jpg" : "webp";
  // 올린 파일을 그대로 둘 수 있는 것은 브라우저가 움직이는 사진으로 보여 주는 두 형식뿐이다
  const keepOriginal = animated && opts.animated === "original" && (meta.format === "gif" || meta.format === "webp");
  const fullExt: ImageExt = keepOriginal && meta.format === "gif" ? "gif" : ext;

  // 첫 장면만 읽는 정지 사진 파이프라인
  const still = (maxW: number, nearLossless = graphic) => {
    const s = sharp(input, { pages: 1, ...READ }).autoOrient().resize({ width: maxW, withoutEnlargement: true });
    if (ext === "jpg") return s.jpeg({ ...STILL_JPEG, quality });
    return s.webp(nearLossless ? GRAPHIC_WEBP : { ...STILL_WEBP, quality });
  };

  // 글자·도형 PNG 로 보이면 큰 사진을 두 방식으로 만들어 보고, near-lossless 가 손실 압축보다 많이 크지 않을 때만 쓴다.
  // (흰 배경 상품 사진처럼 색 몇 가지가 대부분이어도 사진 부분 때문에 몇 배로 커지는 그림은 손실 압축이 낫다)
  let graphic = false;
  let stillFull: Buffer | null = null;
  if (!animated && ext === "webp" && meta.format === "png" && (await looksGraphic(input).catch(() => false))) {
    const [lossy, near] = await Promise.all([still(FULL_WIDTH, false).toBuffer(), still(FULL_WIDTH, true).toBuffer()]);
    graphic = near.length <= lossy.length * GRAPHIC_MAX_RATIO;
    stillFull = graphic ? near : lossy;
  }

  // 배경이 검정으로 굳는 GIF 는 장면을 직접 합친 것으로 만든다 (못 합치면 원래대로 sharp 에 맡긴다)
  const composed = animated && gifNeedsCompose(input) ? composeGif(input) : null;
  const decoded = composed
    ? sharp(composed.data, { raw: { width: composed.width, height: composed.height * composed.count, channels: 4, pageHeight: composed.height }, animated: true })
    : sharp(input, { animated: true, ...READ });
  // GIF 는 256색이라 점을 흩뿌려(디더링) 색을 흉내 낸다. 이 점들이 벽·피부 같은 고른 면에서 자글자글하게 보이므로
  // 원래 크기에서 먼저 지운다(median). 크기를 줄인 뒤에 지우면 사진까지 뭉개지므로 따로 한 번 거친다.
  let moving = decoded;
  let delay = composed?.delays ?? null;
  // 장면이 아주 많은 큰 GIF 는 통째로 펼치면 메모리를 너무 쓰므로 건너뛴다 (펼친 크기 256MB 까지)
  if (animated && meta.format === "gif" && width * frameHeight * pages * 4 <= 256 * 1024 * 1024) {
    const { data, info } = await decoded.median(3).raw().toBuffer({ resolveWithObject: true });
    moving = sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels, pageHeight: Math.round(info.height / pages) }, animated: true });
    delay = delay ?? meta.delay ?? null;
  }
  const timing = delay ? { delay } : {};
  // 목록용 작은 움직이는 사진 (resize 전에 갈라 둔다)
  const small = animated
    ? moving.clone().resize({ width: LIST_ANIMATION_WIDTH, withoutEnlargement: true }).webp({ ...LIST_ANIMATION_WEBP, ...timing })
    : null;
  const full = keepOriginal
    ? Promise.resolve(input)
    : stillFull
      ? Promise.resolve(stillFull)
      : (animated ? moving.resize({ width: fullW, withoutEnlargement: true }).webp({ ...ANIMATED_WEBP, ...timing }) : still(fullW)).toBuffer();

  const [fullBody, smallBody, ...variantBodies] = await Promise.all([full, small?.toBuffer() ?? null, ...VARIANT_WIDTHS.map((w) => still(w).toBuffer())]);
  return {
    flag: animated ? "a" : "s",
    ext: fullExt,
    files: [
      { suffix: "", ext: fullExt, body: fullBody, type: TYPES[fullExt] },
      ...VARIANT_WIDTHS.map((w, i) => ({ suffix: `-w${w}`, ext, body: variantBodies[i], type: TYPES[ext] })),
      ...(smallBody ? [{ suffix: LIST_ANIMATION_SUFFIX, ext: "webp" as const, body: smallBody, type: TYPES.webp }] : []),
    ],
  };
}

/** 이미 저장해 둔 움직이는 큰 사진(<id>a.webp 또는 원본 그대로 둔 <id>a.gif)으로 목록용 작은 움직이는 사진을 만든다 (scripts/list-animations.ts) */
export function encodeListAnimation(animatedWebp: Buffer): Promise<Buffer> {
  return sharp(animatedWebp, { animated: true, ...READ }).resize({ width: LIST_ANIMATION_WIDTH, withoutEnlargement: true }).webp(LIST_ANIMATION_WEBP).toBuffer();
}
