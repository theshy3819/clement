// 상세페이지 빌더의 블록 모델 (관리자 편집기·쇼핑몰 화면·서버 검증 공용, 의존성 없음).
//
// 블록 목록을 products.detail_layout(jsonb)에 저장하고, 쇼핑몰이 그릴 때 마크업
// (<div class="detail-doc"> 안에 cdb-* 클래스)을 만든다. HTML 을 저장하지 않으므로 정화가 필요 없다.

import type { CSSProperties } from "react";

/** 상세 본문 폭. 쇼핑몰 '상품 정보' 칸(max-w-[860px])과 같아야 편집기 화면과 실제 화면이 같다 */
export const DETAIL_WIDTH = 860;
/** 쇼핑몰·편집기에서 블록을 감싸는 래퍼 클래스 (detailCss 의 규칙이 이 아래에만 걸린다) */
export const DETAIL_WRAP_CLASS = "detail-doc";
/** 블록 최대 개수 */
export const DETAIL_MAX_BLOCKS = 400;
/** 여백 블록 최대 높이(px) */
export const DETAIL_SPACE_MAX = 400;
/** 글 한 칸 최대 글자 수 */
export const DETAIL_TEXT_MAX = 5000;

// 글꼴. key 는 저장된 블록(f)과 클래스(cdb-f-key)에 남으므로 바꾸지 않는다.
// 웹폰트는 모두 SIL OFL(무료 상업용)이고 쓰인 것만 불러온다 (detailFontLinks).
export const FONTS = {
  // 상점 테마 글꼴(--font-sans)을 먼저 쓰고, 없으면 프리텐다드
  gothic: { label: "고딕 (기본 글꼴)", css: "var(--font-sans,'Pretendard'),'Pretendard','Noto Sans KR','Malgun Gothic',sans-serif" },
  sair: { label: "둥근 고딕 (고운돋움)", css: "'Gowun Dodum','Pretendard',sans-serif" },
  ssur: { label: "둥근 제목 (주아)", css: "'Jua','Pretendard',sans-serif" },
  serif: { label: "명조 (나눔명조)", css: "'Nanum Myeongjo','Noto Serif KR','Batang',serif" },
  en: { label: "영문 (Poppins)", css: "'Poppins','Pretendard',sans-serif" },
  // 아이폰·맥에 들어 있는 글꼴. 웹폰트로는 배포할 수 없어서, 다른 기기에서는 프리텐다드로 보인다
  apple: { label: "시스템 고딕 (Apple)", css: "'Apple SD Gothic Neo','Pretendard','Malgun Gothic',sans-serif" },
} as const;
export type FontKey = keyof typeof FONTS;

type StyleDef = { label: string; f: FontKey; z: number; w: number; c: string; lh: number; ls: string; tt?: "uppercase" };

// 글 스타일 = 글꼴·크기·굵기·색 기본값. 칸을 만든 뒤 하나씩 바꿀 수 있다. 줄간격·자간·대문자는 늘 스타일을 따른다.
export const STYLES = {
  sair: { label: "둥근 고딕 제목", f: "sair", z: 50, w: 400, c: "222222", lh: 1.35, ls: "-0.01em" },
  sairb: { label: "둥근 고딕 본문", f: "sair", z: 22, w: 400, c: "333333", lh: 1.7, ls: "0" },
  ssur: { label: "둥근 굵은 제목", f: "ssur", z: 40, w: 400, c: "111111", lh: 1.35, ls: "-0.01em" },
  title: { label: "큰 제목", f: "gothic", z: 34, w: 800, c: "111111", lh: 1.35, ls: "-0.02em" },
  sub: { label: "중간 제목", f: "gothic", z: 24, w: 700, c: "222222", lh: 1.45, ls: "-0.01em" },
  body: { label: "고딕 본문", f: "gothic", z: 17, w: 400, c: "333333", lh: 1.85, ls: "0" },
  mtitle: { label: "명조 제목", f: "serif", z: 32, w: 800, c: "111111", lh: 1.4, ls: "0" },
  mbody: { label: "명조 본문", f: "serif", z: 18, w: 400, c: "333333", lh: 1.95, ls: "0" },
  point: { label: "강조 문구", f: "gothic", z: 20, w: 700, c: "b3261e", lh: 1.6, ls: "0" },
  en: { label: "ENGLISH POINT", f: "en", z: 14, w: 600, c: "111111", lh: 1.7, ls: "0.25em", tt: "uppercase" },
  small: { label: "작은 글씨", f: "gothic", z: 13, w: 400, c: "888888", lh: 1.75, ls: "0" },
  atitle: { label: "시스템 고딕 제목", f: "apple", z: 32, w: 700, c: "111111", lh: 1.4, ls: "-0.02em" },
  abody: { label: "시스템 고딕 본문", f: "apple", z: 17, w: 400, c: "333333", lh: 1.85, ls: "-0.01em" },
} as const satisfies Record<string, StyleDef>;
export type StyleKey = keyof typeof STYLES;

