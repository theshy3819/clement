import { discountRate } from "@/lib/format";
import { pageBounds, STORE_PAGE_SIZE } from "@/lib/product-list";
import type { CategoryAutoRule } from "@/lib/db/schema";
import { buildHomeSections, filterByCategory, homeBanners } from "./home";
import { soldOutLast } from "./sort";
import type { Category, CommerceProvider, Product } from "./types";

// 시안용 더미 데이터 (COMMERCE_PROVIDER=mock). 실제 상품 데이터는 lib/commerce/db.ts
// 데모 카탈로그는 여러 업종이 섞인 잡화점이다 (생활·식품·뷰티·문구·잡화). 어떤 업종의 상점이 열어 봐도 어색하지 않게 한다.
// 분류 id 는 "상위-하위" 모양을 지킨다 (filterByCategory 가 앞부분으로 하위 분류를 찾는다).

const categories: Category[] = [
  { id: "sale", name: "SALE", accent: true },
  { id: "new", name: "NEW" },
  {
    id: "living",
    name: "생활·주방",
    children: [
      { id: "living-kitchen", name: "주방용품" },
      { id: "living-storage", name: "수납·정리" },
      { id: "living-fabric", name: "패브릭" },
    ],
  },
  {
    id: "food",
    name: "식품",
    children: [
      { id: "food-coffee", name: "커피·차" },
      { id: "food-snack", name: "간식" },
      { id: "food-pantry", name: "양념·잼" },
    ],
  },
  {
    id: "beauty",
    name: "뷰티",
    children: [
      { id: "beauty-skin", name: "스킨케어" },
      { id: "beauty-body", name: "바디·구강" },
    ],
  },
  {
    id: "hobby",
    name: "문구·취미",
    children: [
      { id: "hobby-stationery", name: "문구" },
      { id: "hobby-craft", name: "취미·만들기" },
    ],
  },
  {
    id: "goods",
    name: "패션잡화",
    children: [
      { id: "goods-pouch", name: "에코백·파우치" },
      { id: "goods-daily", name: "양말·우산" },
    ],
  },
];

/** 개발용 가상 브랜드 (지어낸 이름이다). 상위 분류마다 하나 */
const brands: Record<string, string> = {
  living: "모아홈",
  food: "담은식탁",
  beauty: "루미온",
  hobby: "페이퍼결",
  goods: "오늘채비",
};

const tones = ["#ECEAE5", "#E3E5E8", "#E9E6E1", "#E1E5E2", "#E6E6EA", "#EFEDE7", "#DFE3E8"];

/** 조건으로 상품을 모으는 분류 (DB 에서는 categories.auto_rule). scripts/seed.ts 가 같이 넣는다 */
export const mockAutoRules: Record<string, CategoryAutoRule> = {
  sale: { type: "discount", min: 15 },
  new: { type: "badge", value: "NEW" },
};

/** 데모 상품의 선택옵션 한 줄: 단계별 값 · 추가금 · 재고 (없으면 상품의 기본 재고) */
export type DemoOption = { values: string[]; delta?: number; stock?: number };

/** 데모 상품 한 개. scripts/seed.ts 가 이 내용 그대로 DB 에 넣는다 */
export type DemoSeed = {
  name: string;
  categoryId: string;
  price: number;
  /** 상시 할인가 (정가보다 낮게) */
  salePrice?: number;
  badges?: string[];
  /** 선택옵션 이름들. 없으면 옵션 없는 상품 */
  subjects?: string[];
  options?: DemoOption[];
  /** 옵션마다 따로 적지 않았을 때의 재고 (기본 20). 0 이면 품절 */
  stock?: number;
  minQty?: number;
  maxQty?: number;
  shippingType?: "free" | "extra";
  shippingExtra?: number;
  description: string;
};

/** 한 단계 옵션 */
const one = (...values: string[]): DemoOption[] => values.map((v) => ({ values: [v] }));

