// 상품정보제공고시 (전자상거래법 「상품정보제공 고시」).
// 품목마다 적어야 하는 항목이 달라서 '고시 틀'로 묶어 두고, 쇼핑몰 설정의 상품 종류(productKinds)가 틀 하나를 고른다.
// 상품에는 항목 키 → 값만 저장한다 (products.notice). 비운 항목은 쇼핑몰에서 '상세페이지 참조'로 보이고,
// 품질보증기준·A/S 는 쇼핑몰 기본 문구로 채운다.

export const NOTICE_KEYS = [
  "model",
  "material",
  "color",
  "size",
  "capacity",
  "ingredients",
  "expiry",
  "cert",
  "manufacturer",
  "origin",
  "care",
  "madeAt",
  "warranty",
  "asContact",
] as const;
export type NoticeKey = (typeof NOTICE_KEYS)[number];
export type ProductNotice = Partial<Record<NoticeKey, string>>;

export type NoticeTemplate = {
  id: string;
  /** 설정 화면에서 고를 때 보이는 이름 */
  name: string;
  /** 이 틀에서 보이는 항목과 이름 (순서대로) */
  fields: [NoticeKey, string][];
};

/** 종류를 정하지 않았거나 모르는 틀일 때 쓰는 틀 (고시의 '기타 재화') */
export const DEFAULT_NOTICE_TEMPLATE = "general";

export const NOTICE_TEMPLATES: NoticeTemplate[] = [
  {
    id: "general",
    name: "기타 재화",
    fields: [
      ["model", "품명 및 모델명"],
      ["cert", "법에 의한 인증·허가 사항"],
      ["origin", "제조국(원산지)"],
      ["manufacturer", "제조자(수입자)"],
      ["warranty", "품질보증기준"],
      ["asContact", "A/S 책임자와 전화번호"],
    ],
  },
  {
    id: "food",
    name: "가공식품",
    fields: [
      ["model", "제품명"],
      ["capacity", "포장 단위별 내용물의 용량(중량)·수량"],
      ["ingredients", "원재료명 및 함량"],
      ["expiry", "제조연월일 · 소비기한"],
      ["manufacturer", "생산자(수입자) 및 소재지"],
      ["origin", "원산지"],
      ["cert", "영양성분 · 표시 사항"],
      ["care", "보관 방법 및 주의사항"],
      ["asContact", "소비자상담 전화번호"],
    ],
  },
  {
    id: "cosmetics",
    name: "화장품",
    fields: [
      ["capacity", "내용물의 용량 또는 중량"],
      ["model", "제품 주요 사양"],
      ["expiry", "사용기한 또는 개봉 후 사용기간"],
      ["care", "사용방법 및 주의사항"],
      ["ingredients", "모든 성분"],
      ["manufacturer", "화장품제조업자 · 책임판매업자"],
      ["origin", "제조국"],
      ["cert", "기능성 화장품 심사 여부"],
      ["warranty", "품질보증기준"],
      ["asContact", "소비자상담 전화번호"],
    ],
  },
  {
    id: "living",
    name: "생활용품 · 가구",
    fields: [
      ["model", "품명 및 모델명"],
      ["material", "재질"],
      ["color", "색상"],
      ["size", "크기"],
      ["capacity", "구성품"],
      ["cert", "법에 의한 인증·허가 사항"],
      ["manufacturer", "제조자(수입자)"],
      ["origin", "제조국"],
      ["care", "취급 시 주의사항"],
      ["warranty", "품질보증기준"],
      ["asContact", "A/S 책임자와 전화번호"],
    ],
  },
  {
    id: "clothing",
    name: "의류",
    fields: [
      ["material", "제품 소재"],
      ["color", "색상"],
      ["size", "치수"],
      ["manufacturer", "제조자(수입자)"],
      ["origin", "제조국"],
      ["care", "세탁방법 및 취급 시 주의사항"],
      ["madeAt", "제조연월"],
      ["warranty", "품질보증기준"],
      ["asContact", "A/S 책임자와 전화번호"],
    ],
  },
  {
    id: "shoes",
    name: "구두 · 신발",
    fields: [
      ["material", "제품 주소재 (겉감·안감)"],
      ["color", "색상"],
      ["size", "치수 (발길이·굽 높이)"],
      ["manufacturer", "제조자(수입자)"],
      ["origin", "제조국"],
      ["care", "취급 시 주의사항"],
      ["warranty", "품질보증기준"],
      ["asContact", "A/S 책임자와 전화번호"],
    ],
  },
  {
    id: "bag",
    name: "가방 · 패션잡화",
    fields: [
      ["material", "종류 · 소재"],
      ["color", "색상"],
      ["size", "크기"],
      ["manufacturer", "제조자(수입자)"],
      ["origin", "제조국"],
      ["care", "취급 시 주의사항"],
      ["warranty", "품질보증기준"],
      ["asContact", "A/S 책임자와 전화번호"],
    ],
  },
];

export const NOTICE_TEMPLATE_IDS = NOTICE_TEMPLATES.map((t) => t.id);

/** 틀 id → 틀. 모르는 id·빈 값이면 기본 틀 */
export const noticeTemplate = (id: string | null | undefined): NoticeTemplate => NOTICE_TEMPLATES.find((t) => t.id === id) ?? NOTICE_TEMPLATES[0];

/** 상품 종류 설정 한 줄에서 이 모듈이 읽는 부분 (lib/server/settings.ts productKinds) */
export type KindNotice = { id: string; notice?: string };

/** 상품 종류 id → 그 종류에 연결된 고시 틀. 목록에 없는 종류면 기본 틀 */
export const noticeTemplateOfKind = (kinds: readonly KindNotice[], kind: string): NoticeTemplate => noticeTemplate(kinds.find((k) => k.id === kind)?.notice);

/** 그 틀의 고시 항목 이름 (틀에 없는 항목은 보이지 않는다) */
export const noticeLabels = (templateId: string | null | undefined): [NoticeKey, string][] => noticeTemplate(templateId).fields;

/** 틀과 상관없이 항목을 가리키는 이름 (엑셀 머리줄 등) */
export const NOTICE_FIELD_LABELS: Record<NoticeKey, string> = {
  model: "품명·모델명",
  material: "소재·재질",
  color: "색상",
  size: "치수·크기",
  capacity: "용량·중량·구성",
  ingredients: "원재료·성분",
  expiry: "소비기한·사용기한",
  cert: "인증·허가 사항",
  manufacturer: "제조자(수입자)",
  origin: "제조국(원산지)",
  care: "취급 시 주의사항",
  madeAt: "제조연월",
  warranty: "품질보증기준",
  asContact: "A/S 책임자와 전화번호",
};

export const NOTICE_DEFAULT_WARRANTY = "관련 법 및 소비자분쟁해결기준에 따름";

/** 빈 칸·공백을 지운 고시 정보 */
export function cleanNotice(n: ProductNotice | null | undefined): ProductNotice {
  const out: ProductNotice = {};
  for (const k of NOTICE_KEYS) {
    const v = n?.[k]?.trim();
    if (v) out[k] = v;
  }
  return out;
}
