// 상세페이지 빌더의 기본 템플릿 (패션 5종). 서버·클라이언트 공용, DB 를 쓰지 않는다.
// 빌더의 [템플릿] 탭에서 고르면 블록이 그대로 들어오고, 글은 눌러서 고치고 사진은 [바꾸기] 로 바꾼다.
// 사진은 개발용 목업 사진(scripts/mock, Codex 로 만든 것)을 줄여서 public/detail-templates 에 넣어 둔 것이다.
// 관리자가 직접 저장한 템플릿은 DB(detail_templates)에 있다 (lib/server/admin/detail-templates.ts).

import { styledText, type DetailBlock, type ImgBlock, type ImgsBlock, type ListBlock, type RatioKey, type SpaceBlock, type StyleKey, type TblBlock, type TxtBlock } from "./detail-layout";

export type DetailTemplate = {
  /** 기본 템플릿은 글자 id, 저장한 템플릿은 숫자 id */
  id: string;
  name: string;
  /** 목록에서 이름 아래 보이는 분류 (예: 의류 · 니트) */
  tag: string;
  blocks: DetailBlock[];
};

const photo = (key: string, kind: "main" | "alt" | "wear" | "detail" | "flat" | "review") => `/detail-templates/${key}-${kind}.webp`;

type Extra = { bg?: string };
const txt = (s: StyleKey, text: string, o: Partial<Omit<TxtBlock, "t" | "text">> = {}): TxtBlock => ({ ...styledText(s, { text }), ...o });
const img = (src: string, o: Extra & { wd?: number } = {}): ImgBlock => ({ t: "img", src, alt: "", ...o });
const row = (srcs: string[], r: RatioKey, o: Extra & { wd?: number } = {}): ImgsBlock => ({ t: "imgs", items: srcs.map((src) => ({ src, alt: "" })), r, ...o });
const sp = (h: number, bg?: string): SpaceBlock => ({ t: "space", h, ...(bg ? { bg } : {}) });
const table = (rows: [string, string][], o: Extra & { c?: string } = {}): ListBlock => ({ t: "list", look: "table", rows, ...o });
const cards = (rows: [string, string][], o: Extra = {}): ListBlock => ({ t: "list", look: "cards", rows, ...o });

const NOTICE = "모니터 환경에 따라 실제 색상과 다소 차이가 있을 수 있습니다.\n측정 방법에 따라 1~3cm 오차가 있을 수 있습니다.";

