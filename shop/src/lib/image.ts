// 업로드 이미지 주소 규칙과 화면용 srcset 만들기 (서버·브라우저 공용, 의존성 없음).
//
// 업로드한 사진은 서버에서 한 번 변환해 여러 크기로 저장한다 (src/lib/server/image-encode.ts).
//   <id><f>.<ext>       원본 대신 쓰는 큰 사진 (정지 사진 가로 최대 1600, 움직이는 사진 가로 최대 1280)
//   <id><f>-w800.<ext>  가로 800 (정지)
//   <id><f>-w400.<ext>  가로 400 (정지)
//   <id>a-m640.webp     가로 640 (움직임, 움직이는 사진에만 있다. 목록 카드가 화면에 보일 때 쓴다. 예전 이름은 -m400)
//   <id> = <시각36진수>-<16hex>,  <f> = s(정지) | a(움직이는 사진: 큰 사진과 m640 만 움직이고 w800·w400 은 첫 장면 정지 사진)
//   <ext> = webp (아주 긴 상세 이미지처럼 WebP 크기 한도를 넘으면 jpg). 움직이는 GIF 를 원본 그대로 두면 큰 사진만 gif 이고 나머지는 webp
// DB 에는 큰 사진 주소만 저장하고, 나머지 크기는 이름 규칙으로 찾는다.
// 이 규칙이 아닌 예전 주소(변환 전 업로드, 외부 주소)는 그대로 쓴다.

/**
 * 업로드 한 장 최대 크기. Vercel 은 요청 하나를 4.5MB 까지만 받으므로 그보다 작게 둔다.
 * 정지 사진은 브라우저가 미리 줄여 보내므로(src/lib/client/upload.ts) 사실상 GIF 에만 걸린다.
 */
export const UPLOAD_MAX_BYTES = 4 * 1024 * 1024;

/**
 * 관리자가 올리는 사진 한 장 최대 크기. UPLOAD_MAX_BYTES 를 넘는 파일(대개 GIF)은 서버를 거치지 않고
 * 저장소로 바로 올린 뒤 서버가 받아서 변환한다 (src/lib/client/upload.ts, /api/admin/uploads/large).
 */
export const LARGE_UPLOAD_MAX_BYTES = 20 * 1024 * 1024;

export const VARIANT_WIDTHS = [400, 800] as const;
export type VariantWidth = (typeof VARIANT_WIDTHS)[number];

const OPT_RE = /^(.*?)([a-z0-9]+-[a-f0-9]{16})([sa])\.(webp|jpg|gif)$/;

function parse(url: string | null | undefined) {
  const m = url ? OPT_RE.exec(url) : null;
  return m ? { prefix: m[1], id: m[2], flag: m[3] as "s" | "a", ext: m[4] } : null;
}

/** 변환된(여러 크기가 있는) 업로드 이미지인지 */
export const isOptimizedImage = (url: string | null | undefined) => parse(url) !== null;

/** 움직이는 사진(GIF 등)인지. 목록에서는 정지 사진만 쓴다 */
export const isAnimatedImage = (url: string | null | undefined) => parse(url)?.flag === "a";

/** 지정 가로 크기 사진 주소. 변환되지 않은 주소면 그대로 */
export function imageVariant(url: string, width: VariantWidth): string {
  const p = parse(url);
  // 움직이는 GIF 를 원본 그대로 둔 경우(media.animatedMode = original) 큰 사진만 gif 이고 작은 정지 사진은 webp 다
  return p ? `${p.prefix}${p.id}${p.flag}-w${width}.${p.ext === "gif" ? "webp" : p.ext}` : url;
}

/** 목록용 작은 움직이는 사진의 가로 크기와 이름 꼬리 */
// 목록 카드는 PC 에서 가로 480px 까지, 휴대폰(3배 화면)에서 약 590px 까지 필요해 640 으로 둔다 (400 은 늘어나 흐렸다)
export const LIST_ANIMATION_WIDTH = 640;
export const LIST_ANIMATION_SUFFIX = "-m640";

/**
 * 목록용 작은 움직이는 사진 주소. 움직이는 사진이 아니면 null.
 * 이 기능 전에 올린 사진은 파일이 없을 수 있으므로(scripts/list-animations.ts 로 만든다) 쓰는 쪽에서 못 받으면 정지 사진을 그대로 둔다.
 */
export function listAnimationSrc(url: string | null | undefined): string | null {
  const p = parse(url);
  return p?.flag === "a" ? `${p.prefix}${p.id}a${LIST_ANIMATION_SUFFIX}.webp` : null;
}

/** 작은 미리보기(장바구니·관리자 목록·후기 썸네일)용: 가로 400 정지 사진 */
export const thumbSrc = (url: string) => imageVariant(url, 400);

/**
 * <img> 에 펼쳐 넣는 src/srcSet/sizes.
 * - sizes: 화면에서 차지하는 폭 (예: "(min-width: 1024px) 25vw, 50vw"). 브라우저가 이걸 보고 알맞은 크기를 고른다.
 * - animate: 움직이는 사진이면 움직이는 큰 사진을 그대로 보여준다 (상세 페이지·팝업). 기본은 정지 사진.
 */
export function imageSources(url: string, sizes: string, opts: { animate?: boolean } = {}) {
  const p = parse(url);
  if (!p) return { src: url };
  if (p.flag === "a") {
    if (opts.animate) return { src: url };
    return { src: imageVariant(url, 800), srcSet: `${imageVariant(url, 400)} 400w, ${imageVariant(url, 800)} 800w`, sizes };
  }
  return { src: imageVariant(url, 800), srcSet: `${imageVariant(url, 400)} 400w, ${imageVariant(url, 800)} 800w, ${url} 1600w`, sizes };
}

/** 상품 상세 이미지 최대 장수 (상세 이미지 목록과 빌더 블록 속 사진에 같이 쓴다) */
export const MAX_DETAIL_IMAGES = 150;