export const SIZES = [12, 13, 14, 15, 16, 17, 18, 20, 22, 24, 26, 28, 30, 32, 34, 36, 40, 45, 50, 55, 60, 70, 80, 100];
export const WEIGHTS: Record<number, string> = { 400: "보통", 600: "약간 굵게", 700: "굵게", 800: "아주 굵게" };
export const ALIGNS = { center: "가운데", left: "왼쪽", right: "오른쪽" } as const;
export type AlignKey = keyof typeof ALIGNS;
export const SPACES = [20, 50, 100, 150];

export const FONT_KEYS = Object.keys(FONTS) as [FontKey, ...FontKey[]];
export const STYLE_KEYS = Object.keys(STYLES) as [StyleKey, ...StyleKey[]];
export const ALIGN_KEYS = Object.keys(ALIGNS) as [AlignKey, ...AlignKey[]];

/** 사진 폭 (상세 폭에 대한 %). 100 이 아니면 양옆에 배경색이 보인다 */
export const IMG_WIDTHS = [100, 88, 76, 64, 50];
/** 사진 줄(여러 장 나란히)의 사진 비율과 한 줄 최대 장수 */
export const RATIOS = { "3/4": "세로 3:4", "1/1": "정사각", "2/3": "세로 2:3", "4/3": "가로 4:3" } as const;
export type RatioKey = keyof typeof RATIOS;
export const RATIO_KEYS = Object.keys(RATIOS) as [RatioKey, ...RatioKey[]];
export const IMGS_MAX = 4;
/** 목록 블록의 모양: 정보표(항목 | 내용) · 카드(2칸씩 놓이는 흰 상자) */
export const LIST_LOOKS = { table: "정보표", cards: "포인트 카드" } as const;
export type ListLook = keyof typeof LIST_LOOKS;
export const LIST_LOOK_KEYS = Object.keys(LIST_LOOKS) as [ListLook, ...ListLook[]];
export const LIST_MAX_ROWS = 20;
export const LIST_CELL_MAX = 200;
/** 사이즈표: 첫 칸(항목) + 사이즈 열 최대 10개, 줄 최대 20개 */
export const TBL_MAX_COLS = 11;
export const TBL_MAX_ROWS = 20;
export const TBL_CELL_MAX = 40;

/** 모든 블록에 줄 수 있는 배경색 (6자리 hex, 없으면 흰 바탕 그대로) */
type Bg = { bg?: string };
export type ImgBlock = { t: "img"; src: string; alt: string; wd?: number } & Bg;
/** bgm 은 배경 모양: 없으면 가로 전체 띠, 'box' 면 글자 둘레만 감싸는 상자 (배경색이 있을 때만 뜻이 있다) */
export type TxtBlock = { t: "txt"; s: StyleKey; f: FontKey; z: number; w: number; c: string; a: AlignKey; text: string; bgm?: "box" } & Bg;
export type SpaceBlock = { t: "space"; h: number } & Bg;
export type LineBlock = { t: "line" } & Bg;
/** 사진 줄: 사진 2~4장을 같은 비율로 잘라 나란히. 편집 중에는 src 가 빈 자리(아직 안 넣은 칸)가 있을 수 있다 */
export type ImgsBlock = { t: "imgs"; items: { src: string; alt: string }[]; r: RatioKey; wd?: number } & Bg;
/** 목록: [항목, 내용] 줄들. look 에 따라 정보표 또는 포인트 카드로 그린다. c 는 정보표 글자색 */
export type ListBlock = { t: "list"; look: ListLook; rows: [string, string][]; c?: string } & Bg;
/**
 * 사이즈표: head 는 맨 윗줄(첫 칸 '사이즈' + 사이즈 이름들), rows 는 [항목, 값…] 줄들. 모든 줄의 칸 수는 head 와 같다.
 * 값을 하나도 안 쓴 줄·열은 쇼핑몰에 나가지 않는다 (템플릿의 항목을 다 채우지 않아도 되게).
 */