/* ---------- 1. 로맨틱 핑크 (니트 가디건) ---------- */
function romantic(): DetailBlock[] {
  const k = "p22";
  const pink = "f7dcd8";
  const rose = "c79a9a";
  return [
    sp(70, pink),
    txt("mtitle", "What is", { z: 50, w: 400, c: "7a4a4a", bg: pink }),
    txt("sub", "케이블 니트 가디건", { z: 22, c: "7a4a4a", bg: pink }),
    txt("body", "포근한 울 혼방 원사로 짠 케이블 니트 가디건입니다.\n도톰하지만 무겁지 않아 간절기부터 한겨울 이너까지\n오래 손이 가는 데일리 아이템이에요.", { z: 16, c: "6b5555", bg: pink }),
    sp(20, pink),
    row([photo(k, "wear"), photo(k, "flat")], "3/4", { wd: 88, bg: pink }),
    sp(70, pink),
    sp(70),
    txt("mtitle", "lovely knit", { z: 30, w: 400, c: "d98c8c" }),
    sp(20),
    img(photo(k, "main"), { wd: 64 }),
    sp(20),
    txt("en", "comment", { c: "7a4a4a" }),
    txt("body", "어깨선이 자연스럽게 떨어지는 여유 있는 핏으로\n셔츠나 티셔츠 위에 가볍게 걸치기 좋습니다.\n단추를 잠그면 단정한 니트 톱처럼 연출할 수 있어요.", { z: 16 }),
    sp(20),
    row([photo(k, "alt"), photo(k, "review"), photo(k, "detail")], "1/1", { wd: 88 }),
    sp(80),
    sp(60, rose),
    txt("mtitle", "Check Point", { z: 45, w: 400, c: "ffffff", bg: rose }),
    txt("small", "구매 전에 꼭 확인해 보세요", { c: "ffffff", bg: rose }),
    sp(20, rose),
    cards(
      [
        ["부드러운 촉감", "까슬거림 없이\n맨살에 닿아도 편안해요"],
        ["탄탄한 짜임", "늘어짐이 적은\n케이블 조직"],
        ["넉넉한 포켓", "손이 쏙 들어가는\n앞 포켓 2개"],
        ["사계절 레이어드", "간절기 아우터,\n겨울 이너로 활용"],
      ],
      { bg: rose },
    ),
    sp(70, rose),
    sp(80),
    img(photo(k, "wear"), { wd: 76 }),
    sp(50),
    img(photo(k, "flat"), { wd: 76 }),
    sp(50),
    txt("body", "세로 케이블 무늬가 몸을 길어 보이게 해 주고\n소매 끝 립 조직이 손목을 단정하게 잡아 줍니다.", { z: 16 }),
    sp(80),
    sp(60, pink),
    txt("mtitle", "Detail", { z: 45, w: 400, c: "7a4a4a", bg: pink }),
    txt("small", "소재와 디테일을 가까이에서 확인하세요", { c: "8d6f6f", bg: pink }),
    sp(20, pink),
    img(photo(k, "detail"), { wd: 76, bg: pink }),
    sp(30, pink),
    table(
      [
        ["소재", "울 50% · 아크릴 50%"],
        ["사이즈", "FREE (어깨 52 · 가슴 58 · 총장 64cm)"],
        ["색상", "아이보리"],
        ["세탁 방법", "드라이클리닝 권장"],
        ["제조국", "대한민국"],
      ],
      { c: "5c4444", bg: pink },
    ),
    sp(70, pink),
    sp(30),
    txt("small", NOTICE),
    sp(50),
  ];
}

/* ---------- 2. 모던 블랙 (롱 다운 코트) ---------- */
function modern(): DetailBlock[] {
  const k = "p20";
  const black = "111111";
  const gray = "f3f3f3";
  return [
    sp(80, black),
    txt("en", "Winter Essential", { c: "bdbdbd", bg: black }),
    txt("title", "롱 다운 코트", { z: 45, c: "ffffff", bg: black }),
    txt("body", "무릎 아래까지 덮는 기장으로\n한겨울 바람을 든든하게 막아 줍니다.", { c: "cfcfcf", bg: black }),
    sp(60, black),
    img(photo(k, "wear")),
    sp(90),
    txt("en", "Light & Warm"),
    txt("sub", "가볍게, 그러나 따뜻하게", { z: 28 }),
    txt("body", "구스 다운 충전재를 넉넉히 채워 보온성은 높이고\n초경량 원단으로 무게는 덜어 냈습니다.\n후드는 스트링으로 얼굴에 맞게 조절할 수 있어요."),
    sp(40),
    row([photo(k, "main"), photo(k, "alt")], "3/4", { wd: 88 }),
    sp(90),
    sp(70, gray),
    txt("en", "Check Point", { bg: gray }),
    txt("sub", "이런 점이 좋아요", { z: 28, bg: gray }),
    sp(20, gray),
    cards(
      [
        ["구스 다운 충전", "솜털 80 · 깃털 20\n프리미엄 충전재"],
        ["생활 방수", "눈·가벼운 비를 튕겨 내는\n발수 가공 원단"],
        ["2WAY 지퍼", "앉을 때 편한\n양방향 지퍼"],
        ["조절 후드", "스트링으로 조이는\n방풍 후드"],
      ],
      { bg: gray },
    ),
    sp(80, gray),
    img(photo(k, "detail")),
    sp(70, black),
    txt("en", "Product Info", { c: "bdbdbd", bg: black }),
    sp(20, black),
    table(
      [
        ["겉감", "나일론 100%"],
        ["충전재", "거위 솜털 80% · 깃털 20%"],
        ["사이즈", "M · L · XL"],
        ["색상", "블랙"],
        ["세탁 방법", "중성세제 단독 손세탁"],
      ],
      { c: "f0f0f0", bg: black },
    ),
    sp(80, black),
    sp(80),
    img(photo(k, "flat"), { wd: 76 }),
    sp(40),
    txt("small", NOTICE),
    sp(60),
  ];
}

