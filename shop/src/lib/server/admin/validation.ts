import { videoEmbed } from "@/lib/video";
import { z } from "zod";
import { BADGE_ID, BADGES_MAX } from "@/lib/badges";
import { cleanKeywords, keywordsProblem } from "@/lib/product-keywords";
import { MAX_DETAIL_IMAGES } from "@/lib/image";
import { MAX_RELATED } from "@/lib/product-relations";
import { customsCode } from "../validation";
import { cleanNotice, NOTICE_KEYS, type NoticeKey } from "@/lib/product-notice";
import {
  ALIGN_KEYS,
  blockImages,
  DETAIL_MAX_BLOCKS,
  DETAIL_SPACE_MAX,
  DETAIL_TEXT_MAX,
  FONT_KEYS,
  IMGS_MAX,
  LIST_CELL_MAX,
  LIST_LOOK_KEYS,
  LIST_MAX_ROWS,
  RATIO_KEYS,
  STYLE_KEYS,
  TBL_CELL_MAX,
  TBL_MAX_COLS,
  TBL_MAX_ROWS,
  visibleBlocks,
  WEIGHTS,
} from "@/lib/detail-layout";

export const loginSchema = z.object({
  email: z.string().trim().min(3).max(200),
  password: z.string().min(1).max(200),
});

