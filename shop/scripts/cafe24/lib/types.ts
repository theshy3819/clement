// Cafe24 Admin API 응답 중 이전에 쓰는 항목만 (2026-09-01 버전). 나머지 항목도 원본 파일에는 그대로 남는다.

export type RawCategory = {
  category_no: number;
  category_depth: number;
  parent_category_no: number;
  category_name: string;
  full_category_no?: Record<string, number | null>;
  full_category_name?: Record<string, string | null>;
  use_display?: string;
  display_order?: number;
};

export type RawVariant = {
  variant_code: string;
  options: { name: string; value: string }[] | null;
  custom_variant_code?: string | null;
  display?: string;
  selling?: string;
  additional_amount?: string | number | null;
  use_inventory?: string;
  quantity?: number | null;
};

export type RawProduct = {
  product_no: number;
  product_code: string;
  custom_product_code?: string | null;
  product_name: string;
  price: string | number;
  retail_price?: string | number | null;
  display?: string;
  selling?: string;
  sold_out?: string;
  summary_description?: string | null;
  simple_description?: string | null;
  description?: string | null;
  detail_image?: string | null;
  created_date?: string | null;
  has_option?: string;
  option_type?: string | null;
  category?: { category_no: number }[] | null;
  variants?: RawVariant[];
  options?: { use_additional_option?: string; additional_options?: unknown[] | null } | null;
  /** 모양이 문서에 분명하지 않아 여러 형태를 받는다: 주소 문자열 또는 { big, medium, small } */
  additionalimages?: (string | { big?: string | null; medium?: string | null; small?: string | null })[] | null;
};

/** 상품별 할인가 (raw/discounts.json). 할인 혜택이 없으면 할인가가 판매가와 같다 */
export type RawDiscount = {
  product_no: number;
  price: string | number;
  discountprice: { pc_discount_price?: string | number | null; mobile_discount_price?: string | number | null; app_discount_price?: string | number | null } | null;
};

export type RawCustomer = {
  member_id: string;
  name?: string | null;
  email?: string | null;
  cellphone?: string | null;
  phone?: string | null;
  created_date?: string | null;
  last_login_date?: string | null;
  available_points?: string | number | null;
  use_blacklist?: string;
  sns_list?: string[] | null;
  /** GET /customers 에서 따로 받아 붙인다 (T/F). 못 받았으면 없음 */
  sms?: string;
  news_mail?: string;
};

export type RawBoard = { board_no: number; board_name: string; board_type?: number | string; use_board?: string };

export type RawArticle = {
  article_no: number;
  parent_article_no?: number | null;
  product_no?: number | null;
  reply_depth?: number | null;
  created_date?: string | null;
  writer?: string | null;
  member_id?: string | null;
  title?: string | null;
  content?: string | null;
  rating?: number | string | null;
  display?: string;
  secret?: string;
  notice?: string;
  deleted?: string;
  attach_file_urls?: { url?: string | null }[] | null;
};

export type RawReviews = { board_no: number; board_name: string; articles: RawArticle[] };