/* ---------- 3. 내추럴 베이지 (레더 토트백) ---------- */
function natural(): DetailBlock[] {
  const k = "p01";
  const beige = "f3ece2";
  const brown = "6b5544";
  return [
    sp(80, beige),
    txt("en", "Daily Tote", { c: "a08a74", bg: beige }),
    txt("mtitle", "소프트 레더 토트백", { z: 40, c: brown, bg: beige }),
    txt("mbody", "부드러운 소가죽으로 만든 데일리 토트백입니다.\n노트북과 텀블러가 함께 들어가는 넉넉한 수납,\n어깨에 편하게 걸리는 얇은 끈을 달았습니다.", { z: 17, c: brown, bg: beige }),
    sp(30, beige),
    img(photo(k, "main"), { wd: 76, bg: beige }),
    sp(80, beige),
    sp(90),
    txt("mtitle", "매일 들기 좋은 가방", { z: 28 }),
    txt("mbody", "각이 잡히지 않은 자연스러운 실루엣이라\n캐주얼에도, 출근 룩에도 편하게 어울립니다."),
    sp(30),
    img(photo(k, "wear")),
    sp(50),
    row([photo(k, "alt"), photo(k, "flat")], "3/4", { wd: 88 }),
    sp(90),
    sp(70, beige),
    txt("en", "Point", { c: "a08a74", bg: beige }),
    txt("mtitle", "꼼꼼하게 만들었습니다", { z: 28, c: brown, bg: beige }),
    sp(20, beige),
    cards(
      [
        ["풀그레인 소가죽", "쓸수록 깊어지는\n자연스러운 질감"],
        ["넉넉한 수납", "13인치 노트북과\n텀블러까지"],
        ["편안한 어깨끈", "어깨에 걸기 좋은\n길이와 폭"],
        ["탄탄한 마감", "촘촘한 스티치와\n깔끔한 단면 처리"],
      ],
      { bg: beige },
    ),
    sp(80, beige),
    img(photo(k, "detail")),
    sp(70),
    txt("en", "Information", { c: "a08a74" }),
    sp(10),
    table([
      ["소재", "소가죽 (겉감) · 면 (안감)"],
      ["크기", "가로 34 × 세로 28 × 폭 12cm"],
      ["손잡이 높이", "24cm"],
      ["색상", "토프"],
      ["관리 방법", "물에 젖으면 마른 천으로 닦아 그늘에서 말려 주세요"],
    ]),
    sp(60),
    img(photo(k, "review"), { wd: 64 }),
    sp(30),
    txt("small", NOTICE),
    sp(60),
  ];
}