/** 업로드한 이미지(/uploads/...), 데모 상품 사진(/demo/...) 또는 외부 https 이미지 주소만 허용 */
const imageUrl = z
  .string()
  .trim()
  .max(500)
  .refine((v) => /^\/(uploads|demo)\/[\w.-]+$/.test(v) || /^https:\/\/[^\s"'<>]+$/.test(v), "이미지 주소가 올바르지 않습니다.");

/** 상세페이지 빌더 사진: 업로드·외부 https 주소, 또는 기본 템플릿에 들어 있는 사진(/detail-templates/...) */
const detailImageUrl = z
  .string()
  .trim()
  .max(500)
  .refine((v) => /^\/(uploads|detail-templates)\/[\w.-]+$/.test(v) || /^https:\/\/[^\s"'<>]+$/.test(v), "이미지 주소가 올바르지 않습니다.");
const hexColor = (label: string) => z.string().regex(/^[0-9a-f]{6}$/, `${label}이 올바르지 않습니다.`);
/** 블록 배경색 (없으면 흰 바탕) · 사진 폭(%) */
const blockBg = { bg: hexColor("배경색").optional() };
const blockWidth = { wd: z.number().int().min(30).max(100).optional() };
const altText = z.string().trim().max(200).default("");

/** 상세페이지 빌더 블록 한 개 (lib/detail-layout.ts). 정해 둔 글꼴·스타일·정렬 키와 숫자·색 형식만 받는다 */
export const detailBlock = z.discriminatedUnion("t", [
  z.object({ t: z.literal("img"), src: detailImageUrl, alt: altText, ...blockWidth, ...blockBg }),
  z.object({
    t: z.literal("imgs"),
    items: z.array(z.object({ src: detailImageUrl, alt: altText })).min(1).max(IMGS_MAX),
    r: z.enum(RATIO_KEYS),
    ...blockWidth,
    ...blockBg,
  }),
  z.object({
    t: z.literal("list"),
    look: z.enum(LIST_LOOK_KEYS),
    rows: z.array(z.tuple([z.string().max(LIST_CELL_MAX), z.string().max(LIST_CELL_MAX)])).min(1).max(LIST_MAX_ROWS),
    c: hexColor("글자 색").optional(),
    ...blockBg,
  }),
  z.object({
    t: z.literal("txt"),
    s: z.enum(STYLE_KEYS),
    f: z.enum(FONT_KEYS),
    z: z.number().int().min(8).max(200),
    w: z.number().refine((v) => v in WEIGHTS, "글자 굵기가 올바르지 않습니다."),
    c: z.string().regex(/^[0-9a-f]{6}$/, "글자 색이 올바르지 않습니다."),
    a: z.enum(ALIGN_KEYS),
    text: z.string().max(DETAIL_TEXT_MAX, `상세페이지 글 한 칸은 ${DETAIL_TEXT_MAX}자까지 쓸 수 있습니다.`),
    // 배경 모양 ('box' = 글자 둘레만 상자). 여기 없으면 저장할 때 지워진다
    bgm: z.literal("box").optional(),
    ...blockBg,
  }),
  z.object({
    t: z.literal("tbl"),
    head: z.array(z.string().max(TBL_CELL_MAX)).min(2).max(TBL_MAX_COLS),
    // 줄마다 칸 수는 저장할 때 head 에 맞춘다 (visibleBlocks → trimTable)
    rows: z.array(z.array(z.string().max(TBL_CELL_MAX)).min(1).max(TBL_MAX_COLS)).min(1).max(TBL_MAX_ROWS),
    c: hexColor("글자 색").optional(),
    ...blockBg,
  }),
  z.object({ t: z.literal("space"), h: z.number().int().min(1).max(DETAIL_SPACE_MAX), ...blockBg }),
  z.object({ t: z.literal("line"), ...blockBg }),
]);

const won = (max: number) => z.coerce.number().int().min(0).max(max);

const optionText = (label: string) =>
  z
    .string()
    .trim()
    .min(1, `${label}을(를) 입력하세요.`)
    .max(40, `${label}은(는) 40자까지 쓸 수 있습니다.`)
    .refine((v) => !/["'<>]/.test(v), `${label}에는 따옴표·<> 를 쓸 수 없습니다.`);

/** 검색어 칸: 공백·# 정리, 같은 말 하나만 (cleanKeywords) 한 뒤 개수·길이 제한 (keywordsProblem) */
const keywordsInput = (label: string) =>
  z
    .string()
    .max(5000, `${label}가 너무 깁니다.`)
    .transform(cleanKeywords)
    .superRefine((v, ctx) => {
      const problem = keywordsProblem(v, label);
      if (problem) ctx.addIssue({ code: "custom", message: problem });
    });

const stockFields = {
  sku: z.string().trim().max(60).optional().or(z.literal("")),
  stock: z.coerce.number().int().min(0).max(99_999),
  /** 화면을 열었을 때의 재고. 그 사이 주문으로 줄어든 재고를 덮어쓰지 않도록 차이만 반영한다. */
  baseStock: z.coerce.number().int().optional(),
  /** 재고 통보수량: 가용재고가 이 수 이하면 '재고 부족'. 안 보내면(엑셀) 지금 값 (새 옵션은 3) */
  notifyQty: z.coerce.number().int().min(0).max(99_999).optional(),
  /** false = 미노출 (쇼핑몰에서 고를 수 없음) */
  active: z.boolean().default(true),
  /** false = 재고 사용안함 (재고를 따지지 않음). 안 보내면(엑셀) 지금 값 (새 옵션은 사용) */
  trackStock: z.boolean().optional(),
};

/** 선택옵션 한 줄 (조합). values 는 optionSubjects 순서의 값들. 엑셀 등록처럼 values 없이 optionName 만 올 수도 있다 */
export const productVariantInput = z.object({
  values: z.array(optionText("옵션 항목")).max(6).optional(),
  optionName: z.string().trim().min(1, "옵션명을 입력하세요.").max(250).optional(),
  priceDelta: z.coerce.number().int().min(-1_000_000).max(1_000_000).default(0),
  ...stockFields,
});

/** 추가옵션 한 줄: 추가옵션명 + 항목, 가격은 그 자체 판매가 */
export const productSupplyInput = z.object({
  subject: optionText("추가옵션명"),
  item: optionText("추가옵션 항목"),
  price: z.coerce.number().int().min(0).max(100_000_000),
  ...stockFields,
});

const dateOrNullInput = z.preprocess((v) => (v === "" || v == null ? null : v), z.coerce.date().nullable());

const noticeText = z.string().trim().max(200, "상품정보고시 항목은 200자까지 쓸 수 있습니다.").optional();

export const productInput = z
  .object({
    name: z.string().trim().min(1, "상품명을 입력하세요.").max(100),
    /** 자체 상품코드. 비우면 없음 */
    code: z
      .string()
      .trim()
      .max(40, "상품코드는 40자까지 쓸 수 있습니다.")
      .regex(/^[^\s,|]*$/, "상품코드에는 띄어쓰기·쉼표·| 를 쓸 수 없습니다.")
      .nullish()
      .transform((v) => v || null),
    /** 상품 종류 id. 설정(productKinds) 목록에 있는 값인지는 저장할 때 본다 (products.ts withCatalogRefs) */
    kind: z
      .string()
      .trim()
      .regex(/^[a-z0-9_-]{1,30}$/, "상품 종류가 올바르지 않습니다.")
      .default("general"),
    categoryId: z.string().trim().min(1, "카테고리를 선택하세요.").max(60),
    price: won(100_000_000),
    salePrice: won(100_000_000).nullable().optional(),
    description: z.string().max(5000).default(""),
    imageUrl: imageUrl.nullable().optional(),
    images: z.array(imageUrl).max(10).default([]),
    detailImages: z.array(imageUrl).max(MAX_DETAIL_IMAGES, `상세 이미지는 ${MAX_DETAIL_IMAGES}장까지 넣을 수 있습니다.`).default([]),
    /** 전환 썸네일 (2~5장, 비우면 안 씀). 안 보내면(엑셀) 지금 그대로 */
    thumbSlides: z
      .array(imageUrl)
      .max(5, "전환 썸네일은 5장까지 넣을 수 있습니다.")
      .refine((v) => v.length !== 1, "전환 썸네일은 2장 이상 올려야 바뀌어 보입니다. 쓰지 않으려면 모두 빼 주세요.")
      .optional(),
    /** 상세페이지 빌더 블록. 안 보내면(엑셀) 지금 그대로. 빈 글 칸은 버린다 */
    detailLayout: z
      .array(detailBlock)
      .max(DETAIL_MAX_BLOCKS, `상세페이지 블록은 ${DETAIL_MAX_BLOCKS}개까지 넣을 수 있습니다.`)
      .refine((bs) => bs.flatMap(blockImages).length <= MAX_DETAIL_IMAGES, `상세 이미지는 ${MAX_DETAIL_IMAGES}장까지 넣을 수 있습니다.`)
      .transform(visibleBlocks)
      .optional(),
    showDetailTop: z.boolean().default(true),
    showDetailBottom: z.boolean().default(true),
    tone: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .default("#EEEEEE"),
    /** 배지 id. 설정(badges) 목록에 없는 것은 저장할 때 버린다 (products.ts withCatalogRefs) */
    badges: z.array(z.string().regex(BADGE_ID)).max(BADGES_MAX * 2).default([]),
    notice: z
      .object(Object.fromEntries(NOTICE_KEYS.map((k) => [k, noticeText])) as Record<NoticeKey, typeof noticeText>)
      .default({})
      .transform(cleanNotice),
    status: z.enum(["active", "hidden", "soldout"]),
    sort: z.coerce.number().int().min(0).max(1_000_000).default(0),
    /** 추가 분류 (기본 분류 말고). 비우면 없음. 안 보내면(엑셀) 지금 그대로 */
    extraCategoryIds: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
    /** 관련상품 (상품 번호, 보이는 순서대로). 비우면 없음. 안 보내면(엑셀) 지금 그대로 */
    relatedIds: z.array(z.coerce.number().int().positive()).max(MAX_RELATED, `관련상품은 ${MAX_RELATED}개까지 넣을 수 있습니다.`).optional(),
    /** 선택옵션 이름들 (최대 6단). [] = 옵션 없음. 안 보내면(엑셀) 옵션명으로 맞춘다 */
    optionSubjects: z.array(optionText("옵션명")).max(6, "옵션은 6단계까지 만들 수 있습니다.").optional(),
    variants: z.array(productVariantInput).min(1, "옵션을 1개 이상 입력하세요. 옵션이 없으면 '기본' 하나를 두세요.").max(3000, "옵션 조합은 3,000개까지 만들 수 있습니다."),
    /** 추가옵션. 안 보내면(엑셀) 지금 그대로 */
    supplies: z.array(productSupplyInput).max(300).optional(),
    /** 브랜드 (자유 입력). 안 보내면(엑셀) 지금 그대로 */
    brand: z.string().trim().max(60, "브랜드는 60자까지 쓸 수 있습니다.").optional(),
    /** 검색어 (쉼표로 여러 개, 쇼핑몰 검색에만 쓰임). 안 보내면(엑셀) 지금 그대로 */
    brandKeywords: keywordsInput("브랜드 검색어").optional(),
    keywords: keywordsInput("검색어").optional(),
    /** 동영상 주소 (유튜브·비메오·인스타그램). 안 보내면 지금 그대로 */
    videoUrl: z
      .string()
      .trim()
      .max(300)
      .refine((v) => v === "" || videoEmbed(v) !== null, "유튜브·비메오·인스타그램 영상 주소(https://)만 넣을 수 있습니다.")
      .optional(),
    /** 기간 할인. 안 보내면(엑셀) 지금 그대로 */
    saleType: z.enum(["none", "amount", "percent"]).optional(),
    saleValue: z.coerce.number().int().min(0).max(100_000_000).default(0),
    saleStart: dateOrNullInput.optional(),
    saleEnd: dateOrNullInput.optional(),
    /** 고객 혜택 할인을 받지 않는 상품. 안 보내면(엑셀) 지금 그대로 */
    benefitExcluded: z.boolean().optional(),
    /** 판매 조건: 한 번에 살 수 있는 최소·최대 수량 (최대 0 = 제한 없음). 안 보내면(엑셀) 지금 그대로 */
    minQty: z.coerce.number().int().min(1, "최소 수량은 1개 이상이어야 합니다.").max(9999).optional(),
    maxQty: z.coerce.number().int().min(0).max(9999).optional(),
    /** 쿠폰을 쓸 수 없는 상품 */
    couponExcluded: z.boolean().optional(),
    /** 가격을 보여 주지 않고 문의로 받는 상품 (주문 불가) */
    priceInquiry: z.boolean().optional(),
    /** 상품별 배송비: default 기본 배송비 따름 · free 무료배송 · extra 개별 배송비 추가 (lib/shipping-calc.ts) */
    shippingType: z.enum(["default", "free", "extra"]).optional(),
    shippingExtra: won(1_000_000).optional(),
  })
  .refine((p) => p.salePrice == null || p.salePrice < p.price, {
    message: "할인가는 정가보다 낮아야 합니다.",
    path: ["salePrice"],
  })
  .superRefine((p, ctx) => {
    const issue = (message: string, path: string) => ctx.addIssue({ code: "custom", message, path: [path] });
    if (p.optionSubjects) {
      const n = p.optionSubjects.length;
      if (new Set(p.optionSubjects).size !== n) issue("옵션명이 중복되었습니다.", "optionSubjects");
      if (n === 0 && p.variants.length !== 1) issue("옵션이 없는 상품은 옵션 줄이 1개여야 합니다.", "variants");
      if (n > 0 && p.variants.some((v) => v.values?.length !== n)) issue("옵션 목록을 다시 만들어 주세요. (옵션 단계 수와 맞지 않는 줄이 있습니다)", "variants");
      if (n > 0) {
        const keys = p.variants.map((v) => v.values!.join(""));
        if (new Set(keys).size !== keys.length) issue("같은 옵션 조합이 두 번 들어 있습니다.", "variants");
      }
    } else if (new Set(p.variants.map((v) => v.optionName)).size !== p.variants.length) {
      issue("옵션명이 중복되었습니다.", "variants");
    }
    if (!p.variants.some((v) => v.active)) issue("판매할 옵션을 1개 이상 '노출'로 두세요.", "variants");
    if (p.supplies) {
      const keys = p.supplies.map((s) => `${s.subject}${s.item}`);
      if (new Set(keys).size !== keys.length) issue("같은 추가옵션 항목이 두 번 들어 있습니다.", "supplies");
    }
    if (p.maxQty && p.maxQty < (p.minQty ?? 1)) issue("최대 수량은 최소 수량보다 작을 수 없습니다. 제한이 없으면 최대 수량을 비워 두세요.", "maxQty");
    if (p.shippingType === "extra" && !p.shippingExtra) issue("개별 배송비 금액을 입력하세요.", "shippingExtra");
    if (p.saleType && p.saleType !== "none") {
      if (p.saleValue <= 0) issue("기간 할인 값을 입력하세요.", "saleValue");
      if (p.saleType === "percent" && p.saleValue > 99) issue("할인율은 1~99% 사이로 입력하세요.", "saleValue");
      if (p.saleType === "amount" && p.saleValue >= p.price) issue("할인 금액은 정가보다 작아야 합니다.", "saleValue");
      if (!p.saleStart && !p.saleEnd) issue("기간 할인 시작일이나 종료일을 입력하세요.", "saleStart");
      if (p.saleStart && p.saleEnd && p.saleEnd <= p.saleStart) issue("기간 할인 종료일은 시작일보다 뒤여야 합니다.", "saleEnd");
    }
  });

export type ProductInput = z.infer<typeof productInput>;

const trackingNo = z
  .string()
  .trim()
  .regex(/^[0-9A-Za-z-]{6,30}$/, "송장번호 형식이 올바르지 않습니다.");
const carrier = z.string().trim().min(1, "택배사를 선택하세요.").max(30);
const dateOrNull = z.preprocess((v) => (v === "" || v == null ? null : v), z.coerce.date().nullable());
const ITEM_STATUS = z.enum(["pending_payment", "paid", "preparing", "shipped", "delivered", "cancelled", "returned", "soldout", "exchanged"]);

/** 주문 상세에서 하는 일 */
export const orderActionSchema = z.discriminatedUnion("action", [
  /** 상품별 상태·수량 변경 */
  z.object({
    action: z.literal("items"),
    itemIds: z.array(z.coerce.number().int().positive()).min(1, "상품을 선택하세요.").max(200),
    to: ITEM_STATUS,
    quantities: z.record(z.string(), z.coerce.number().int().min(1).max(1000)).optional(),
    /** 배송으로 바꿀 때 고른 상품에 적을 운송장 */
    shipment: z.object({ carrier, trackingNo, shippedAt: dateOrNull.optional() }).optional(),
  }),
  /** 결제상세 저장 */
  z.object({
    action: z.literal("receipt"),
    depositorName: z.string().trim().max(30).default(""),
    receiptPrice: z.coerce.number().int().min(0).max(100_000_000),
    paidAt: dateOrNull,
    refundPrice: z.coerce.number().int().min(0).max(100_000_000),
    carrier: z.string().trim().max(30).default(""),
    trackingNo: z.union([z.literal(""), trackingNo]).default(""),
    shippedAt: dateOrNull,
  }),
  /** 상점메모 */
  z.object({ action: z.literal("memo"), memo: z.string().max(5000) }),
  /** 주문자·받는 분 정보 수정 */
  z.object({
    action: z.literal("address"),
    ordererName: z.string().trim().min(1).max(30),
    ordererPhone: z.string().trim().min(9).max(20),
    ordererEmail: z.string().trim().max(100).default(""),
    recipientName: z.string().trim().min(1).max(30),
    recipientPhone: z.string().trim().min(9).max(20),
    zipcode: z.string().trim().min(5).max(7),
    address1: z.string().trim().min(1).max(200),
    address2: z.string().trim().max(200).default(""),
    deliveryMemo: z.string().trim().max(500).default(""),
    customsCode: customsCode.default(""),
  }),
  /** 환불 필요 표시 해제 (PG 에서 환불을 마친 뒤) */
  z.object({ action: z.literal("refund_done") }),
  /** 결제 확인 필요 정리: deposit 확인하고 입금 처리 · cancel PG 에서 결제 취소하고 주문 취소 · clear 표시만 지움(이미 취소된 주문) */
  z.object({ action: z.literal("pay_issue"), resolve: z.enum(["deposit", "cancel", "clear"]) }),
]);

export type OrderAction = z.infer<typeof orderActionSchema>;

/** 주문 목록에서 여러 건을 다음 단계로 */
export const orderBulkSchema = z.object({
  to: z.enum(["cancelled", "paid", "preparing", "shipped", "delivered"]),
  orderNos: z.array(z.string().min(1).max(40)).min(1, "주문을 선택하세요.").max(500),
  /** 입금전 화면의 '즉시 입금': 입금 처리 뒤 바로 준비로 */
  thenPrepare: z.boolean().default(false),
  /** 배송으로 바꿀 때 주문별 택배사·송장. itemIds 가 있으면 그 상품만 출고 (상품별 부분 출고. bulkOrderAction → shipItems) */
  shipments: z
    .record(
      z.string(),
      z.object({ carrier, trackingNo, shippedAt: dateOrNull.optional(), itemIds: z.array(z.coerce.number().int().positive()).max(200).optional() }),
    )
    .optional(),
});

export type OrderBulk = z.infer<typeof orderBulkSchema>;

export const shippingZoneInput = z
  .object({
    name: z.string().trim().min(1, "지역 이름을 입력하세요.").max(40),
    zipFrom: z.string().trim().regex(/^\d{5}$/, "우편번호는 5자리 숫자입니다."),
    zipTo: z.string().trim().regex(/^\d{5}$/, "우편번호는 5자리 숫자입니다."),
    fee: z.coerce.number().int().min(0).max(100_000),
  })
  .refine((z) => z.zipFrom <= z.zipTo, { message: "시작 우편번호가 끝 우편번호보다 클 수 없습니다.", path: ["zipTo"] });
