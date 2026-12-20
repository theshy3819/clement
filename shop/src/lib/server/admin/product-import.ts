// 상품 엑셀 일괄 등록.
// 1) 양식 내려받기: 현재 분류 목록이 들어간 .xlsx
// 2) 미리보기: 엑셀(.xlsx) 또는 CSV(UTF-8·CP949)를 읽어 상품별로 묶고 오류·경고와 필요한 사진 파일 이름을 돌려준다 (저장하지 않음)
// 3) 등록: 브라우저가 사진을 먼저 하나씩 올리고(/api/admin/uploads) 받은 주소를 파일 이름과 짝지어 보내면,
//    엑셀을 다시 읽고 검사한 뒤 한 트랜잭션으로 모두 등록한다. 하나라도 틀리면 아무것도 등록하지 않는다.
//    상품코드가 이미 있는 줄은 새로 만들지 않고 그 상품을 수정한다.
import { inArray } from "drizzle-orm";
import { LARGE_UPLOAD_MAX_BYTES, MAX_DETAIL_IMAGES } from "@/lib/image";
import { cleanKeywords, KEYWORD_COUNT_MAX, keywordsProblem } from "@/lib/product-keywords";
import { videoEmbed } from "@/lib/video";
import { db, schema } from "@/lib/db";
import { invalidateCatalog } from "../catalog";
import { AppError, badRequest } from "../errors";
import { isUploadedImageUrl } from "../uploads";
import { readXlsx, writeXlsx } from "../xlsx";
import { audit, type Admin } from "./auth";
import { listAdminCategories } from "./categories";
import { decodeCsv, parseCsv } from "./order-files";
import { cleanNotice, NOTICE_KEYS } from "@/lib/product-notice";
import { josa } from "@/lib/josa";
import { getSettings } from "../settings";
import { applyProductUpdate, insertProduct, rethrowCodeTaken } from "./products";
import { productInput, type ProductInput } from "./validation";

const { products } = schema;

export const IMPORT_MAX_PRODUCTS = 500;
// 서버리스 호스팅의 요청 크기 한도(보통 4.5MB)보다 작게
export const IMPORT_MAX_BYTES = 4 * 1024 * 1024;

// 상품 종류·배지 목록은 쇼핑몰 설정(productKinds · badges)에서 읽는다 (parse 안)
// Y/N 으로 적어도 된다 (Y=진열·판매, N=진열 안 함)
const STATUSES = {
  판매중: "active", 판매: "active", 진열: "active", y: "active", active: "active",
  숨김: "hidden", 진열안함: "hidden", 미진열: "hidden", n: "hidden", hidden: "hidden",
  품절: "soldout", 일시품절: "soldout", soldout: "soldout",
} as const;
// 옵션 한도: 6단, 조합 3,000줄
const MAX_OPTIONS = 3000;
const MAX_OPTION_LEVELS = 6;