/* ---------- 4. 클린 블루 (레더 스니커즈, 산돌고딕) ---------- */
function clean(): DetailBlock[] {
  const k = "p07";
  const sky = "e8eef4";
  const navy = "24364d";
  return [
    sp(80, sky),
    txt("en", "Everyday Sneakers", { c: "6d8299", bg: sky }),
    txt("atitle", "데일리 레더 스니커즈", { z: 40, c: navy, bg: sky }),
    txt("abody", "어떤 옷에도 잘 어울리는 깔끔한 화이트 스니커즈.\n부드러운 가죽과 쿠션 인솔로 하루 종일 편안합니다.", { c: "4a5d73", bg: sky }),
    sp(30, sky),
    img(photo(k, "main"), { wd: 76, bg: sky }),
    sp(80, sky),
    img(photo(k, "wear")),
    sp(90),
    txt("atitle", "하루 종일 가볍게", { z: 28, c: navy }),
    txt("abody", "발볼이 여유 있는 라스트를 사용해 오래 걸어도 편하고\n가벼운 고무 밑창이 걸음마다 충격을 덜어 줍니다."),
    sp(30),
    row([photo(k, "alt"), photo(k, "flat"), photo(k, "review")], "1/1", { wd: 88 }),
    sp(90),
    sp(70, navy),
    txt("en", "Check Point", { c: "9fb3c8", bg: navy }),
    txt("atitle", "신어 보면 알 수 있어요", { z: 28, c: "ffffff", bg: navy }),
    sp(20, navy),
    cards(
      [
        ["천연 소가죽", "부드럽게 길드는\n매끈한 가죽 갑피"],
        ["쿠션 인솔", "발바닥을 받쳐 주는\n메모리폼 깔창"],
        ["가벼운 밑창", "미끄럼을 줄인\n경량 러버솔"],
        ["깔끔한 마감", "어디에나 어울리는\n미니멀 디자인"],
      ],
      { bg: navy },
    ),
    sp(80, navy),
    img(photo(k, "detail")),
    sp(70, sky),
    txt("en", "Size & Info", { c: "6d8299", bg: sky }),
    sp(10, sky),
    table(
      [
        ["소재", "소가죽 (갑피) · 합성고무 (밑창)"],
        ["사이즈", "250 ~ 285mm (5mm 단위)"],
        ["굽 높이", "3cm"],
        ["사이즈 팁", "정사이즈를 권합니다. 발볼이 넓으면 한 치수 크게"],
        ["관리 방법", "오염은 마른 천이나 가죽 전용 클리너로 닦아 주세요"],
      ],
      { c: navy, bg: sky },
    ),
    sp(70, sky),
    sp(30),
    txt("small", NOTICE),
    sp(60),
  ];
}

/* ---------- 5. 클래식 브라운 (스웨이드 첼시 부츠, 써라운드) ---------- */
function classic(): DetailBlock[] {
  const k = "p10";
  const brown = "4b382b";
  const cream = "f5efe6";
  const camel = "c8a27c";
  return [
    sp(90, brown),
    txt("en", "Autumn Classic", { c: camel, bg: brown }),
    txt("sair", "스웨이드 첼시 부츠", { z: 45, c: "f5efe6", bg: brown }),
    txt("sairb", "계절이 바뀔 때마다 꺼내 신는 클래식 부츠.\n부드러운 스웨이드와 탄탄한 굽이 오래 함께합니다.", { z: 18, c: "dccfc0", bg: brown }),
    sp(70, brown),
    img(photo(k, "wear")),
    sp(80, cream),
    txt("sair", "오래 신을수록 멋스럽게", { z: 30, c: brown, bg: cream }),
    txt("sairb", "발목을 편하게 감싸는 사이드 밴딩으로 신고 벗기 쉽고\n슬랙스, 데님 어디에나 자연스럽게 어울립니다.", { z: 18, c: "5f4a3b", bg: cream }),
    sp(30, cream),
    row([photo(k, "main"), photo(k, "alt")], "1/1", { wd: 88, bg: cream }),
    sp(80, cream),
    sp(80),
    txt("en", "Check Point", { c: "9a7b5b" }),
    sp(10),
    cards(
      [
        ["프리미엄 스웨이드", "결이 고운\n부드러운 촉감"],
        ["사이드 밴딩", "신고 벗기 편한\n탄탄한 밴드"],
        ["스택 힐", "안정감 있는\n3.5cm 굽"],
        ["풀탭", "뒤축을 잡아 주는\n손잡이 고리"],
      ],
      { bg: cream },
    ),
    sp(80),
    img(photo(k, "detail")),
    sp(50),
    img(photo(k, "flat"), { wd: 76 }),
    sp(80),
    sp(70, brown),
    txt("en", "Information", { c: camel, bg: brown }),
    sp(10, brown),
    table(
      [
        ["소재", "소가죽 스웨이드 (갑피) · 가죽 (안감)"],
        ["사이즈", "250 ~ 285mm (5mm 단위)"],
        ["굽 높이", "3.5cm"],
        ["색상", "토프 브라운"],
        ["관리 방법", "스웨이드 전용 브러시로 결을 따라 쓸어 주세요"],
      ],
      { c: "f5efe6", bg: brown },
    ),
    sp(80, brown),
    sp(30),
    txt("small", NOTICE),
    sp(60),
  ];
}