export type TblBlock = { t: "tbl"; head: string[]; rows: string[][]; c?: string } & Bg;
export type DetailBlock = ImgBlock | TxtBlock | SpaceBlock | LineBlock | ImgsBlock | ListBlock | TblBlock;

const styleOf = (s: string): StyleDef => (STYLES as Record<string, StyleDef>)[s] ?? STYLES.body;

/** 그 스타일의 기본 글꼴·크기·굵기·색으로 채운 글 칸 */
export function styledText(s: StyleKey, base: { a?: AlignKey; text?: string } = {}): TxtBlock {
  const st = styleOf(s);
  return { t: "txt", s, f: st.f, z: st.z, w: st.w, c: st.c, a: base.a ?? "center", text: base.text ?? "" };
}

/** 글 칸 배경 모양 선택지 (배경색이 있을 때) */
export const BG_MODES = { full: "가로 전체", box: "글자 박스" } as const;

/** 글자 둘레만 색 상자로 감싸는 글 칸 (글 칸이면서 배경색이 있고 배경 모양이 '글자 박스') */
export const isBox = (b: DetailBlock): b is TxtBlock & { bg: string; bgm: "box" } => b.t === "txt" && !!b.bg && b.bgm === "box";

/** 글자 박스의 안쪽 여백 · 바깥 여백 (쇼핑몰·미니뷰·캔버스가 같은 값을 쓴다) */
export const BOX_PAD_IN = "10px 26px";
export const BOX_PAD_OUT = "14px 20px";

/**
 * 미니뷰에서 끌어 놓을 자리. mids 는 미니뷰 항목들의 세로 중간(화면 좌표), y 는 포인터.
 * y 가 어느 항목의 중간보다 위면 그 항목 앞(그 번호), 어느 항목보다도 아래면 맨 끝(항목 수).
 */
export function dropSlot(mids: readonly number[], y: number): number {
  const k = mids.findIndex((m) => y < m);
  return k < 0 ? mids.length : k;
}

/**
 * 미니뷰에서 끈 블록을 실제 블록 배열의 어디로 옮길지.
 * real 은 '미니뷰 순번 → 실제 블록 번호' 대응표 (미니뷰에는 빈 블록이 빠져 있다), ord 는 끈 항목의 순번,
 * slot 은 dropSlot 이 준 자리, total 은 실제 블록 수. 제자리면 null.
 * to 는 빼낸 뒤 배열에서의 번호 (뒤로 옮기면 빼낸 만큼 하나 줄어든다).
 */
export function miniMove(real: readonly number[], ord: number, slot: number, total: number): { from: number; to: number } | null {
  if (ord < 0 || ord >= real.length || slot === ord || slot === ord + 1) return null;
  const from = real[ord];
  const before = slot < real.length ? real[slot] : total;
  const to = before > from ? before - 1 : before;
  return to === from ? null : { from, to };
}

/** 블록 하나를 from 에서 to 로 옮긴 새 배열 (to 는 빼낸 뒤의 번호) */
export function moveBlock<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  const [b] = next.splice(from, 1);
  next.splice(to, 0, b);
  return next;
}

/** 글 칸의 글자 모양 (편집기 textarea 와 쇼핑몰 <p> 가 같이 쓴다) */
export function txtStyle(b: Pick<TxtBlock, "s" | "f" | "z" | "w" | "c">): CSSProperties {
  const st = styleOf(b.s);
  return {
    fontFamily: (FONTS[b.f] ?? FONTS[st.f]).css,
    fontSize: b.z || st.z,
    fontWeight: b.w || st.w,
    lineHeight: st.lh,
    letterSpacing: st.ls,
    ...(st.tt ? { textTransform: st.tt } : {}),
    color: `#${b.c || st.c}`,
  };
}