/** 엑셀 열. key 는 코드에서 쓰는 이름, label 은 머리줄 글자 (* 는 필수) */
const COLUMNS = [
  { key: "name", label: "상품명*", width: 28, help: "같은 상품의 옵션은 바로 아랫줄에 적고 상품명 칸은 비워 둡니다." },
  {
    key: "code",
    label: "상품코드",
    width: 14,
    help: "자체 상품코드 (선택, 영문·숫자 권장, 40자까지). 이미 있는 코드면 그 상품을 이 줄 내용으로 수정합니다. 비우면 늘 새 상품으로 등록됩니다.",
  },
  { key: "brand", label: "브랜드", width: 14, help: "브랜드 이름 (선택, 60자까지). 브랜드 모아보기에 쓰입니다. 수정할 때 비우면 지금 값을 그대로 둡니다." },
  { key: "category", label: "분류*", width: 18, help: "기본 분류. '분류 목록' 시트의 이름을 그대로 적습니다. 예: 대분류 이름 또는 대분류>소분류" },
  {
    key: "extraCategories",
    label: "추가분류",
    width: 22,
    help: "이 상품을 함께 보여 줄 다른 분류 (선택). | 나 쉼표로 여러 개. 예: 기획전|신상품. 수정할 때 비우면 지금 추가 분류를 그대로 둡니다.",
  },
  { key: "kind", label: "상품종류", width: 11, help: "쇼핑몰 설정의 상품 종류 이름 (선택). 새 상품은 비우면 첫 번째 종류, 수정할 때 비우면 지금 종류 그대로. 종류에 따라 상품정보제공고시 항목이 달라집니다." },
  { key: "price", label: "정가*", width: 11, help: "숫자만. 예: 59000" },
  { key: "salePrice", label: "할인가", width: 11, help: "할인 판매가. 정가보다 낮아야 합니다. 할인이 없으면 비웁니다." },
  { key: "status", label: "상태", width: 9, help: "판매중·숨김·품절 (Y=판매중, N=숨김 도 됨). 비우면 판매중. 오픈 전에 미리 넣는다면 '숨김'을 권합니다." },
  { key: "badges", label: "뱃지", width: 14, help: "쇼핑몰 설정의 배지 이름이나 id 를 쉼표나 | 로 여러 개 (예: NEW|BEST). 수정할 때 비우면 지금 뱃지를 그대로 둡니다." },
  { key: "sort", label: "진열순서", width: 9, help: "숫자가 작을수록 앞에 보입니다 (선택). 새 상품은 비우면 0, 수정할 때 비우면 지금 순서 그대로." },
  { key: "image", label: "대표사진", width: 18, help: "사진 파일 이름. 예: tote-black.jpg (확장자까지)" },
  { key: "images", label: "추가사진", width: 26, help: "상품 사진을 더 보여 줄 때. 파일 이름을 쉼표나 | 로 (대표사진 포함 최대 10장)" },
  { key: "detailImages", label: "상세사진", width: 26, help: `상세페이지 본문 이미지. 위에서 아래 순서대로 파일 이름을 쉼표나 | 로 (최대 ${MAX_DETAIL_IMAGES}장). 적으면 이 사진들이 상세가 되고, 상세페이지 빌더로 만든 내용은 비워집니다.` },
  { key: "description", label: "상품설명", width: 30, help: "짧은 소개 글 (선택)" },
  { key: "videoUrl", label: "동영상", width: 26, help: "유튜브·비메오·인스타그램 영상 주소 (선택, https://). 상세 설명 위에 들어갑니다. 수정할 때 비우면 지금 값을 그대로 둡니다." },
  {
    key: "brandKeywords",
    label: "브랜드검색어",
    width: 20,
    help: `브랜드를 달리 부르는 말 (선택). 쉼표나 | 로 여러 개, ${KEYWORD_COUNT_MAX}개까지. 쇼핑몰 화면에는 보이지 않고 검색에만 쓰입니다. 실제로 판매하는 브랜드의 다른 표기만 넣으세요. 수정할 때 비우면 지금 값을 그대로 둡니다.`,
  },
  { key: "keywords", label: "검색어", width: 24, help: `상품명에 없는 말로도 검색되게 할 검색어 (선택). 쉼표나 | 로 여러 개, ${KEYWORD_COUNT_MAX}개까지. 쇼핑몰 화면에는 보이지 않고 검색에만 쓰입니다. 수정할 때 비우면 지금 값을 그대로 둡니다.` },
  {
    key: "option",
    label: "옵션명",
    width: 22,
    help: "비우면 옵션 없음('기본'). 한 칸에 여러 개: 블랙|베이지. 옵션명을 붙인 조합(6단까지): 색상{블랙|베이지}//사이즈{S|M} → 색상·사이즈 2단 옵션 4줄 (블랙 / S, 블랙 / M, 베이지 / S, 베이지 / M). 옵션 항목은 40자까지, 따옴표·<> 는 안 됩니다.",
  },
  { key: "stock", label: "재고*", width: 8, help: "숫자만. 비우면 0. 옵션명 칸에 옵션이 여러 개면 하나만 적으면 모두 같은 재고, 10|5|0 처럼 옵션 순서대로 따로 적어도 됩니다." },
  { key: "priceDelta", label: "옵션추가금", width: 11, help: "이 옵션만 더 받거나 깎을 금액. 예: 5000, -3000. 비우면 0. 재고처럼 | 로 옵션마다 따로 적을 수 있습니다." },
  { key: "sku", label: "관리코드", width: 14, help: "옵션별 내부 관리용 품번 (선택). 옵션명 칸에 옵션이 여러 개면 | 로 옵션 수만큼 적습니다." },
  {
    key: "notifyQty",
    label: "통보수량",
    width: 9,
    help: "재고가 이 수 이하면 '재고 부족'으로 표시 (선택). 재고처럼 하나 또는 | 로 옵션마다. 비우면 새 옵션은 3, 수정할 때는 지금 값.",
  },
  // 상품정보제공고시 (선택). 비우면 쇼핑몰에 '상세페이지 참조'로 보인다
  // 상품 종류의 고시 틀에 있는 항목만 쇼핑몰에 보인다 (lib/product-notice.ts). 해당 없는 칸은 비워 둔다
  { key: "n_model", label: "고시-품명", width: 16, help: "상품정보제공고시: 품명 및 모델명 (제품명)" },
  { key: "n_material", label: "고시-소재", width: 16, help: "상품정보제공고시: 소재·재질" },
  { key: "n_color", label: "고시-색상", width: 12, help: "상품정보제공고시: 색상" },
  { key: "n_size", label: "고시-치수", width: 16, help: "상품정보제공고시: 치수·크기. 예: 가로 30 × 세로 25 × 폭 12cm" },
  { key: "n_capacity", label: "고시-용량", width: 14, help: "상품정보제공고시: 용량·중량·수량·구성. 예: 500g × 2개" },
  { key: "n_ingredients", label: "고시-성분", width: 20, help: "상품정보제공고시: 원재료명 및 함량 · 성분" },
  { key: "n_expiry", label: "고시-기한", width: 14, help: "상품정보제공고시: 제조연월일 · 소비기한 · 사용기한" },
  { key: "n_cert", label: "고시-인증", width: 16, help: "상품정보제공고시: 법에 의한 인증·허가 사항" },
  { key: "n_manufacturer", label: "고시-제조자", width: 14, help: "상품정보제공고시: 제조자(수입자)" },
  { key: "n_origin", label: "고시-제조국", width: 10, help: "상품정보제공고시: 제조국(원산지). 예: 대한민국" },
  { key: "n_care", label: "고시-취급주의", width: 20, help: "상품정보제공고시: 취급·보관 시 주의사항" },
  { key: "n_madeAt", label: "고시-제조연월", width: 11, help: "상품정보제공고시: 제조연월. 예: 2026-11" },
  { key: "n_warranty", label: "고시-품질보증", width: 16, help: "상품정보제공고시: 품질보증기준. 비우면 '관련 법 및 소비자분쟁해결기준에 따름'" },
  { key: "n_asContact", label: "고시-AS", width: 16, help: "상품정보제공고시: A/S 책임자와 전화번호. 비우면 쇼핑몰 상호·전화번호" },
] as const satisfies readonly { key: string; label: string; width: number; help: string }[];
type ColKey = (typeof COLUMNS)[number]["key"];

const norm = (s: string) => s.replace(/[\s*]/g, "").toLowerCase();

// ---------------------------------------------------------------- 양식