/* ---------- 실측 사이즈 (분류별) ---------- */
// 상세페이지 템플릿과 달리 지금 상세의 맨 아래에 '추가'된다.
// 사이즈표·정보표는 값을 쓴 줄만 쇼핑몰에 나가므로, 해당 없는 항목은 비워 두면 된다.
// 측정 그림은 scripts/size-diagrams.py 로 만든 SVG (public/detail-templates/size-*.svg).

type SizeDef = {
  id: string;
  name: string;
  tag: string;
  /** 사이즈표 맨 윗줄: 첫 칸 + 사이즈 이름들 */
  head: string[];
  /** 사이즈표 항목 (측정 위치) */
  rows: string[];
  /** 아래 정보표 항목 */
  info: string[];
  notes: string[];
};

const NOTE_MEASURE = "실측 사이즈는 재는 방법과 위치, 소재에 따라 1~3cm 차이가 날 수 있습니다.";
const NOTE_COLOR = "모니터 환경과 보는 각도에 따라 실제 색상과 다르게 보일 수 있습니다.";
const WEAR_NOTES = [NOTE_MEASURE, NOTE_COLOR, "아이보리·화이트처럼 밝은 색상은 비침이 있을 수 있습니다.", "사이즈는 옷을 펼쳐 놓고 잰 단면(cm) 기준입니다."];
const WEAR_INFO = ["소재", "색상", "사이즈", "두께감", "비침", "신축성", "안감", "세탁 방법", "제조국"];
const GOODS_NOTES = [NOTE_MEASURE, NOTE_COLOR];

const SIZE_DEFS: SizeDef[] = [
  { id: "top", name: "상의", tag: "티셔츠 · 니트 · 셔츠", head: ["사이즈", "FREE"], rows: ["총장", "어깨단면", "가슴단면", "소매길이", "암홀단면", "밑단단면"], info: WEAR_INFO, notes: WEAR_NOTES },
  { id: "outer", name: "아우터", tag: "자켓 · 코트 · 점퍼", head: ["사이즈", "FREE"], rows: ["총장", "어깨단면", "가슴단면", "소매길이", "암홀단면", "밑단단면"], info: WEAR_INFO, notes: WEAR_NOTES },
  { id: "pants", name: "바지", tag: "팬츠 · 데님 · 슬랙스", head: ["사이즈", "S", "M", "L"], rows: ["총장", "허리단면", "힙단면", "밑위길이", "허벅지단면", "밑단단면"], info: WEAR_INFO, notes: WEAR_NOTES },
  { id: "skirt", name: "스커트", tag: "미니 · 미디 · 롱", head: ["사이즈", "S", "M", "L"], rows: ["총장", "허리단면", "힙단면", "밑단단면"], info: WEAR_INFO, notes: WEAR_NOTES },
  { id: "dress", name: "원피스", tag: "원피스 · 점프수트", head: ["사이즈", "FREE"], rows: ["총장", "어깨단면", "가슴단면", "허리단면", "소매길이", "밑단단면"], info: WEAR_INFO, notes: WEAR_NOTES },
  { id: "bag", name: "가방", tag: "토트 · 숄더 · 크로스", head: ["항목", "치수 (cm)"], rows: ["가로", "세로", "폭", "손잡이 높이", "끈 길이"], info: ["소재", "색상", "무게", "내부 구성", "구성품", "제조국"], notes: GOODS_NOTES },
  {
    id: "shoes",
    name: "신발",
    tag: "스니커즈 · 부츠 · 로퍼",
    head: ["사이즈", "230", "240", "250", "260", "270"],
    rows: ["발길이", "발볼 너비", "굽 높이", "총 높이"],
    info: ["소재", "색상", "사이즈 팁", "제조국"],
    notes: [NOTE_MEASURE, NOTE_COLOR, "발볼이 넓거나 발등이 높으면 한 치수 크게 고르시는 것을 권합니다."],
  },
  {
    id: "watch",
    name: "시계",
    tag: "손목시계",
    head: ["항목", "치수 (mm)"],
    rows: ["케이스 지름", "케이스 두께", "밴드 폭", "전체 길이", "손목 둘레"],
    info: ["무브먼트", "케이스 소재", "밴드 소재", "유리", "방수", "구성품", "제조국"],
    notes: ["치수는 재는 방법에 따라 1~2mm 차이가 날 수 있습니다.", NOTE_COLOR],
  },
  { id: "wallet", name: "지갑", tag: "반지갑 · 카드지갑 · 장지갑", head: ["항목", "치수 (cm)"], rows: ["가로", "세로", "두께"], info: ["소재", "색상", "수납", "구성품", "제조국"], notes: GOODS_NOTES },
  { id: "belt", name: "벨트", tag: "벨트", head: ["항목", "치수 (cm)"], rows: ["전체 길이", "폭", "버클 ~ 가운데 구멍", "버클 크기"], info: ["소재", "색상", "구성품", "제조국"], notes: GOODS_NOTES },
  { id: "hat", name: "모자", tag: "볼캡 · 버킷햇 · 비니", head: ["사이즈", "FREE"], rows: ["머리 둘레", "깊이", "챙 길이"], info: ["소재", "색상", "사이즈 조절", "제조국"], notes: GOODS_NOTES },
];

