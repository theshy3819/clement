import type { StoreSort } from "@/lib/product-list";
import type { ProductNotice } from "@/lib/product-notice";
import type { DetailBlock } from "@/lib/detail-layout";

// 화면 컴포넌트가 사용하는 도메인 타입.
// 저장소(DB·mock) 응답 형태와 분리해 두고, 변환은 provider 안에서만 한다.

export type Category = {
  id: string;
  name: string;
  children?: Category[];
  /** 메뉴에서 강조색으로 보일 분류 (categories.accent) */
  accent?: boolean;
};

/** 상품 종류 id. 목록은 설정(productKinds)에서 정한다 (lib/server/settings.ts). 종류마다 사이즈 안내·상품정보제공고시 틀이 붙는다 */
export type ProductKind = string;

/** 상품 사진 위 배지: id 와 찍히는 글자 (쇼핑몰 설정의 배지 목록에서 온다. 색은 레이아웃의 CSS 가 id 로 입힌다) */
export type ProductBadge = { id: string; text: string };

export type Product = {
  id: string;
  name: string;
  kind: ProductKind;
  /** 기본 분류 */
  categoryId: string;
  /** 기본 분류 + 추가 분류 */
  categoryIds: string[];
  /** 정가 */
  price: number;
  /** 지금 판매가가 정가보다 낮을 때의 판매가 (상시 할인가 또는 기간 할인가) */
  salePrice?: number;
  /** 기간 할인 중이면 끝나는 때 (ISO, 끝이 없으면 null). 기간 할인이 아니면 undefined */
  saleEndsAt?: string | null;
  imageUrl?: string;
  /** 이미지가 없을 때 썸네일 배경 톤 (시안용) */
  tone: string;
  /** 설정의 배지 목록에 있는 것만, 목록 순서대로 */
  badges?: ProductBadge[];
  soldOut?: boolean;
  /** 브랜드 (없으면 빈 값) */
  brand?: string;
  /** 상품 문구를 한 줄로 줄인 것 (목록 카드의 상품명 아래). 없으면 undefined */
  phrase?: string;
  /** 전환 썸네일 (2~5장). 있으면 목록·상세 대표 칸에서 imageUrl 대신 2초마다 차례로 보여 준다 */
  slides?: string[];
  /** 가격 문의 상품: 가격 대신 '가격 문의'를 보여 주고 주문을 받지 않는다 */
  priceInquiry?: boolean;
  /** 고객 혜택이 판매가를 정한 상품. 회원 등급 할인이 걸리지 않으므로 등급가를 보여 주지 않는다 (lib/grade-calc.ts) */
  benefitPriced?: boolean;
};

export type ProductVariant = {
  id: string;
  optionName: string;
  /** 선택옵션 단계별 값 (optionSubjects 와 같은 순서). 옵션 없는 상품은 [] */
  values: string[];
  /** 옵션 추가금이 반영된 최종 판매가 */
  price: number;
  stock: number;
};

/** 추가옵션: 본상품과 함께만 살 수 있는 독립 부가상품 */
export type ProductSupply = {
  id: string;
  subject: string;
  item: string;
  /** 이 추가옵션 자체의 가격 */
  price: number;
  stock: number;
};

export type ProductDetail = Product & {
  description: string;
  /** 동영상 주소 (유튜브·비메오·인스타그램). 없으면 "" */
  videoUrl: string;
  /** 대표 이미지(imageUrl) 외 추가 이미지 */
  images: string[];
  /** 상세페이지 본문 이미지 */
  detailImages: string[];
  /** 상세페이지 빌더 블록. 있으면 detailImages 대신 보여 준다 */
  detailLayout: DetailBlock[];
  /** 공통 상단·하단 이미지를 넣을지 */
  showDetailTop: boolean;
  showDetailBottom: boolean;
  /** 상품정보제공고시 (비운 항목은 없음) */
  notice: ProductNotice;
  /** 선택옵션 이름들 (최대 6단). 비어 있으면 옵션 없는 상품 (variants 는 '기본' 1개) */
  optionSubjects: string[];
  variants: ProductVariant[];
  supplies: ProductSupply[];
  /** 한 번에 살 수 있는 최소·최대 수량 (같은 상품의 선택옵션 수량 합계 기준). maxQty 0 = 제한 없음. 없으면 제한 없음 */
  minQty?: number;
  maxQty?: number;
  /** 상품별 배송비 방식과 개별 배송비 (lib/shipping-calc.ts). 없으면 기본 배송비를 따른다 */
  shippingType?: "default" | "free" | "extra";
  shippingExtra?: number;
};

export type Banner = {
  id: string;
  eyebrow?: string;
  title: string;
  subtitle?: string;
  href: string;
  imageUrl?: string;
  /** 큰 배너의 모바일용 이미지 (720×767). 없으면 imageUrl 을 쓴다 */
  mobileImageUrl?: string;
  /** 모션 배너(관리자가 올린 HTML)의 주소. 있으면 이미지 대신 iframe 으로 보여 준다 */
  htmlUrl?: string;
  /** 모바일용 HTML 주소. 없으면 htmlUrl 을 쓴다 */
  mobileHtmlUrl?: string;
  /** 이미지에 글자가 들어 있어 제목·설명을 겹쳐 그리지 않는다 */
  hideText?: boolean;
  /** CSS background (이미지가 없을 때) */
  background: string;
  dark?: boolean;
  /** 문구 가로 정렬 (기본 left) */
  textAlign?: "left" | "center" | "right";
  /** 문구 세로 위치 (기본 auto: 아래. 예전 모양 그대로) */
  textValign?: "auto" | "top" | "middle" | "bottom";
};

export type HomeSection = {
  id: string;
  title: string;
  subtitle?: string;
  layout: "slider" | "grid";
  products: Product[];
  moreHref?: string;
  /** 진열 위 가로 띠 배너 사진 (PC 1920×400). 없으면 글자로 된 기본 띠 */
  bannerImageUrl?: string;
  /** 띠 배너 모바일용 사진 (720×280). 없으면 bannerImageUrl 을 쓴다 */
  bannerMobileImageUrl?: string;
};

/** 고객 화면 상품 목록 한 쪽을 가져오는 조건 (분류 · 브랜드 · 검색어 가운데 하나 + 정렬·필터) */
export type ProductListQuery = {
  categoryId?: string;
  brand?: string;
  /** 검색어 (띄어 쓴 단어가 상품명·브랜드·숨은 검색어에 모두 들어 있는 상품) */
  search?: string;
  sort?: StoreSort;
  priceMin?: number | null;
  priceMax?: number | null;
  inStock?: boolean;
  badge?: string;
  page?: number;
  size?: number;
};

export type ProductPage = {
  products: Product[];
  /** 조건에 맞는 전체 상품 수 */
  total: number;
  /** 범위 안으로 맞춘 쪽 번호 */
  page: number;
  pages: number;
};

export interface CommerceProvider {
  getCategories(): Promise<Category[]>;
  getHomeBanners(): Promise<Banner[]>;
  getHomeSections(): Promise<HomeSection[]>;
  getProducts(params?: { categoryId?: string }): Promise<Product[]>;
  /** 정렬·필터를 적용한 목록 한 쪽 (분류·검색·브랜드 화면) */
  getProductPage(query: ProductListQuery): Promise<ProductPage>;
  getProduct(id: string): Promise<ProductDetail | null>;
  /** 상품 상세의 관련상품 (없으면 빈 배열) */
  getRelatedProducts(id: string): Promise<Product[]>;
}