export async function importTemplate(): Promise<Buffer> {
  const tree = await listAdminCategories();
  const cats = tree.flatMap((c) => [
    [c.name, c.id, c.visible ? "" : "숨김"],
    ...c.children.map((s) => [`${c.name}>${s.name}`, s.id, s.visible ? "" : "숨김"]),
  ]);
  return writeXlsx([
    { name: "상품", header: true, rows: [COLUMNS.map((c) => c.label)], widths: COLUMNS.map((c) => c.width) },
    {
      name: "작성 방법",
      widths: [16, 90],
      rows: [
        ["상품 엑셀 일괄 등록", ""],
        ["", "1. '상품' 시트에 상품을 적습니다. 첫 줄(머리줄)은 지우거나 바꾸지 마세요."],
        ["", "2. 옵션은 두 가지 방법 중 편한 쪽으로 적습니다. (섞어 써도 됩니다)"],
        ["", "   ㄱ) 한 줄에 옵션 하나: 첫 줄에 상품 정보와 첫 옵션을 적고, 바로 아랫줄부터 상품명을 비운 채 옵션명·재고만 적습니다."],
        ["", "   ㄴ) 한 칸에 모두: 옵션명 칸에 블랙|베이지 처럼 | 로 나열하거나, 색상{블랙|베이지}//사이즈{S|M} 처럼 옵션명{항목|항목} 을 // 로 이어 적으면"],
        ["", "       상품 수정 화면과 같은 여러 단계 옵션(색상·사이즈, 6단까지)이 되고 모든 조합(블랙 / S …)이 만들어집니다. 한 상품의 옵션 줄은 모두 같은 옵션명을 써야 합니다."],
        ["", "       이때 재고·옵션추가금·통보수량은 하나만 적으면 모든 옵션에 같게, 10|5|0|3 처럼 옵션 순서대로 적으면 따로 들어갑니다. (조합 순서: 블랙 / S, 블랙 / M, 베이지 / S, 베이지 / M)"],
        ["", "       추가옵션(쇼핑백처럼 따로 파는 항목)과 기간 할인은 엑셀로 넣지 않습니다. 상품 수정 화면에서 넣으며, 엑셀로 수정해도 그대로 남습니다."],
        ["", "3. 사진은 파일 이름(확장자 포함)으로 적고, 관리자 화면에서 엑셀과 함께 사진 파일들을 선택해 올립니다. https:// 로 시작하는 주소도 됩니다."],
        ["", "4. 분류는 미리 '분류 관리'에서 만들어 두어야 합니다. 이름은 '분류 목록' 시트를 참고하세요."],
        ["", "5. 올리면 먼저 미리보기로 오류를 보여 주고, 오류가 없을 때만 한 번에 등록합니다. 하나라도 틀리면 아무것도 등록되지 않습니다."],
        ["", `6. 한 번에 ${IMPORT_MAX_PRODUCTS}개 상품까지, 상품당 옵션 ${MAX_OPTIONS}개까지 올릴 수 있습니다. 사진은 한 장에 ${Math.round(LARGE_UPLOAD_MAX_BYTES / 1024 / 1024)}MB 이하(JPG·PNG·WEBP·GIF).`],
        ["", "7. 이 양식(.xlsx) 그대로 올려도 되고, 'CSV UTF-8' 또는 'CSV(쉼표로 분리)'로 저장한 파일도 됩니다. 옛 형식(.xls)은 안 됩니다."],
        ["", "8. 사진·뱃지처럼 여러 개를 적는 칸은 쉼표(,)나 | 로 나눕니다."],
        ["", "9. 상품코드를 적어 두면, 나중에 같은 코드로 다시 올렸을 때 새로 만들지 않고 그 상품을 고칩니다. (가격·재고·옵션 일괄 수정)"],
        ["", "   수정할 때 재고는 엑셀 값으로 바뀌고, 엑셀에서 빠진 옵션은 미노출이 됩니다. 사진·고시·추가분류·뱃지·진열순서·통보수량·브랜드·동영상·검색어 칸을 비우면 지금 값을 그대로 둡니다."],
        ["", "   화면에서 지운 옵션을 엑셀에 다시 적으면 그 옵션이 되살아납니다. 휴지통에 있는 상품의 상품코드는 쓸 수 없습니다 (먼저 복구하거나 완전히 삭제)."],
        ["", "   배경색·공통 상단/하단 이미지 사용 여부처럼 엑셀에 없는 설정도 그대로 둡니다."],
        ["", "10. '고시-' 로 시작하는 칸은 상품정보제공고시(법정 표시 정보)입니다. 상세 이미지에 이미 넣었다면 비워도 됩니다."],
        ["", ""],
        ["열", "설명"],
        ...COLUMNS.map((c) => [c.label, c.help]),
        ["", ""],
        ["예시", "상품명 | 분류 | 상품종류 | 정가 | 할인가 | 상태 | 뱃지 | 대표사진 | 추가사진 | 상세사진 | 상품설명 | 옵션명 | 재고"],
        ["", "데일리 머그 | 주방>컵 | 일반 | 12000 | 9900 | 숨김 | NEW | mug-1.jpg | mug-2.jpg, mug-3.jpg | mug-detail.jpg | 매일 쓰기 좋은 머그 | 화이트 | 10"],
        ["", "(상품명 비움) | | | | | | | | | | | 베이지 | 5"],
        ["", ""],
        ["예시 (한 칸에)", "린넨 셔츠 한 줄에 → 옵션명 칸: 색상{화이트|블루}//사이즈{S|M|L}   재고 칸: 5|5|3|5|5|3"],
        ["", "→ 옵션명 '색상'·'사이즈' 2단, 화이트 / S(5), 화이트 / M(5), 화이트 / L(3), 블루 / S(5), 블루 / M(5), 블루 / L(3) 6줄이 만들어집니다."],
      ],
    },
    { name: "분류 목록", header: true, widths: [30, 22, 8], rows: [["분류에 적을 이름", "주소용 이름(이것도 됨)", "상태"], ...cats] },
  ]);
}

// ---------------------------------------------------------------- 읽기·검사

export type ImportIssue = { row: number; message: string };
export type ImportPreviewItem = {
  row: number;
  /** 상품코드가 이미 있는 상품이면 update */
  action: "create" | "update";
  code: string | null;
  name: string;
  categoryLabel: string;
  price: number;
  salePrice: number | null;
  status: "active" | "hidden" | "soldout";
  /** 옵션명 (여러 단계면 색상·사이즈 …). 비면 '옵션' 1단 또는 옵션 없음 */
  optionSubjects: string[];
  options: { name: string; stock: number; priceDelta: number }[];
  imageCount: number;
};
/** 수정할 때 엑셀 칸이 비어 지금 값을 그대로 둘 항목 */
type KeepFlags = { badges: boolean; sort: boolean; kind: boolean };
type Parsed = {
  items: { row: number; updateId: number | null; input: ProductInput; keep: KeepFlags; imageRefs: { field: "imageUrl" | "images" | "detailImages"; refs: string[] }[] }[];
  preview: ImportPreviewItem[];
  errors: ImportIssue[];
  warnings: ImportIssue[];
  /** 엑셀에 적힌 사진 파일 이름 (소문자, 중복 없음) */
  files: string[];
};