function sizeBlocks(d: SizeDef): DetailBlock[] {
  const tbl: TblBlock = { t: "tbl", head: d.head, rows: d.rows.map((label) => [label, ...d.head.slice(1).map(() => "")]) };
  return [
    sp(50),
    txt("en", "Size Info"),
    txt("sub", "실측 사이즈"),
    tbl,
    sp(20),
    { t: "img", src: `/detail-templates/size-${d.id}.svg`, alt: `${d.name} 실측 사이즈 측정 위치`, wd: 76 },
    sp(20),
    table(d.info.map((k): [string, string] => [k, ""])),
    txt("small", d.notes.join("\n"), { a: "left" }),
    sp(50),
  ];
}

/** 분류별 실측 사이즈 묶음 (빌더의 템플릿 탭 > 실측 사이즈) */
export const SIZE_DETAIL_TEMPLATES: DetailTemplate[] = SIZE_DEFS.map((d) => ({ id: `size-${d.id}`, name: `${d.name} 실측 사이즈`, tag: d.tag, blocks: sizeBlocks(d) }));

/** 사이즈 안내 틀 id 목록. 쇼핑몰 설정의 상품 종류(productKinds[].sizeGuide)가 이 가운데 하나를 고른다 */
export const SIZE_GUIDE_IDS: string[] = SIZE_DETAIL_TEMPLATES.map((t) => t.id);
/** 설정 화면에서 고르는 사이즈 안내 틀 (id · 이름) */
export const SIZE_GUIDE_OPTIONS: { id: string; name: string }[] = SIZE_DEFS.map((d) => ({ id: `size-${d.id}`, name: d.name }));

/** 기본 템플릿 목록 (빌더의 템플릿 탭 순서) */
export const BUILTIN_DETAIL_TEMPLATES: DetailTemplate[] = [
  { id: "romantic", name: "로맨틱 핑크", tag: "의류 · 니트", blocks: romantic() },
  { id: "modern", name: "모던 블랙", tag: "의류 · 아우터", blocks: modern() },
  { id: "natural", name: "내추럴 베이지", tag: "가방 · 토트백", blocks: natural() },
  { id: "clean", name: "클린 블루", tag: "신발 · 스니커즈", blocks: clean() },
  { id: "classic", name: "클래식 브라운", tag: "신발 · 부츠", blocks: classic() },
];