/** 스타일 버튼 아래 작은 설명 (예: 프리텐다드 · 34px · 굵게) */
export function styleNote(s: StyleKey) {
  const st = styleOf(s);
  return `${FONTS[st.f].label.replace(/ \(.*\)/, "")} · ${st.z}px${st.w >= 700 ? " · 굵게" : ""}${st.c === "b3261e" ? " · 빨강" : ""}`;
}

/** 사이즈표에서 값이 있는 줄·열만 남긴다 (줄마다 칸 수도 head 에 맞춘다). 남는 게 없으면 null */
export function trimTable(b: TblBlock): TblBlock | null {
  const n = b.head.length;
  const rows = b.rows.map((r) => b.head.map((_, i) => r[i] ?? "")).filter((r) => r.slice(1).some((v) => v.trim() !== ""));
  if (!rows.length) return null;
  const keep = b.head.map((_, i) => i === 0 || rows.some((r) => r[i].trim() !== ""));
  if (rows.length === b.rows.length && keep.every(Boolean) && b.rows.every((r) => r.length === n)) return b;
  return { ...b, head: b.head.filter((_, i) => keep[i]), rows: rows.map((r) => r.filter((_, i) => keep[i])) };
}

/** 목록에서 쇼핑몰에 나가는 줄. 정보표는 내용이 있는 줄만(항목만 있고 내용이 빈 줄은 뺀다), 카드는 제목·설명 중 하나라도 있으면 */
export const listRows = (b: ListBlock): [string, string][] => b.rows.filter(([k, v]) => v.trim() !== "" || (b.look === "cards" && k.trim() !== ""));

/** 쇼핑몰에 나가는 블록만: 빈 글 칸, 사진을 안 넣은 사진 줄 칸, 빈 목록 줄, 값이 없는 사이즈표 줄·열은 뺀다 */
export function visibleBlocks(blocks: DetailBlock[]): DetailBlock[] {
  const out: DetailBlock[] = [];
  for (const b of blocks) {
    if (b.t === "txt") {
      if (b.text.trim() !== "") out.push(b);
    } else if (b.t === "imgs") {
      const items = b.items.filter((x) => x.src);
      if (items.length) out.push(items.length === b.items.length ? b : { ...b, items });
    } else if (b.t === "list") {
      const rows = listRows(b);
      if (rows.length) out.push(rows.length === b.rows.length ? b : { ...b, rows });
    } else if (b.t === "tbl") {
      const t = trimTable(b);
      if (t) out.push(t);
    } else out.push(b);
  }
  return out;
}

/** 글·목록 블록의 글자만 이어 붙인 것 (검색엔진용 설명) */
export const detailText = (blocks: DetailBlock[]) =>
  blocks
    .map((b) => (b.t === "txt" ? b.text : b.t === "list" ? b.rows.map((r) => r.join(" ")).join(" ") : b.t === "tbl" ? [b.head, ...b.rows].map((r) => r.join(" ")).join(" ") : ""))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();

/** 블록에 들어 있는 사진 주소들 (사진 줄의 빈 칸은 뺀다) */
export const blockImages = (b: DetailBlock): string[] => (b.t === "img" ? [b.src] : b.t === "imgs" ? b.items.flatMap((x) => (x.src ? [x.src] : [])) : []);

/** 블록 목록에 든 사진 수 */
export const countDetailImages = (blocks: DetailBlock[]) => blocks.reduce((n, b) => n + blockImages(b).length, 0);

/**
 * cur 에 add 를 더 넣을 자리가 있는지 (편집기가 넣기 전에 확인한다. 서버 검증 validation.ts 와 같은 한도).
 * blocks = 블록 수 초과, images = 사진 수 초과. 사진이 없는 블록은 사진 한도와 상관없이 넣을 수 있다.
 */
export function detailRoom(cur: DetailBlock[], add: DetailBlock[], maxImages: number): "ok" | "blocks" | "images" {
  if (cur.length + add.length > DETAIL_MAX_BLOCKS) return "blocks";
  const more = countDetailImages(add);
  if (more > 0 && countDetailImages(cur) + more > maxImages) return "images";
  return "ok";
}

/** 템플릿에 들어 있는 견본 사진·측정 그림인지 (public/detail-templates). 상품 사진이 아니므로 상세 이미지 목록·워터마크 대상에서 뺀다 */
export const isTemplateAsset = (src: string) => src.startsWith("/detail-templates/");