// 순서가 곧 사진 번호다 (p01 = 첫 상품, scripts/demo/generate-images.ts 의 items 와 같은 순서)
const seeds: DemoSeed[] = [
  {
    name: "스테인리스 텀블러 500ml",
    categoryId: "living-kitchen",
    price: 24000,
    salePrice: 21600,
    badges: ["BEST"],
    subjects: ["색상"],
    options: one("화이트", "차콜", "세이지"),
    description: "이중 진공 구조라 찬 음료는 오래 시원하게, 따뜻한 음료는 오래 따뜻하게 지켜 줍니다.\n뚜껑을 돌려 잠그면 가방 안에서도 새지 않아요.\n\n용량: 500ml\n재질: 스테인리스 스틸",
  },
  {
    name: "내열 유리 밀폐용기 3종 세트",
    categoryId: "living-kitchen",
    price: 32000,
    salePrice: 25600,
    description: "전자레인지와 식기세척기에 쓸 수 있는 내열 유리 용기입니다. 크기가 다른 세 개가 한 세트예요.\n\n구성: 400ml · 650ml · 1L 각 1개\n재질: 내열 유리 / 뚜껑 폴리프로필렌",
  },
  {
    name: "무광 도자기 머그",
    categoryId: "living-kitchen",
    price: 14000,
    badges: ["NEW"],
    subjects: ["색상"],
    options: one("크림", "올리브", "인디고"),
    description: "손에 닿는 느낌이 보드라운 무광 머그입니다. 하나씩 구워 내 색과 모양이 조금씩 다를 수 있어요.\n\n용량: 350ml\n재질: 도자기",
  },
  {
    name: "접이식 리빙 박스",
    categoryId: "living-storage",
    price: 19000,
    subjects: ["크기"],
    options: [{ values: ["중형 (30L)"] }, { values: ["대형 (50L)"], delta: 6000 }],
    shippingType: "extra",
    shippingExtra: 3000,
    description: "쓰지 않을 때는 납작하게 접어 두는 수납 상자입니다. 뚜껑이 있어 여러 개를 쌓을 수 있어요.\n부피가 큰 상품이라 개별 배송비가 붙습니다.\n\n재질: 폴리프로필렌",
  },
  {
    name: "순면 호텔 타월 4장 세트",
    categoryId: "living-fabric",
    price: 29000,
    salePrice: 26100,
    badges: ["BEST"],
    subjects: ["색상"],
    options: one("화이트", "그레이"),
    description: "도톰하고 물기를 잘 빨아들이는 순면 타월입니다. 첫 세탁은 단독으로 해 주세요.\n\n구성: 4장\n크기: 40 × 80cm\n소재: 면 100%",
  },
  {
    name: "드립백 커피 10개입",
    categoryId: "food-coffee",
    price: 12000,
    badges: ["BEST"],
    subjects: ["맛"],
    options: one("고소한 블렌드", "산뜻한 블렌드", "디카페인"),
    description: "컵에 걸치고 뜨거운 물만 부으면 되는 드립백 커피입니다.\n\n내용량: 10g × 10개\n보관: 직사광선을 피해 서늘한 곳",
  },
  {
    name: "원두 커피 200g",
    categoryId: "food-coffee",
    price: 15000,
    badges: ["NEW"],
    subjects: ["분쇄"],
    options: one("홀빈 (갈지 않음)", "핸드드립용", "에스프레소용"),
    description: "주문을 받은 주에 볶아 보내는 원두입니다. 견과류처럼 고소한 맛에 단맛이 길게 남아요.\n\n내용량: 200g\n보관: 밀봉해 서늘한 곳",
  },
  {
    name: "허브티 20티백",
    categoryId: "food-coffee",
    price: 9800,
    salePrice: 8300,
    description: "카페인이 없어 저녁에도 마시기 좋은 허브티입니다. 캐모마일과 레몬밤을 섞었어요.\n\n내용량: 1.5g × 20티백",
  },
  {
    name: "통곡물 그래놀라 400g",
    categoryId: "food-snack",
    price: 11000,
    subjects: ["맛"],
    options: one("오리지널", "카카오", "베리"),
    description: "귀리와 견과를 오븐에 구운 그래놀라입니다. 우유나 요거트에 곁들여 드세요.\n\n내용량: 400g\n보관: 개봉 뒤에는 밀봉",
  },
  {
    name: "하루 견과 30봉",
    categoryId: "food-snack",
    price: 27000,
    salePrice: 21600,
    badges: ["BEST"],
    shippingType: "free",
    description: "하루에 한 봉씩 먹기 좋게 나눠 담은 견과입니다. 이 상품은 무료로 배송합니다.\n\n내용량: 20g × 30봉\n구성: 아몬드 · 호두 · 캐슈너트 · 건과일",
  },
  {
    name: "저온 압착 참기름 300ml",
    categoryId: "food-pantry",
    price: 18000,
    description: "낮은 온도에서 천천히 짜 향이 깊은 참기름입니다.\n\n내용량: 300ml\n보관: 뚜껑을 닫아 서늘한 곳",
  },
  {
    name: "미니 과일잼 40g",
    categoryId: "food-pantry",
    price: 3500,
    subjects: ["맛"],
    options: one("딸기", "블루베리", "유자"),
    minQty: 3,
    maxQty: 12,
    description: "한두 번 먹기 좋은 작은 병에 담은 과일잼입니다. 여러 맛을 섞어 3개부터 주문할 수 있어요 (한 번에 12개까지).\n\n내용량: 40g",
  },
  {
    name: "수분 진정 토너 300ml",
    categoryId: "beauty-skin",
    price: 22000,
    salePrice: 19800,
    badges: ["BEST"],
    description: "세안 뒤 첫 단계에 쓰는 순한 토너입니다. 화장솜에 덜어 닦아 내거나 손으로 두드려 발라 주세요.\n\n용량: 300ml\n사용기한: 개봉 뒤 12개월",
  },
  {
    name: "데일리 선크림 50ml",
    categoryId: "beauty-skin",
    price: 19000,
    badges: ["NEW"],
    description: "끈적임 없이 가볍게 발리는 선크림입니다. 외출 15분 전에 골고루 펴 발라 주세요.\n\n용량: 50ml",
  },
  {
    name: "보습 핸드크림 50ml",
    categoryId: "beauty-body",
    price: 9000,
    subjects: ["향"],
    options: one("무향", "시트러스", "우디"),
    description: "빠르게 스며들어 바른 뒤에도 미끈거리지 않는 핸드크림입니다.\n\n용량: 50ml",
  },
  {
    name: "약산성 바디워시",
    categoryId: "beauty-body",
    price: 16000,
    salePrice: 12000,
    subjects: ["용량"],
    options: [{ values: ["300ml"] }, { values: ["500ml"], delta: 6000 }],
    description: "피부에 자극이 적은 약산성 바디워시입니다. 은은한 풀 향이 나요.\n\n용량: 300ml / 500ml",
  },
  {
    name: "대나무 칫솔 4개입",
    categoryId: "beauty-body",
    price: 8000,
    stock: 0,
    description: "손잡이를 대나무로 만든 칫솔입니다. 지금은 품절이며 다시 들어오면 판매합니다.\n\n구성: 4개\n칫솔모: 미세모",
  },
  {
    name: "무지 노트 3권 세트",
    categoryId: "hobby-stationery",
    price: 9500,
    subjects: ["내지"],
    options: one("무지", "줄", "모눈"),
    description: "180도로 펼쳐지는 실 제본 노트입니다. 만년필로 써도 뒤에 잘 비치지 않아요.\n\n구성: 3권 (권당 64쪽)\n크기: A5",
  },
  {
    name: "젤펜 5색 세트",
    categoryId: "hobby-stationery",
    price: 7500,
    salePrice: 6300,
    description: "부드럽게 써지고 빨리 마르는 0.5mm 젤펜입니다.\n\n구성: 검정 · 파랑 · 빨강 · 초록 · 보라",
  },
  {
    name: "수채 물감 12색",
    categoryId: "hobby-craft",
    price: 21000,
    description: "처음 그림을 시작하는 분께 맞춘 고체 수채 물감입니다. 뚜껑을 팔레트로 쓸 수 있어요.\n\n구성: 12색, 붓 1자루",
  },
  {
    name: "소이 캔들 만들기 키트",
    categoryId: "hobby-craft",
    price: 28000,
    salePrice: 25200,
    badges: ["NEW"],
    description: "집에서 향초 두 개를 만들 수 있는 재료를 모았습니다. 설명서가 들어 있어 처음이어도 어렵지 않아요.\n\n구성: 소이 왁스, 심지, 유리 용기 2개, 향 오일",
  },
  {
    name: "캔버스 에코백",
    categoryId: "goods-pouch",
    price: 17000,
    badges: ["BEST"],
    subjects: ["색상"],
    options: one("내추럴", "블랙"),
    description: "도톰한 캔버스 천으로 만든 에코백입니다. 안쪽에 작은 주머니가 있어요.\n\n크기: 가로 36 × 세로 38cm\n소재: 면 100%",
  },
  {
    name: "면 양말 5켤레 세트",
    categoryId: "goods-daily",
    price: 12000,
    subjects: ["색상", "사이즈"],
    options: ["혼합", "블랙"].flatMap((c) => ["S (220~250)", "L (255~280)"].map((s) => ({ values: [c, s] }))),
    description: "발목이 조이지 않는 면 양말입니다. 색상과 사이즈를 골라 주세요.\n\n구성: 5켤레\n소재: 면 · 폴리에스터 · 스판덱스",
  },
  {
    name: "3단 접이식 우산",
    categoryId: "goods-daily",
    price: 23000,
    badges: ["NEW"],
    subjects: ["색상"],
    options: [{ values: ["네이비"] }, { values: ["머스터드"], stock: 2 }],
    description: "가방에 쏙 들어가는 가벼운 3단 우산입니다. 버튼 하나로 펴고 접을 수 있어요.\n\n펼친 지름: 98cm\n무게: 약 300g",
  },
];