/** 사진 칸: 쉼표·줄바꿈으로 나눈 파일 이름 또는 https 주소 */
const splitRefs = (v: string) =>
  v
    .split(/[,|\n;]/)
    .map((s) => s.trim())
    .filter(Boolean);
const isUrl = (s: string) => /^https:\/\//i.test(s);
/** 파일 이름 비교용: 경로를 떼고 소문자로 */
export const fileKey = (s: string) => (s.split(/[\\/]/).pop() ?? s).trim().normalize("NFC").toLowerCase();

function toInt(v: string, allowNegative = false): number | null {
  const s = v.replace(/[,\s원₩]/g, "");
  if (!s) return null;
  if (!(allowNegative ? /^[-+]?\d+(\.0+)?$/ : /^\+?\d+(\.0+)?$/).test(s)) return NaN;
  return Math.trunc(Number(s));
}

/** .xlsx 는 '상품' 시트(없으면 첫 시트), 그 밖에는 CSV 로 읽는다. 줄 번호가 엑셀과 같도록 빈 줄도 남긴다 */
function readRows(buf: Buffer): string[][] {
  if (buf[0] === 0x50 && buf[1] === 0x4b) {
    const sheets = readXlsx(buf);
    const sheet = sheets.find((s) => s.name === "상품") ?? sheets[0];
    if (!sheet) throw badRequest("엑셀에 시트가 없습니다.");
    return sheet.rows;
  }
  if (buf[0] === 0xd0 && buf[1] === 0xcf) throw badRequest("옛 엑셀 형식(.xls)은 읽지 못합니다. '.xlsx' 또는 'CSV UTF-8'로 다시 저장해 주세요.");
  const rows = parseCsv(decodeCsv(buf), { keepBlank: true });
  if (rows.length > 10_000) throw badRequest("10,000줄까지 올릴 수 있습니다. 나눠서 올려 주세요.");
  return rows;
}

/**
 * 옵션명 칸 → 옵션 조합들.
 * - '' → 옵션 없음 ([['기본']], subjects null)
 * - '블랙' → [[블랙]], '블랙|베이지' → [[블랙], [베이지]] (옵션명 없음: 저장할 때 '옵션' 1단 또는 지금 상품의 옵션에 맞춘다)
 * - '색상{블랙|베이지}//사이즈{S|M}' → subjects [색상, 사이즈], [[블랙,S], [블랙,M], [베이지,S], [베이지,M]]
 *   (마지막 옵션부터 돌아가는 순서)
 */