/** 쇼핑몰에 나가지 않는 빈 블록인지 (빈 글 칸, 사진을 안 넣은 사진 줄, 값이 없는 표) */
export const isEmptyBlock = (b: DetailBlock) => visibleBlocks([b]).length === 0;

/** 블록에 쓰인 글꼴 (목록·사이즈표 블록은 고딕) */
export const blockFonts = (b: DetailBlock): FontKey[] => (b.t === "txt" ? [b.f] : b.t === "list" ? ["gothic", "en"] : b.t === "tbl" ? ["gothic"] : []);

const PRETENDARD_CSS = "https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/pretendard-dynamic-subset.css";

/** 쓰인 글꼴만 불러오는 스타일시트 주소들. fonts 를 안 주면 전부 (편집기) */
export function detailFontLinks(fonts: Iterable<FontKey> = FONT_KEYS): string[] {
  const used = new Set(fonts);
  const out: string[] = [];
  // 둥근 글꼴·영문 글꼴도 없는 글자는 프리텐다드로 받쳐 준다
  if (used.has("gothic") || used.has("sair") || used.has("ssur") || used.has("en") || used.has("apple")) out.push(PRETENDARD_CSS);
  const google = [
    used.has("sair") ? "family=Gowun+Dodum" : "",
    used.has("ssur") ? "family=Jua" : "",
    used.has("serif") ? "family=Nanum+Myeongjo:wght@400;700;800" : "",
    used.has("en") ? "family=Poppins:wght@400;600" : "",
  ].filter(Boolean);
  if (google.length) out.push(`https://fonts.googleapis.com/css2?${google.join("&")}&display=swap`);
  return out;
}

/**
 * 쇼핑몰 상품 페이지용 CSS: 한글 단어 단위 줄바꿈, 사진 사이 틈 없애기,
 * 그리고 화면이 상세 폭보다 좁으면 큰 글씨를 같은 비율로 줄이는 규칙(너무 작아지지는 않게).
 */
export function detailCss(blocks: DetailBlock[]): string {
  const sizes = [...new Set(blocks.flatMap((b) => (b.t === "txt" ? [b.z] : [])))].sort((a, b) => a - b);
  const W = `.${DETAIL_WRAP_CLASS}`;
  let css = "";
  css += `${W} .cdb-txt{word-break:keep-all;overflow-wrap:break-word}${W} .cdb-img img{display:block;max-width:100%;height:auto;margin:0 auto}`;
  css += `${W} .cdb-list{word-break:keep-all;overflow-wrap:break-word}`;
  // 사이즈표: 사이즈가 많아 화면보다 넓어지면 옆으로 밀어 보고, 항목 칸은 왼쪽에 붙어 있는다
  css += `${W} .cdb-tbl-in{overflow-x:auto;-webkit-overflow-scrolling:touch}${W} .cdb-tbl th:first-child{position:sticky;left:0;z-index:1}`;
  css += `@media (max-width:${DETAIL_WIDTH - 1}px){${W} .cdb-txt{padding-left:16px!important;padding-right:16px!important}`;
  // 좁은 화면: 목록 블록의 글씨·여백을 줄인다
  css += `${W} .cdb-list{padding-left:16px!important;padding-right:16px!important}${W} .cdb-list-k,${W} .cdb-list-v{font-size:13px!important}`;
  css += `${W} .cdb-tbl{padding-left:16px!important;padding-right:16px!important}${W} .cdb-tbl table{font-size:13px!important}${W} .cdb-tbl th,${W} .cdb-tbl td{padding:10px 6px!important}${W} .cdb-tbl thead th{min-width:46px!important}${W} .cdb-tbl thead th:first-child{min-width:76px!important}`;
  css += `${W} .cdb-card{padding:18px 10px!important}${W} .cdb-card-t{font-size:14px!important}${W} .cdb-card-d{font-size:12px!important}${W} .cdb-cards{gap:8px!important}`;
  for (const z of sizes) {
    const min = Math.max(Math.min(z, 14), Math.round(z * 0.5));
    if (min >= z) continue;
    css += `${W} .cdb-z-${z}{font-size:clamp(${min}px,${+((z / DETAIL_WIDTH) * 100).toFixed(3)}vw,${z}px)!important}`;
  }
  return css + "}";
}