/** 재고를 따로 적지 않은 옵션의 재고 */
const DEMO_STOCK = 20;
const SAMPLE_NOTE = "\n\n· 화면에 따라 실제 색과 조금 다르게 보일 수 있습니다.\n· 화면을 보여 드리기 위한 견본 상품입니다.";

/** 상위 분류 id (하위 분류 id 의 앞부분) */
const topOf = (categoryId: string) => categoryId.split("-")[0];

/** DB 시드용: 데모 상품마다 옵션 줄(없으면 '기본' 한 줄)·브랜드·설명을 채운 것 */
export const demoSeeds = seeds.map((s) => ({
  ...s,
  brand: brands[topOf(s.categoryId)] ?? "",
  description: s.description + SAMPLE_NOTE,
  subjects: s.subjects ?? [],
  options: (s.options ?? [{ values: [] }]).map((o) => ({ values: o.values, delta: o.delta ?? 0, stock: o.stock ?? s.stock ?? DEMO_STOCK })),
}));

/**
 * 데모 상품 사진 [대표, 추가]. public/demo 에 들어 있는 그림이다 (npm run demo:images 로 다시 만든다).
 * 순서는 seeds 와 같다 (p01 = 첫 상품).
 */
export const demoImages = (index: number): [main: string, alt: string] => {
  const key = `p${String(index + 1).padStart(2, "0")}`;
  return [`/demo/${key}-main.webp`, `/demo/${key}-alt.webp`];
};