export function expandOptions(v: string): { subjects: string[] | null; combos: string[][]; error?: string } {
  const fail = (error: string) => ({ subjects: null, combos: [], error });
  if (!v.trim()) return { subjects: null, combos: [["기본"]] };
  if (!/[|{}]|\/\//.test(v)) return { subjects: null, combos: [[v.trim()]] };
  const parts = v.split("//").map((p) => p.trim());
  const named = parts.map((p) => p.match(/^([^{}]*)\{([^{}]*)\}$/));
  if (named.some(Boolean) && !named.every((m) => m && m[1].trim())) {
    return fail(`옵션명 '${v.trim()}' 은(는) 색상{블랙|베이지}//사이즈{S|M} 처럼 모든 단계에 옵션명과 {항목} 을 적어 주세요.`);
  }
  if (!named.some(Boolean) && /[{}]/.test(v)) return fail(`옵션명 '${v.trim()}' 의 괄호를 확인해 주세요. 예: 색상{블랙|베이지}//사이즈{S|M}`);
  if (!named.some(Boolean) && parts.length > 1) return fail(`옵션명 '${v.trim()}': 여러 단계 옵션은 색상{블랙|베이지}//사이즈{S|M} 처럼 옵션명을 붙여 적어 주세요.`);
  if (parts.length > MAX_OPTION_LEVELS) return fail(`옵션은 ${MAX_OPTION_LEVELS}단계까지 만들 수 있습니다.`);
  const subjects = named[0] ? named.map((m) => m![1].trim()) : null;
  if (subjects && new Set(subjects).size !== subjects.length) return fail(`옵션명 '${v.trim()}' 에 같은 옵션명이 두 번 있습니다.`);
  const groups: string[][] = [];
  for (const [i, part] of parts.entries()) {
    const values = (named[i] ? named[i]![2] : part).split("|").map((s) => s.trim()).filter(Boolean);
    if (!values.length) return fail(`옵션명 '${part}' 에 옵션 항목이 없습니다.`);
    if (new Set(values).size !== values.length) return fail(`옵션명 '${part}' 에 같은 항목이 두 번 있습니다.`);
    groups.push(values);
  }
  const count = groups.reduce((n, g) => n * g.length, 1);
  if (count > MAX_OPTIONS) return fail(`옵션 조합이 ${count.toLocaleString()}개입니다. 상품당 ${MAX_OPTIONS.toLocaleString()}개까지 넣을 수 있습니다.`);
  const combos = groups.reduce<string[][]>((acc, g) => acc.flatMap((a) => g.map((x) => [...a, x])), [[]]);
  return { subjects, combos };
}

/** 재고·추가금·관리코드·통보수량 칸: 하나면 모든 옵션에 같게, | 로 옵션 수만큼이면 하나씩. 아니면 null */
function spread(v: string, n: number): string[] | null {
  const parts = v.includes("|") ? v.split("|").map((s) => s.trim()) : [v];
  if (parts.length === n) return parts;
  return parts.length === 1 ? Array(n).fill(parts[0]) : null;
}

async function parse(buf: Buffer): Promise<Parsed> {
  if (buf.length > IMPORT_MAX_BYTES) throw badRequest("엑셀 파일은 4MB 이하만 올릴 수 있습니다.");
  const sheet = { rows: readRows(buf) };

  // 머리줄: '상품명' 이 있는 첫 줄. 열 순서가 바뀌어도 이름으로 찾는다
  const headerAt = sheet.rows.findIndex((r) => r.some((c) => norm(c) === "상품명"));
  if (headerAt < 0) throw badRequest("'상품명' 머리줄을 찾지 못했습니다. 관리자 화면에서 받은 양식을 써 주세요.");
  const header = sheet.rows[headerAt].map(norm);
  const colOf = Object.fromEntries(COLUMNS.map((c) => [c.key, header.indexOf(norm(c.label))])) as Record<ColKey, number>;
  for (const c of COLUMNS) if (c.label.endsWith("*") && colOf[c.key] < 0) throw badRequest(`'${c.label.replace("*", "")}' 열이 없습니다. 관리자 화면에서 받은 양식을 써 주세요.`);

  const tree = await listAdminCategories();
  const { productKinds: kinds, badges: badgeDefs } = await getSettings();
  const catById = new Map<string, { id: string; label: string; top: string }>();
  const catByName = new Map<string, { id: string; label: string; top: string }[]>();
  const addName = (k: string, v: { id: string; label: string; top: string }) => catByName.set(norm(k), [...(catByName.get(norm(k)) ?? []), v]);
  for (const c of tree) {
    const top = { id: c.id, label: c.name, top: c.id };
    catById.set(c.id, top);
    addName(c.name, top);
    for (const s of c.children) {
      const sub = { id: s.id, label: `${c.name}>${s.name}`, top: c.id };
      catById.set(s.id, sub);
      addName(s.name, sub);
      addName(`${c.name}>${s.name}`, sub);
    }
  }

  /** 분류 칸 글자 → 분류. 없거나 이름이 겹치면 오류 문구 */
  const findCategory = (text: string): { cat?: { id: string; label: string; top: string }; error?: string } => {
    const byId = catById.get(text);
    if (byId) return { cat: byId };
    const found = catByName.get(norm(text)) ?? [];
    if (found.length > 1) return { error: `분류 '${text}' ${josa(text, "이/가")} 여러 곳에 있습니다. '대분류>소분류' 로 적어 주세요.` };
    if (!found.length) return { error: `분류 '${text}' ${josa(text, "이/가")} 없습니다. '분류 관리'에서 먼저 만들거나 '분류 목록' 시트의 이름을 써 주세요.` };
    return { cat: found[0] };
  };

  const errors: ImportIssue[] = [];
  const warnings: ImportIssue[] = [];
  type Draft = { row: number; cells: Record<ColKey, string>; options: { row: number; cells: Record<ColKey, string> }[] };
  const drafts: Draft[] = [];

  for (let i = headerAt + 1; i < sheet.rows.length; i++) {
    const r = sheet.rows[i] ?? [];
    const cells = Object.fromEntries(COLUMNS.map((c) => [c.key, colOf[c.key] >= 0 ? (r[colOf[c.key]] ?? "").trim() : ""])) as Record<ColKey, string>;
    if (!Object.values(cells).some(Boolean)) continue;
    const row = i + 1;
    const last = drafts.at(-1);
    // 상품명이 비었거나, 바로 위와 같은 이름이고 분류가 비었으면 그 상품의 옵션 줄
    if (!cells.name || (last && cells.name === last.cells.name && !cells.category)) {
      if (!last) errors.push({ row, message: "상품명이 없습니다. 옵션 줄은 상품 줄 바로 아래에 적어 주세요." });
      else last.options.push({ row, cells });
      continue;
    }
    drafts.push({ row, cells, options: [{ row, cells }] });
  }
  if (!drafts.length && !errors.length) throw badRequest("등록할 상품이 없습니다. '상품' 시트 둘째 줄부터 적어 주세요.");
  if (drafts.length > IMPORT_MAX_PRODUCTS) throw badRequest(`한 번에 ${IMPORT_MAX_PRODUCTS}개 상품까지 올릴 수 있습니다. 나눠서 올려 주세요. (지금 ${drafts.length}개)`);

  const everything = await db.select({ id: products.id, name: products.name, code: products.code, deletedAt: products.deletedAt }).from(products);
  // 휴지통에 든 상품은 엑셀로 고치지 않는다. 다만 상품코드는 겹칠 수 없어 따로 알려 준다
  const all = everything.filter((p) => !p.deletedAt);
  const trashedCodes = new Set(everything.filter((p) => p.deletedAt && p.code).map((p) => p.code!));
  const existing = new Set(all.map((p) => p.name));
  const byCode = new Map(all.filter((p) => p.code).map((p) => [p.code!, p]));
  const seen = new Map<string, number>();
  const seenCode = new Map<string, number>();
  const items: Parsed["items"] = [];
  const preview: ImportPreviewItem[] = [];
  const files = new Set<string>();

  for (const d of drafts) {
    const c = d.cells;
    const err = (message: string, row = d.row) => errors.push({ row, message });
    const before = errors.length;

    // 상품코드
    const code = c.code || null;
    const target = code ? byCode.get(code) : undefined;
    if (code && !/^[^\s,|]{1,40}$/.test(code)) err("상품코드는 40자까지, 띄어쓰기·쉼표·| 없이 적어 주세요.");
    if (code && seenCode.has(code)) err(`상품코드 '${code}' ${josa(code, "이/가")} ${seenCode.get(code)}번째 줄에도 있습니다. 한 파일에 한 번만 적어 주세요.`);
    if (code) seenCode.set(code, d.row);
    if (code && trashedCodes.has(code)) err(`상품코드 '${code}' ${josa(code, "은/는")} 휴지통에 있는 상품이 쓰고 있습니다. 휴지통에서 복구하거나 완전히 삭제한 뒤 다시 올려 주세요.`);

    // 분류
    const main = c.category ? findCategory(c.category) : {};
    const cat = main.cat;
    if (!c.category) err("분류를 적어 주세요.");
    else if (main.error) err(main.error);
    // 추가분류: 비우면 undefined (새 상품은 없음, 수정은 지금 그대로)
    let extraCategoryIds: string[] | undefined;
    if (c.extraCategories) {
      extraCategoryIds = [];
      for (const t of c.extraCategories.split(/[|,\n]/).map((x) => x.trim()).filter(Boolean)) {
        const r = findCategory(t);
        if (r.error) err(`추가분류: ${r.error}`);
        else if (r.cat!.id !== cat?.id && !extraCategoryIds.includes(r.cat!.id)) extraCategoryIds.push(r.cat!.id);
      }
      if (extraCategoryIds.length > 20) err("추가분류는 20개까지 넣을 수 있습니다.");
    }

    // 상품종류
    // 이름이나 id 로 적는다. 비우면 새 상품은 첫 번째 종류, 수정은 지금 종류 그대로 (commit 에서 keep.kind)
    let kind: string | undefined = kinds[0].id;
    if (c.kind) {
      const text = c.kind.replace(/\s/g, "").toLowerCase();
      kind = kinds.find((k) => k.id === text || k.label.replace(/\s/g, "").toLowerCase() === text)?.id;
      if (!kind) err(`상품종류 '${c.kind}' ${josa(c.kind, "을/를")} 알 수 없습니다. ${kinds.map((k) => k.label).join("·")} 중 하나로 적어 주세요.`);
    }

    // 가격
    const price = toInt(c.price);
    if (price == null || Number.isNaN(price) || price <= 0) err("정가를 숫자로 적어 주세요.");
    let salePrice = toInt(c.salePrice);
    if (Number.isNaN(salePrice)) err("할인가는 숫자로 적어 주세요.");
    // 정가와 같은 할인가(소비자가=판매가)는 할인 없음으로 본다
    else if (salePrice != null && salePrice === price) salePrice = null;
    else if (salePrice != null && price != null && !Number.isNaN(price) && salePrice > price) err("할인가는 정가보다 낮아야 합니다. 할인이 없으면 비워 두세요.");

    const status = c.status ? STATUSES[c.status.replace(/\s/g, "").toLowerCase() as keyof typeof STATUSES] : "active";
    if (!status) err(`상태 '${c.status}' ${josa(c.status, "을/를")} 알 수 없습니다. 판매중·숨김·품절(또는 Y·N) 중 하나로 적어 주세요.`);

    const sort = toInt(c.sort);
    if (Number.isNaN(sort) || (sort ?? 0) > 1_000_000) err("진열순서는 0 이상 숫자로 적어 주세요.");

    const badges = splitRefs(c.badges).map((b) => badgeDefs.find((x) => x.id.toLowerCase() === b.toLowerCase() || x.label === b)?.id ?? b);
    for (const b of badges)
      if (!badgeDefs.some((x) => x.id === b)) err(`뱃지 '${b}' ${josa(b, "을/를")} 알 수 없습니다. ${badgeDefs.length ? `${badgeDefs.map((x) => x.id).join(", ")} 중에서 골라 주세요.` : "쇼핑몰 설정에 배지가 없습니다."}`);

    // 옵션: 줄마다 옵션명 칸을 펼치고, 옵션명(색상·사이즈 …)을 붙였으면 상품의 모든 옵션 줄이 같은 옵션명이어야 한다
    let subjects: string[] | null | undefined;
    const options = d.options.flatMap((o) => {
      const { subjects: rowSubjects, combos, error } = expandOptions(o.cells.option);
      if (error) return err(error, o.row), [];
      if (subjects === undefined) subjects = rowSubjects;
      else if ((subjects ?? []).join("\u001e") !== (rowSubjects ?? []).join("\u001e")) {
        err(`한 상품의 옵션 줄은 모두 같은 옵션명을 써야 합니다. (${subjects ? subjects.join("·") : "옵션명 없음"} ↔ ${rowSubjects ? rowSubjects.join("·") : "옵션명 없음"})`, o.row);
        return [];
      }
      const n = combos.length;
      const many = n > 1;
      const stocks = spread(o.cells.stock, n);
      const deltas = spread(o.cells.priceDelta, n);
      const notifies = spread(o.cells.notifyQty, n);
      const skus = o.cells.sku ? spread(o.cells.sku, n) : combos.map(() => "");
      if (!stocks) err(`재고는 하나만 적거나 옵션 수(${n}개)만큼 | 로 나눠 적어 주세요.`, o.row);
      if (!deltas) err(`옵션추가금은 하나만 적거나 옵션 수(${n}개)만큼 | 로 나눠 적어 주세요.`, o.row);
      if (!notifies) err(`통보수량은 하나만 적거나 옵션 수(${n}개)만큼 | 로 나눠 적어 주세요.`, o.row);
      if (!skus || (many && o.cells.sku && !o.cells.sku.includes("|"))) err(`관리코드는 옵션 수(${n}개)만큼 | 로 나눠 적어 주세요.`, o.row);
      for (const value of new Set(combos.flat())) {
        if (value === "기본" && !rowSubjects) continue;
        if (value.length > 40) err(`옵션 항목 '${value}' 은(는) 40자까지 쓸 수 있습니다.`, o.row);
        if (/["'<>]/.test(value)) err(`옵션 항목 '${value}' 에는 따옴표·<> 를 쓸 수 없습니다.`, o.row);
      }
      for (const s of rowSubjects ?? []) if (s.length > 40 || /["'<>]/.test(s)) err(`옵션명 '${s}' 은(는) 40자까지, 따옴표·<> 없이 적어 주세요.`, o.row);
      return combos.map((values, i) => {
        const optionName = values.join(" / ");
        const stock = toInt(stocks?.[i] ?? "");
        const delta = toInt(deltas?.[i] ?? "", true);
        const notify = toInt(notifies?.[i] ?? "");
        const which = many ? ` (${optionName})` : "";
        if (Number.isNaN(stock) || (stock ?? 0) < 0) err(`재고는 0 이상 숫자로 적어 주세요.${which}`, o.row);
        if (Number.isNaN(delta)) err(`옵션추가금은 숫자로 적어 주세요. 예: 5000, -3000${which}`, o.row);
        if (Number.isNaN(notify)) err(`통보수량은 0 이상 숫자로 적어 주세요.${which}`, o.row);
        return {
          optionName,
          values,
          sku: skus?.[i] ?? "",
          stock: stock && !Number.isNaN(stock) ? stock : 0,
          priceDelta: delta && !Number.isNaN(delta) ? delta : 0,
          notifyQty: notify == null || Number.isNaN(notify) ? undefined : notify,
        };
      });
    });
    const names = options.map((o) => o.optionName);
    const dup = names.find((n, i) => names.indexOf(n) !== i);
    if (dup) err(`옵션 '${dup}' ${josa(dup, "이/가")} 두 번 들어 있습니다. 옵션이 여러 개면 옵션명을 모두 적어 주세요.`);
    if (subjects && names.includes("기본")) err("옵션명을 붙인 옵션과 빈 옵션 줄을 섞을 수 없습니다.");
    if (options.length > MAX_OPTIONS) err(`옵션은 ${MAX_OPTIONS.toLocaleString()}개까지 넣을 수 있습니다. (지금 ${options.length.toLocaleString()}개)`);

    // 사진
    const refs = {
      imageUrl: splitRefs(c.image),
      images: splitRefs(c.images),
      detailImages: splitRefs(c.detailImages),
    };
    if (refs.imageUrl.length > 1) err("대표사진은 한 장만 적어 주세요. 나머지는 추가사진에 적습니다.");
    if (refs.imageUrl.length + refs.images.length > 10) err("상품 사진은 대표사진을 포함해 10장까지 넣을 수 있습니다.");
    if (refs.detailImages.length > MAX_DETAIL_IMAGES) err(`상세사진은 ${MAX_DETAIL_IMAGES}장까지 넣을 수 있습니다.`);
    for (const ref of [...refs.imageUrl, ...refs.images, ...refs.detailImages]) {
      if (isUrl(ref)) continue;
      if (!/\.(jpe?g|png|webp|gif)$/i.test(ref)) err(`사진 '${ref}' 은(는) 확장자까지 적어 주세요. (jpg·png·webp·gif)`);
      else files.add(fileKey(ref));
    }
    if (!refs.imageUrl.length && !refs.images.length) warnings.push({ row: d.row, message: `'${c.name}' 에 대표사진이 없습니다. 목록에 빈 사진으로 보입니다.` });

    if (c.name.length > 100) err("상품명은 100자까지 쓸 수 있습니다.");
    if (c.description.length > 5000) err("상품설명은 5000자까지 쓸 수 있습니다.");
    // 브랜드·동영상·검색어: 비우면 undefined (새 상품은 없음, 수정은 지금 그대로)
    if (c.brand.length > 60) err("브랜드는 60자까지 쓸 수 있습니다.");
    if (c.videoUrl && (c.videoUrl.length > 300 || videoEmbed(c.videoUrl) === null)) err("동영상은 유튜브·비메오·인스타그램 영상 주소(https://)만 넣을 수 있습니다.");
    const brandKeywords = cleanKeywords(c.brandKeywords);
    const keywords = cleanKeywords(c.keywords);
    const keywordError = keywordsProblem(brandKeywords, "브랜드검색어") ?? keywordsProblem(keywords);
    if (keywordError) err(keywordError);
    for (const k of NOTICE_KEYS) if (c[`n_${k}` as ColKey].length > 200) err(`'${COLUMNS.find((x) => x.key === `n_${k}`)!.label}' 은(는) 200자까지 쓸 수 있습니다.`);
    if (target && target.name !== c.name) warnings.push({ row: d.row, message: `상품코드 '${code}' 상품의 이름이 '${target.name}' 에서 '${c.name}' (으)로 바뀝니다.` });
    if (!target && existing.has(c.name)) warnings.push({ row: d.row, message: `'${c.name}' 와(과) 같은 이름의 상품이 이미 있습니다. 새로 하나 더 만들어집니다.` });
    const prev = seen.get(c.name);
    if (prev && !code) warnings.push({ row: d.row, message: `'${c.name}' ${josa(c.name, "이/가")} ${prev}번째 줄에도 있습니다. 서로 다른 상품으로 등록됩니다.` });
    seen.set(c.name, d.row);

    if (errors.length > before || !cat || !kind || !status || price == null) continue;
    const input: ProductInput = {
      name: c.name,
      code,
      kind,
      categoryId: cat.id,
      price,
      salePrice: salePrice ?? null,
      description: c.description,
      imageUrl: null,
      images: [],
      detailImages: [],
      // 아래 셋과 뱃지·진열순서는 수정할 때 지금 값으로 바꾼다 (commitImport)
      showDetailTop: true,
      showDetailBottom: true,
      tone: "#EEEEEE",
      badges: [...new Set(badges)] as ProductInput["badges"],
      notice: cleanNotice(Object.fromEntries(NOTICE_KEYS.map((k) => [k, c[`n_${k}` as ColKey]]))),
      status,
      sort: sort ?? 0,
      extraCategoryIds,
      ...(c.brand ? { brand: c.brand } : {}),
      ...(c.videoUrl ? { videoUrl: c.videoUrl } : {}),
      ...(brandKeywords ? { brandKeywords } : {}),
      ...(keywords ? { keywords } : {}),
      // 옵션명을 붙였으면 화면처럼 단계별로, 아니면 이름만 보내 지금 상품의 옵션에 맞춘다 (products.ts optionRows)
      ...(subjects
        ? { optionSubjects: subjects, variants: options.map(({ values, ...o }) => ({ ...o, values, active: true })) }
        : { variants: options.map((o) => ({ optionName: o.optionName, sku: o.sku, stock: o.stock, priceDelta: o.priceDelta, notifyQty: o.notifyQty, active: true })) }),
      saleValue: 0,
    };
    items.push({
      row: d.row,
      updateId: target?.id ?? null,
      input,
      keep: { badges: !c.badges, sort: !c.sort, kind: !c.kind },
      imageRefs: [
        { field: "imageUrl", refs: refs.imageUrl },
        { field: "images", refs: refs.images },
        { field: "detailImages", refs: refs.detailImages },
      ],
    });
    preview.push({
      row: d.row,
      action: target ? "update" : "create",
      code,
      name: c.name,
      categoryLabel: cat.label,
      price,
      salePrice: salePrice ?? null,
      status,
      optionSubjects: subjects ?? [],
      options: options.map((o) => ({ name: o.optionName, stock: o.stock, priceDelta: o.priceDelta })),
      imageCount: refs.imageUrl.length + refs.images.length + refs.detailImages.length,
    });
  }
  errors.sort((a, b) => a.row - b.row);
  return { items, preview, errors, warnings, files: [...files] };
}

export async function previewImport(buf: Buffer) {
  const p = await parse(buf);
  return { products: p.preview, errors: p.errors.slice(0, 200), errorCount: p.errors.length, warnings: p.warnings.slice(0, 200), files: p.files };
}

/**
 * 파일 이름 → 올린 사진 주소. 엑셀을 다시 검사하고 모두 맞을 때만 한 트랜잭션으로 등록·수정한다.
 * 상품코드가 이미 있는 줄은 그 상품을 수정한다: 재고는 엑셀 값, 빠진 옵션은 판매 중지,
 * 사진 칸·고시 칸이 비었으면 지금 값을 그대로 둔다.
 * skipImages: 사진 칸을 모두 무시한다 (새 상품은 사진 없이, 수정하는 상품은 지금 사진 그대로). 사진은 나중에 상품 수정 화면에서 넣는다.
 */
export async function commitImport(admin: Admin, buf: Buffer, imageMap: Record<string, string>, opts: { skipImages?: boolean } = {}) {
  const p = await parse(buf);
  if (p.errors.length) throw new AppError(400, "IMPORT_INVALID", "엑셀에 고칠 곳이 있어 등록하지 않았습니다.", { errors: p.errors.slice(0, 200) });
  if (opts.skipImages) {
    imageMap = {};
    for (const it of p.items) it.imageRefs = [];
  }
  const map = new Map(Object.entries(imageMap).map(([k, v]) => [fileKey(k), v]));
  const missing = opts.skipImages ? [] : p.files.filter((f) => !map.has(f));
  if (missing.length) throw new AppError(400, "IMPORT_IMAGES_MISSING", `사진 ${missing.length}장이 올라가지 않았습니다: ${missing.slice(0, 5).join(", ")}${missing.length > 5 ? " …" : ""}`, { missing });
  for (const [k, url] of map) if (!isUploadedImageUrl(url)) throw badRequest(`사진 '${k}' 의 주소가 올바르지 않습니다.`);

  const resolve = (ref: string) => (isUrl(ref) ? ref : map.get(fileKey(ref))!);
  const updateIds = p.items.map((x) => x.updateId).filter((x): x is number => x != null);
  const current = new Map(
    updateIds.length
      ? (
          await db
            .select({
              id: products.id,
              imageUrl: products.imageUrl,
              images: products.images,
              detailImages: products.detailImages,
              notice: products.notice,
              badges: products.badges,
              kind: products.kind,
              sort: products.sort,
              tone: products.tone,
              showDetailTop: products.showDetailTop,
              showDetailBottom: products.showDetailBottom,
            })
            .from(products)
            .where(inArray(products.id, updateIds))
        ).map((r) => [r.id, r])
      : [],
  );
  const jobs = p.items.map(({ row, updateId, input: parsed, keep, imageRefs }) => {
    const refsOf = (f: string) => imageRefs.find((x) => x.field === f)?.refs ?? [];
    const cur = updateId != null ? current.get(updateId) : undefined;
    if (updateId != null && !cur) throw new AppError(409, "IMPORT_STALE", `${row}번째 줄: 수정할 상품이 그 사이 지워졌습니다. 다시 올려 주세요.`);
    // 상품 등록 화면과 같이: 사진 목록 첫 장이 대표사진
    let gallery = [...new Set([...refsOf("imageUrl"), ...refsOf("images")].map(resolve))];
    let detail = refsOf("detailImages").map(resolve);
    let input = parsed;
    let notice = input.notice;
    if (cur) {
      // 엑셀에 없는 설정과 비워 둔 칸은 지금 값 그대로
      input = {
        ...input,
        tone: cur.tone,
        showDetailTop: cur.showDetailTop,
        showDetailBottom: cur.showDetailBottom,
        ...(keep.badges ? { badges: cur.badges as ProductInput["badges"] } : {}),
        ...(keep.sort ? { sort: cur.sort } : {}),
        ...(keep.kind ? { kind: cur.kind } : {}),
      };
      if (!gallery.length) gallery = cur.imageUrl && !cur.images.includes(cur.imageUrl) ? [cur.imageUrl, ...cur.images] : cur.images;
      if (!detail.length) detail = cur.detailImages;
      notice = { ...cur.notice, ...input.notice };
    }
    // 엑셀에 상세사진을 적었으면 그 사진들이 상세가 된다: 빌더로 만든 내용은 비운다 (안 적었으면 그대로)
    const replaceDetail = refsOf("detailImages").length > 0;
    const checked = productInput.safeParse({ ...input, imageUrl: gallery[0] ?? null, images: gallery, detailImages: detail, ...(replaceDetail ? { detailLayout: [] } : {}), notice });
    if (!checked.success) throw new AppError(400, "IMPORT_INVALID", `${row}번째 줄: ${checked.error.issues[0]?.message ?? "입력값을 확인해 주세요."}`);
    return { updateId, input: checked.data };
  });

  const result = await db
    .transaction(async (tx) => {
      const created: number[] = [];
      const updated: number[] = [];
      for (const { updateId, input } of jobs) {
        if (updateId != null) {
          await applyProductUpdate(tx, updateId, input);
          updated.push(updateId);
          continue;
        }
        created.push(await insertProduct(tx, input));
      }
      return { created, updated };
    })
    .catch((e) => rethrowCodeTaken(e, "엑셀의 상품코드"));
  invalidateCatalog();
  await audit(admin.id, "product.import", "products", { created: result.created.length, updated: result.updated.length, createdIds: result.created.slice(0, 500), updatedIds: result.updated.slice(0, 500) });
  return { created: result.created.length, updated: result.updated.length };
}