const products: Product[] = demoSeeds.map((s, i) => ({
  id: String(1001 + i),
  name: s.name,
  kind: "general",
  categoryId: s.categoryId,
  categoryIds: [s.categoryId],
  price: s.price,
  salePrice: s.salePrice,
  tone: tones[i % tones.length],
  imageUrl: demoImages(i)[0],
  brand: s.brand,
  badges: s.badges?.map((id) => ({ id, text: id })),
  soldOut: s.options.every((o) => o.stock <= 0),
}));

/** 자동 규칙 분류면 규칙에 맞는 상품, 아니면 그 분류(와 하위 분류)의 상품 */
function inCategory(categoryId: string): Product[] {
  const rule = mockAutoRules[categoryId];
  if (!rule) return filterByCategory(products, categoryId);
  if (rule.type === "badge") return products.filter((p) => p.badges?.some((b) => b.id === rule.value));
  if (rule.type === "discount") return products.filter((p) => discountRate(p.price, p.salePrice) >= rule.min);
  return products;
}

const sellingOf = (p: Product) => p.salePrice ?? p.price;

/** DB 시드(scripts/seed.ts)에서도 같은 더미 카탈로그를 사용한다. */
export const mockCatalog = { categories, products };

export const mockProvider: CommerceProvider = {
  async getCategories() {
    return categories;
  },
  async getHomeBanners() {
    return homeBanners;
  },
  async getHomeSections() {
    return buildHomeSections(products);
  },
  async getProducts(params) {
    // DB 목록과 같이 품절은 맨 뒤
    return soldOutLast(params?.categoryId ? inCategory(params.categoryId) : products);
  },
  async getProductPage(q) {
    const words = (q.search ?? "").toLowerCase().split(/\s+/).filter(Boolean);
    let list = q.categoryId ? inCategory(q.categoryId) : products;
    if (q.brand) list = list.filter((p) => p.brand === q.brand);
    if (q.search !== undefined) list = words.length ? list.filter((p) => words.every((w) => `${p.name} ${p.brand ?? ""}`.toLowerCase().includes(w))) : [];
    if (q.badge) list = list.filter((p) => p.badges?.some((b) => b.id === q.badge));
    if (q.priceMin != null) list = list.filter((p) => sellingOf(p) >= q.priceMin!);
    if (q.priceMax != null) list = list.filter((p) => sellingOf(p) <= q.priceMax!);
    if (q.inStock) list = list.filter((p) => !p.soldOut);
    if (q.sort === "new") list = [...list].sort((a, b) => Number(b.id) - Number(a.id));
    else if (q.sort === "price_asc") list = [...list].sort((a, b) => sellingOf(a) - sellingOf(b));
    else if (q.sort === "price_desc") list = [...list].sort((a, b) => sellingOf(b) - sellingOf(a));
    // 어떤 정렬이든 품절은 맨 뒤 (DB 목록과 같은 규칙)
    list = soldOutLast(list);
    const size = q.size ?? STORE_PAGE_SIZE;
    const { page, pages } = pageBounds(list.length, q.page ?? 1, size);
    return { products: list.slice((page - 1) * size, page * size), total: list.length, page, pages };
  },
  /** 데모: 같은 분류의 다른 상품 몇 개 (품절은 뒤로) */
  async getRelatedProducts(id) {
    const self = products.find((x) => x.id === id);
    if (!self) return [];
    const list = products.filter((x) => x.id !== id && x.categoryId === self.categoryId);
    return soldOutLast(list).slice(0, 8);
  },
  async getProduct(id) {
    const p = products.find((x) => x.id === id);
    if (!p) return null;
    const seed = demoSeeds[products.indexOf(p)];
    return {
      ...p,
      description: seed.description,
      videoUrl: "",
      images: [demoImages(products.indexOf(p))[1]],
      detailImages: [],
      detailLayout: [],
      showDetailTop: true,
      showDetailBottom: true,
      notice: {},
      optionSubjects: seed.subjects,
      variants: seed.options.map((o, j) => ({
        id: `${p.id}-${j}`,
        optionName: o.values.length ? o.values.join(" / ") : "기본",
        values: o.values,
        price: (p.salePrice ?? p.price) + o.delta,
        stock: o.stock,
      })),
      minQty: seed.minQty,
      maxQty: seed.maxQty,
      shippingType: seed.shippingType ?? "default",
      shippingExtra: seed.shippingExtra,
      supplies: [],
    };
  },
};
