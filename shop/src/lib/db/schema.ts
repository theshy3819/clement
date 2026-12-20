import { sql } from "drizzle-orm";
import type { ProductNotice } from "@/lib/product-notice";
import type { DetailBlock } from "@/lib/detail-layout";
import type { CancelSnapshot, CardAttempts } from "@/lib/shop-types";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  serial,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  type AnyPgColumn,
  uuid,
} from "drizzle-orm/pg-core";

// 금액은 모두 원 단위 정수(integer). 부동소수점 금지.

export const productStatus = pgEnum("product_status", ["active", "hidden", "soldout"]);
/**
 * 주문 상태: pending_payment 주문 · paid 입금 · preparing 준비 · shipped 배송 · delivered 완료 · cancelled 취소.
 * expired·returned 는 예전 값이라 더 쓰지 않는다 (Postgres enum 값은 지울 수 없어 남겨 둠).
 */
export const orderStatus = pgEnum("order_status", [
  "pending_payment",
  "paid",
  "preparing",
  "shipped",
  "delivered",
  "cancelled",
  "expired",
  "returned",
]);

/** 주문상품 상태: 주문 상태 6가지 + returned 반품 · soldout 품절 · exchanged 교환 */
export const ITEM_STATUSES = ["pending_payment", "paid", "preparing", "shipped", "delivered", "cancelled", "returned", "soldout", "exchanged"] as const;

export type CategoryAutoRule =
  | { type: "badge"; value: string }
  | { type: "discount"; min: number }
  | { type: "bestseller"; days: number }
  | { type: "new"; days: number };

/** 2단계 트리 (parentId 가 null 이면 대분류). id 는 주소(/category/<id>)에 쓰이므로 만든 뒤 바꾸지 않는다 */
export const categories = pgTable("categories", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  parentId: text("parent_id").references((): AnyPgColumn => categories.id),
  sort: integer("sort").notNull().default(0),
  /** false 면 쇼핑몰 메뉴에서 숨긴다 (상품은 그대로) */
  visible: boolean("visible").notNull().default(true),
  /**
   * 자동 분류 규칙. 값이 있으면 상품을 직접 넣지 않고 규칙으로 채운다.
   * { type: "badge", value } | { type: "discount", min } | { type: "bestseller", days } | { type: "new", days }
   */
  autoRule: jsonb("auto_rule").$type<CategoryAutoRule>(),
  /** 메뉴에서 강조색으로 보일지 (세일·기획전 같은 분류) */
  accent: boolean("accent").notNull().default(false),
});

export const products = pgTable(
  "products",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    /** 자체 상품코드 (선택, 쇼핑몰 안에서 하나뿐). 엑셀로 다시 올리면 이 코드로 기존 상품을 찾아 수정한다 */
    code: text("code"),
    /** 상품 종류. 목록은 설정(productKinds)에서 정한다. 종류마다 사이즈 안내·상품정보제공고시 틀이 달라진다 */
    kind: text("kind").notNull().default("general"),
    categoryId: text("category_id")
      .notNull()
      .references(() => categories.id),
    price: integer("price").notNull(),
    salePrice: integer("sale_price"),
    description: text("description").notNull().default(""),
    imageUrl: text("image_url"),
    /** 상세 페이지 추가 이미지 (대표 이미지는 imageUrl) */
    images: text("images").array().notNull().default(sql`'{}'::text[]`),
    /** 상세페이지 본문 이미지 (위에서 아래로 이어 붙여 보인다) */
    detailImages: text("detail_images").array().notNull().default(sql`'{}'::text[]`),
    /**
     * 전환 썸네일: 2~5장이면 목록 카드와 상세 대표 칸에서 2초마다 차례로 바꿔 보여 준다 (components/product/ThumbImage.tsx).
     * 비어 있으면 대표 이미지(imageUrl) 그대로. 움짤(GIF)보다 가볍다 — 작은 정지 사진 몇 장만 받는다
     */
    thumbSlides: text("thumb_slides").array().notNull().default(sql`'{}'::text[]`),
    /** 상세페이지 빌더로 만든 블록 목록 (사진·글·여백·구분선, lib/detail-layout.ts). 있으면 detailImages 대신 이것을 보여 준다 */
    detailLayout: jsonb("detail_layout").$type<DetailBlock[]>().notNull().default([]),
    /** 상세페이지 공통 상단·하단 이미지(detail_blocks)를 이 상품에 넣을지. 기본은 넣음 */
    showDetailTop: boolean("show_detail_top").notNull().default(true),
    showDetailBottom: boolean("show_detail_bottom").notNull().default(true),
    tone: text("tone").notNull().default("#EEEEEE"),
    /** 상품유형(배지) id 목록. 쓸 수 있는 배지는 쇼핑몰 설정의 badges (lib/badges.ts) */
    badges: text("badges").array().notNull().default(sql`'{}'::text[]`),
    /** 선택옵션 이름들 (최대 6단). 비어 있으면 옵션 없는 상품('기본' 1개) */
    optionSubjects: text("option_subjects").array().notNull().default(sql`'{}'::text[]`),
    /**
     * 기간 할인: none · amount(정가에서 N원) · percent(정가에서 N%).
     * 판매가 컬럼을 덮어쓰지 않고 읽을 때 계산한다 (lib/pricing.ts). 기간 밖이면 salePrice(상시 할인가)가 쓰인다.
     */
    saleType: text("sale_type").notNull().default("none"),
    saleValue: integer("sale_value").notNull().default(0),
    saleStart: timestamp("sale_start", { withTimezone: true }),
    saleEnd: timestamp("sale_end", { withTimezone: true }),
    /**
     * 고객 혜택(benefits) 할인을 받지 않는 상품. 켜면 혜택 대상(전체·분류·특정 상품)이어도
     * 자체 판매가(기간 할인 · 상시 할인가 · 정가)로만 판다. 거르는 곳은 lib/server/benefits.ts getBenefitRules 한 곳
     */
    benefitExcluded: boolean("benefit_excluded").notNull().default(false),
    /** 상품정보제공고시 { material, color, size, ... } (lib/product-notice.ts). 비운 항목은 쇼핑몰에서 '상세페이지 참조' */
    notice: jsonb("notice").$type<ProductNotice>().notNull().default({}),
    status: productStatus("status").notNull().default("active"),
    sort: integer("sort").notNull().default(0),
    /** 브랜드. 브랜드 모아보기 키 */
    brand: text("brand").notNull().default(""),
    /** 동영상 주소 → 상세 설명 위에 넣는다 */
    videoUrl: text("video_url").notNull().default(""),
    /**
     * 검색어 (쉼표로 여러 개). 쇼핑몰 화면에는 보이지 않고 검색에만 쓴다 (lib/product-keywords.ts).
     * brandKeywords 는 브랜드를 달리 부르는 말, keywords 는 그 밖의 검색어
     */
    brandKeywords: text("brand_keywords").notNull().default(""),
    keywords: text("keywords").notNull().default(""),
    /** 이전 쇼핑몰에서 옮겨 온 상품의 원래 번호 ("출처:번호"). 다시 가져올 때 찾는 키이자 예전 상품 주소 연결용 */
    externalId: text("external_id").unique(),
    /** 한 번에 살 수 있는 최소 수량 */
    minQty: integer("min_qty").notNull().default(1),
    /** 한 번에 살 수 있는 최대 수량. 0 = 제한 없음 */
    maxQty: integer("max_qty").notNull().default(0),
    /** 쿠폰을 쓸 수 없는 상품 */
    couponExcluded: boolean("coupon_excluded").notNull().default(false),
    /** 비과세(면세) 상품 */
    taxFree: boolean("tax_free").notNull().default(false),
    /** 가격을 보여 주지 않고 문의로 받는 상품 (주문 불가) */
    priceInquiry: boolean("price_inquiry").notNull().default(false),
    /** 해외배송 상품. 주문에 하나라도 있으면 통관부호를 받는다 */
    overseas: boolean("overseas").notNull().default(false),
    /**
     * 상품별 배송비: default 쇼핑몰 기본 배송비를 따름 · free 무료배송 상품 · extra 개별 배송비 추가.
     * 계산은 lib/shipping-calc.ts 한 곳 (장바구니·주문 생성·주문 금액 다시 계산이 같이 쓴다)
     */
    shippingType: text("shipping_type").notNull().default("default"),
    /** 개별 배송비 (shippingType 이 extra 일 때만 쓴다). 주문 줄마다 한 번, 수량과 상관없이 붙는다 */
    shippingExtra: integer("shipping_extra").notNull().default(0),
    /** 관리자 메모 (고객에게 보이지 않음) */
    adminMemo: text("admin_memo").notNull().default(""),
    /** 휴지통에 넣은 시각. 넣을 때 status 도 hidden 으로 바꿔 쇼핑몰에서 빠지고, 관리자 목록은 이 값으로 거른다 (lib/server/admin/products.ts 휴지통) */
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("products_category_idx").on(t.categoryId),
    index("products_brand_idx").on(t.brand),
    uniqueIndex("products_code_uq").on(t.code),
    check("products_price_check", sql`${t.price} >= 0 AND (${t.salePrice} IS NULL OR ${t.salePrice} >= 0)`),
    check("products_sale_price_check", sql`${t.salePrice} IS NULL OR ${t.salePrice} < ${t.price}`),
    check(
      "products_period_sale_check",
      sql`(${t.saleType} = 'none') OR (${t.saleType} = 'amount' AND ${t.saleValue} > 0) OR (${t.saleType} = 'percent' AND ${t.saleValue} BETWEEN 1 AND 99)`,
    ),
    check("products_option_subjects_check", sql`cardinality(${t.optionSubjects}) <= 6`),
    check("products_qty_check", sql`${t.minQty} >= 1 AND (${t.maxQty} = 0 OR ${t.maxQty} >= ${t.minQty})`),
    check("products_shipping_check", sql`${t.shippingType} IN ('default','free','extra') AND ${t.shippingExtra} >= 0`),
  ],
);

/** 추가 분류. 기본 분류는 products.category_id, 여기에는 그 밖의 분류만 둔다 */
export const productCategories = pgTable(
  "product_categories",
  {
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    categoryId: text("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "cascade" }),
    sort: integer("sort").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.productId, t.categoryId] }), index("product_categories_category_idx").on(t.categoryId)],
);

/**
 * 관련상품. 상품 수정 화면에서 직접 고르고, 상품 상세에 보인다.
 * 양방향: A 에 B 를 넣으면 (A,B) 와 (B,A) 두 줄이 생긴다. sort 는 product_id 쪽 화면에서의 순서라 상품마다 따로다
 */
export const productRelations = pgTable(
  "product_relations",
  {
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    relatedId: integer("related_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    sort: integer("sort").notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.productId, t.relatedId] }),
    index("product_relations_related_idx").on(t.relatedId),
    check("product_relations_self_check", sql`${t.productId} <> ${t.relatedId}`),
  ],
);

/**
 * 옵션 단위 재고.
 * - kind 'option' 선택옵션: optionValues = 단계별 값 (optionSubjects 와 같은 개수), optionName = 값들을 ' / ' 로 이은 것.
 *   옵션이 없는 상품은 optionValues 가 빈 '기본' 1개. priceDelta = 판매가에 더하는 추가금.
 * - kind 'supply' 추가옵션: optionValues = [추가옵션명, 항목], optionName = '추가옵션명: 항목'. priceDelta = 그 자체 판매가(절대 금액).
 * active=false 는 '미노출'. 옵션 목록에서 삭제한 것은 deletedAt 으로 구분한다 (주문 내역·재고 복원 때문에 줄은 지우지 않는다).
 */
export const productVariants = pgTable(
  "product_variants",
  {
    id: serial("id").primaryKey(),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    kind: text("kind").notNull().default("option"),
    optionName: text("option_name").notNull(),
    optionValues: text("option_values").array().notNull().default(sql`'{}'::text[]`),
    sku: text("sku"),
    stock: integer("stock").notNull().default(0),
    /** 재고 사용 여부. false 면 재고를 따지지 않는다: 품절되지 않고, 주문·배송에도 창고재고가 줄지 않는다 (lib/server/stock.ts) */
    trackStock: boolean("track_stock").notNull().default(true),
    /** 재고 통보수량: 가용재고가 이 수 이하면 관리자 화면에 '재고 부족' */
    notifyQty: integer("notify_qty").notNull().default(3),
    priceDelta: integer("price_delta").notNull().default(0),
    active: boolean("active").notNull().default(true),
    /**
     * 관리자가 옵션 목록에서 삭제한 시각. 주문 내역·매출 통계가 이 줄을 가리키므로 지우지 않고 남긴다 (active 도 false).
     * 상품 수정 화면에 다시 나오지 않는다. 같은 옵션을 다시 만들면 이 줄을 되살린다 (null)
     */
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    sort: integer("sort").notNull().default(0),
  },
  (t) => [
    uniqueIndex("variants_product_option_uq").on(t.productId, t.kind, t.optionName),
    check("variants_kind_check", sql`${t.kind} IN ('option','supply')`),
    check("variants_supply_price_check", sql`${t.kind} = 'option' OR ${t.priceDelta} >= 0`),
  ],
);

export const carts = pgTable(
  "carts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** 회원 장바구니면 회원 id (로그인하면 붙고, 로그아웃하면 쿠키만 지워 다음 로그인 때 다시 찾는다). 비회원은 null */
    customerId: integer("customer_id").references((): AnyPgColumn => customers.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("carts_customer_uq").on(t.customerId)],
);

export const cartItems = pgTable(
  "cart_items",
  {
    id: serial("id").primaryKey(),
    cartId: uuid("cart_id")
      .notNull()
      .references(() => carts.id, { onDelete: "cascade" }),
    variantId: integer("variant_id")
      .notNull()
      .references(() => productVariants.id, { onDelete: "cascade" }),
    quantity: integer("quantity").notNull(),
  },
  (t) => [
    uniqueIndex("cart_items_cart_variant_uq").on(t.cartId, t.variantId),
    check("cart_items_qty_check", sql`${t.quantity} > 0`),
  ],
);

export const orders = pgTable(
  "orders",
  {
    id: serial("id").primaryKey(),
    orderNo: text("order_no").notNull().unique(),
    status: orderStatus("status").notNull().default("pending_payment"),
    cartId: uuid("cart_id"),
    /** 회원 주문이면 회원 id. 비회원 주문은 null (주문번호+휴대폰으로 조회) */
    customerId: integer("customer_id").references((): AnyPgColumn => customers.id, { onDelete: "set null" }),

    ordererName: text("orderer_name").notNull(),
    ordererPhone: text("orderer_phone").notNull(), // 숫자만 저장
    ordererEmail: text("orderer_email"),

    recipientName: text("recipient_name").notNull(),
    recipientPhone: text("recipient_phone").notNull(),
    zipcode: text("zipcode").notNull(),
    address1: text("address1").notNull(),
    address2: text("address2").notNull().default(""),
    deliveryMemo: text("delivery_memo").notNull().default(""),
    /** 개인통관고유부호 (P + 숫자 12자리). 해외배송 상품 통관용. 안 적었으면 빈 문자열 */
    customsCode: text("customs_code").notNull().default(""),

    subtotal: integer("subtotal").notNull(),
    /** 기본 배송비 + 도서산간 추가배송비 */
    shippingFee: integer("shipping_fee").notNull(),
    /** shippingFee 중 도서산간 추가배송비 */
    remoteFee: integer("remote_fee").notNull().default(0),
    /** 주문 당시 배송비 정책 { baseFee, freeThreshold, returnFee }. 정책이 바뀌어도 이 주문의 환불 계산은 당시 기준 */
    shippingPolicy: jsonb("shipping_policy"),
    /** 할인 합계 = 쿠폰 할인 + 사용 적립금 */
    discount: integer("discount").notNull().default(0),
    couponDiscount: integer("coupon_discount").notNull().default(0),
    pointsUsed: integer("points_used").notNull().default(0),
    /**
     * 주문 당시 회원 등급 할인 합계 (표시용). 등급 할인은 주문상품 단가(unitPrice)에 이미 들어 있어 subtotal 은 할인 뒤 금액이다.
     * 할인 전 상품 금액 = subtotal + gradeDiscount
     */
    gradeDiscount: integer("grade_discount").notNull().default(0),
    /** 주문 당시 회원 등급의 구매 적립률 (1/100 %. 150 = 1.5%). 배송완료 때 이 비율로 적립한다. 0 = 적립 없음 */
    pointRateBp: integer("point_rate_bp").notNull().default(0),
    /** 쓴 쿠폰 (회원 보유 쿠폰) */
    customerCouponId: integer("customer_coupon_id").references((): AnyPgColumn => customerCoupons.id, { onDelete: "set null" }),
    /** 주문 당시 결제할 금액 (바뀌지 않는다. 이후 처리는 아래 금액 칸으로) */
    total: integer("total").notNull(),

    // ---- 금액 칸 (lib/server/order-amounts.ts 에서 다시 계산) ----
    /** 받은 금액 (무통장 입금액 / 카드 승인액) */
    receiptPrice: integer("receipt_price").notNull().default(0),
    /** 취소·반품·품절 상품 금액 */
    cancelPrice: integer("cancel_price").notNull().default(0),
    /** 환불한 금액 (관리자가 환불 후 입력) */
    refundPrice: integer("refund_price").notNull().default(0),
    /** 미수금. 음수면 돌려줘야 할 금액 */
    misu: integer("misu").notNull().default(0),
    /** 추가 배송비 (교환 배송비·수수료 누적, 고객 부담). 미수금 계산에 더한다 */
    extraFee: integer("extra_fee").notNull().default(0),
    /**
     * 교환으로 바뀐 상품금액 누적 (교환 전 − 교환 상품). 배송비(무료배송 기준)는 '정상 상품 + 이 값'으로 계산해
     * 교환 때문에 기본 배송비가 갑자기 붙거나 빠지지 않게 한다
     */
    exchangeAdjust: integer("exchange_adjust").notNull().default(0),
    /** 카드 승인은 됐는데 재고가 없어 입금 처리하지 못한 주문 (관리자가 환불해야 함) */
    refundNeeded: boolean("refund_needed").notNull().default(false),
    /**
     * 카드 결제창을 연 기록 (결제 경로별). 결제 확인 때 '연 적 있는 수단·금액'과 대조한다.
     * null = 이 칸이 생기기 전 주문(대조하지 않음). closed = 관리자가 정리를 끝내 게이트 결과를 더 보지 않는 주문
     */
    cardAttempts: jsonb("card_attempts").$type<CardAttempts>(),
    /** 결제 확인 필요 사유. 값이 있으면 자동 입금·자동 취소를 멈추고 관리자가 확인한다 */
    payIssue: text("pay_issue"),

    /** 결제수단 코드 (bank 무통장입금 · card 카드 …). 값은 DB 제약이 아니라 서버 검증(zod)으로 거른다 */
    paymentMethod: text("payment_method").notNull().default("bank"),
    /** 결제 공급자 (bank · mock · toss …). lib/server/payments. null = 이 칸이 생기기 전 방식 */
    paymentProvider: text("payment_provider"),
    /** 주문 때 재고를 미리 잡았는지. false 면 결제가 확인될 때 재고를 잡는다 (lib/server/stock.ts) */
    stockHeld: boolean("stock_held").notNull().default(true),
    /** 무통장입금: 입금자명 */
    depositorName: text("depositor_name"),
    /** 무통장입금: 주문 당시 안내한 계좌 { bankName, accountNo, holder }. 설정이 바뀌어도 이 주문은 당시 계좌로 안내 */
    bankAccount: jsonb("bank_account"),

    /** 가장 최근 운송장. 상품별 운송장(order_items)이 정본이다 */
    carrier: text("carrier"),
    trackingNo: text("tracking_no"),
    cancelReason: text("cancel_reason"),
    /** 취소 직전 상태 (취소 철회 때 그대로 되돌린다). 철회하면 null. lib/server/order-withdraw.ts */
    cancelSnapshot: jsonb("cancel_snapshot").$type<CancelSnapshot>(),
    adminMemo: text("admin_memo").notNull().default(""),

    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    /** 주문할 때의 방문자 정보 { fbp, fbc, ip, ua, url }. 결제 확정 때 메타 전환 API 로 구매를 보낼 때 쓴다 (lib/server/meta-capi.ts) */
    tracking: jsonb("tracking").$type<{ fbp?: string; fbc?: string; ip?: string; ua?: string; url?: string }>(),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    shippedAt: timestamp("shipped_at", { withTimezone: true }),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("orders_status_expires_idx").on(t.status, t.expiresAt),
    index("orders_phone_idx").on(t.ordererPhone),
    index("orders_created_idx").on(t.createdAt),
    index("orders_customer_idx").on(t.customerId, t.createdAt),
    index("orders_status_created_idx").on(t.status, t.createdAt),
    check("orders_amounts_check", sql`${t.receiptPrice} >= 0 AND ${t.cancelPrice} >= 0 AND ${t.refundPrice} >= 0`),
    check("orders_extra_fee_check", sql`${t.extraFee} >= 0`),
    check("orders_total_check", sql`${t.total} = ${t.subtotal} + ${t.shippingFee} - ${t.discount} AND ${t.total} >= 0`),
    check(
      "orders_discount_check",
      sql`${t.discount} = ${t.couponDiscount} + ${t.pointsUsed} AND ${t.couponDiscount} >= 0 AND ${t.pointsUsed} >= 0`,
    ),
  ],
);

/** 주문 시점 스냅샷: 상품명·가격이 나중에 바뀌어도 주문 내역은 그대로 남는다. */
export const orderItems = pgTable(
  "order_items",
  {
  id: serial("id").primaryKey(),
  orderId: integer("order_id")
    .notNull()
    .references(() => orders.id, { onDelete: "cascade" }),
  productId: integer("product_id").notNull(),
  variantId: integer("variant_id").notNull(),
  productName: text("product_name").notNull(),
  optionName: text("option_name").notNull(),
  unitPrice: integer("unit_price").notNull(),
  quantity: integer("quantity").notNull(),
  lineTotal: integer("line_total").notNull(),
  /** 상품별 상태 (ITEM_STATUSES) */
  status: text("status").notNull().default("pending_payment"),
  /** 창고재고에서 실제로 뺐는지. 배송 전환 때 true */
  stockUsed: boolean("stock_used").notNull().default(false),
  /**
   * 이 상품이 나간 운송장. 상품이 따로 나가는 주문(부분 출고)은 상품마다 다르다.
   * orders 의 carrier·trackingNo 는 가장 최근 운송장
   */
  carrier: text("carrier"),
  trackingNo: text("tracking_no"),
  shippedAt: timestamp("shipped_at", { withTimezone: true }),
  /** 주문 쿠폰 할인 중 이 상품 몫 (부분 취소 환불 계산용) */
  couponDiscount: integer("coupon_discount").notNull().default(0),
  /** 회원 등급 할인 (개당). unitPrice 는 이 금액을 뺀 값이다. 무료배송 기준은 할인 전 금액(unitPrice + gradeDiscount)으로 본다 */
  gradeDiscount: integer("grade_discount").notNull().default(0),
  /**
   * 단가 중 선택옵션 추가금 (주문 당시, 할인 반영). 판매가 = unitPrice − optionPrice.
   * 값이 없는 주문상품은 null (교환 때 지금 옵션 추가금으로 추정한다). 추가옵션 줄은 0
   */
  optionPrice: integer("option_price"),
  /** 주문 당시 상품의 배송비 방식 (default · free · extra). 상품 설정이 바뀌어도 이 주문의 배송비는 당시 기준 (lib/shipping-calc.ts) */
  shippingType: text("shipping_type").notNull().default("default"),
  /** 주문 당시 이 줄에 붙은 개별 배송비 (줄마다 한 번). 추가옵션 줄과 교환으로 생긴 줄은 0 */
  shippingExtra: integer("shipping_extra").notNull().default(0),
  /** 교환 처리 창으로 교환한 줄이면 그 교환 접수 (order_exchanges) */
  exchangeId: integer("exchange_id").references((): AnyPgColumn => orderExchanges.id, { onDelete: "set null" }),
  /**
   * old = 교환 전 상품 (상태 exchanged, 금액 합계에서 빠진다) · new = 교환 상품 (새로 보낼 줄).
   * null 인 exchanged 줄은 '상태만 교환'으로 남은 줄이라 정상 금액으로 센다
   */
  exchangeRole: text("exchange_role"),
  },
  (t) => [
    index("order_items_order_idx").on(t.orderId),
    index("order_items_tracking_idx").on(t.trackingNo),
    index("order_items_reserve_idx").on(t.variantId, t.stockUsed, t.status),
    check("order_items_status_check", sql`${t.status} IN ('pending_payment','paid','preparing','shipped','delivered','cancelled','returned','soldout','exchanged')`),
    check("order_items_qty_check", sql`${t.quantity} > 0`),
    check("order_items_exchange_role_check", sql`${t.exchangeRole} IS NULL OR ${t.exchangeRole} IN ('old','new')`),
    check("order_items_exchange_old_check", sql`${t.exchangeRole} IS DISTINCT FROM 'old' OR ${t.status} = 'exchanged'`),
    check("order_items_shipping_check", sql`${t.shippingType} IN ('default','free','extra') AND ${t.shippingExtra} >= 0`),
  ],
);

/**
 * 교환 접수 (관리자 교환 처리 창). 교환 전 줄은 지우지 않고 상태 exchanged + exchange_role old,
 * 교환 상품은 같은 주문에 새 줄(exchange_role new)로 들어간다. 금액은 모두 원 단위.
 * 관리자가 처리한 교환의 기록이다. 고객이 낸 교환 신청(claims)이 생기면 승인할 때 이 기록을 만들고 신청이 이 기록을 가리키게 한다.
 */
export const orderExchanges = pgTable(
  "order_exchanges",
  {
    id: serial("id").primaryKey(),
    orderId: integer("order_id")
      .notNull()
      .references((): AnyPgColumn => orders.id, { onDelete: "cascade" }),
    /** 교환 처리 창을 열 때 만든 일회용 키. 같은 키로 두 번 접수되지 않는다 */
    requestKey: text("request_key").notNull(),
    /** same 동일상품 · other 다른 상품 · mixed 둘 다 */
    mode: text("mode").notNull(),
    /** 교환 전 상품금액 (주문상품 단가 × 교환수량) */
    beforeAmount: integer("before_amount").notNull(),
    /** 교환 상품금액 */
    afterAmount: integer("after_amount").notNull(),
    /** 교환 상품으로 옮긴 상품별 할인 (상품 쿠폰 몫, 화면 표시용. 쿠폰은 주문에 그대로 남는다) */
    discountMoved: integer("discount_moved").notNull().default(0),
    /** 옮기지 못한 할인 (교환 상품 금액이 작아 주문 쿠폰이 줄어든 몫) */
    discountLost: integer("discount_lost").notNull().default(0),
    /** 교환 배송비·수수료 (고객 부담) */
    fee: integer("fee").notNull().default(0),
    /** 결제 예정 차액: 양수 = 고객 추가 결제, 음수 = 환불 */
    diff: integer("diff").notNull(),
    /** 돌아온 상품을 재고에 다시 더했는지 */
    restock: boolean("restock").notNull().default(false),
    /** 교환 전 상품이 나갔던 택배사·운송장 (교환 상품은 새 운송장으로 보낸다). 여러 운송장이면 가장 최근 것 */
    prevCarrier: text("prev_carrier"),
    prevTrackingNo: text("prev_tracking_no"),
    memo: text("memo").notNull().default(""),
    adminId: integer("admin_id").references((): AnyPgColumn => adminUsers.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("order_exchanges_order_idx").on(t.orderId),
    uniqueIndex("order_exchanges_request_key_uq").on(t.requestKey),
    check("order_exchanges_mode_check", sql`${t.mode} IN ('same','other','mixed')`),
    check("order_exchanges_amounts_check", sql`${t.beforeAmount} >= 0 AND ${t.afterAmount} >= 0 AND ${t.fee} >= 0 AND ${t.discountMoved} >= 0 AND ${t.discountLost} >= 0`),
  ],
);

/** 교환 접수의 상품 줄 (old 교환 전 · new 교환 상품). 주문상품이 나중에 바뀌어도 접수 당시 내용이 남는다 */
export const orderExchangeItems = pgTable(
  "order_exchange_items",
  {
    id: serial("id").primaryKey(),
    exchangeId: integer("exchange_id")
      .notNull()
      .references(() => orderExchanges.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    /** old: 교환 전 상품이 된 주문상품 줄 · new: 새로 만든 교환 상품 줄 */
    orderItemId: integer("order_item_id"),
    productId: integer("product_id").notNull(),
    variantId: integer("variant_id").notNull(),
    productName: text("product_name").notNull(),
    optionName: text("option_name").notNull(),
    unitPrice: integer("unit_price").notNull(),
    quantity: integer("quantity").notNull(),
    /** new 줄: 교환 전 상품과 같은 상품으로 바꾼 것인지 */
    sameProduct: boolean("same_product").notNull().default(false),
    /** old 줄: 교환 전 상품이 나갔던 운송장 (안 나간 상품이면 null) */
    carrier: text("carrier"),
    trackingNo: text("tracking_no"),
  },
  (t) => [
    index("order_exchange_items_exchange_idx").on(t.exchangeId),
    check("order_exchange_items_role_check", sql`${t.role} IN ('old','new')`),
    check("order_exchange_items_qty_check", sql`${t.quantity} > 0`),
  ],
);

export const payments = pgTable(
  "payments",
  {
  id: serial("id").primaryKey(),
  orderId: integer("order_id")
    .notNull()
    .references(() => orders.id),
  provider: text("provider").notNull(), // 결제 공급자 (toss · mock …) 또는 수단 코드 (관리자 입금 처리 기록)
  /** 공급자가 준 결제 키. 같은 공급자 안에서만 겹치지 않는다 */
  paymentKey: text("payment_key").notNull(),
  /** 이 결제를 만든 결제 시도 (관리자 입금 처리 기록은 null). 시도 하나에 결제 하나 */
  paymentAttemptId: integer("payment_attempt_id")
    .references((): AnyPgColumn => paymentAttempts.id, { onDelete: "restrict" })
    .unique(),
  method: text("method"),
  amount: integer("amount").notNull(),
  status: text("status").notNull(),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  /** 지금까지 환불된 금액 합계 (부분취소 대비). 건별 내역은 payment_cancels */
  cancelledAmount: integer("cancelled_amount").notNull().default(0),
  cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
  raw: jsonb("raw"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("payments_order_idx").on(t.orderId),
    uniqueIndex("payments_provider_key_uq").on(t.provider, t.paymentKey),
    check("payments_cancelled_amount_check", sql`${t.cancelledAmount} >= 0 AND ${t.cancelledAmount} <= ${t.amount}`),
  ],
);

// ---- 관리자 ----

export const adminRole = pgEnum("admin_role", ["owner", "staff"]);

export const adminUsers = pgTable("admin_users", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(), // 소문자로 저장
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(), // scrypt$N$r$p$salt$hash
  role: adminRole("role").notNull().default("staff"),
  /** 직원 메뉴별 권한 { orders: "read" | "write", ... }. 대표(owner)는 보지 않는다. lib/admin-permissions.ts */
  permissions: jsonb("permissions").$type<Record<string, "read" | "write">>().notNull().default({}),
  active: boolean("active").notNull().default(true),
  failedLogins: integer("failed_logins").notNull().default(0),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** 세션 토큰 원문은 쿠키에만 있고, DB 에는 SHA-256 해시만 저장한다. */
export const adminSessions = pgTable(
  "admin_sessions",
  {
    tokenHash: text("token_hash").primaryKey(),
    adminId: integer("admin_id")
      .notNull()
      .references(() => adminUsers.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("admin_sessions_admin_idx").on(t.adminId)],
);

/** 누가 언제 무엇을 바꿨는지 남기는 작업 기록 */
export const adminLogs = pgTable(
  "admin_logs",
  {
    id: serial("id").primaryKey(),
    adminId: integer("admin_id").references(() => adminUsers.id, { onDelete: "set null" }),
    action: text("action").notNull(), // product.create, order.ship ...
    target: text("target").notNull(), // product:12, order:20261208-XXXX
    detail: jsonb("detail"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("admin_logs_target_idx").on(t.target),
    index("admin_logs_admin_idx").on(t.adminId, t.createdAt),
    index("admin_logs_created_idx").on(t.createdAt),
  ],
);

// ---- 결제·주문 기록 ----

/** 주문 상태 변경 이력: 고객 결제·취소, 시간 만료, 관리자 처리까지 모두 남긴다. */
export const orderStatusHistory = pgTable(
  "order_status_history",
  {
    id: serial("id").primaryKey(),
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    fromStatus: orderStatus("from_status"),
    toStatus: orderStatus("to_status").notNull(),
    actor: text("actor").notNull(), // customer | system | admin
    adminId: integer("admin_id").references(() => adminUsers.id, { onDelete: "set null" }),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("order_status_history_order_idx").on(t.orderId)],
);

// ---- 회원 ----

export const customers = pgTable("customers", {
  id: serial("id").primaryKey(),
  email: text("email").unique(), // 소문자로 저장. 탈퇴 시 익명화. 카카오로 가입하고 카카오가 이메일을 주지 않았으면 null
  passwordHash: text("password_hash").notNull(),
  name: text("name").notNull(),
  phone: text("phone").notNull(), // 숫자만
  // 동의 시각 (개인정보보호법상 동의 사실을 남겨 둔다)
  termsAgreedAt: timestamp("terms_agreed_at", { withTimezone: true }).notNull(),
  privacyAgreedAt: timestamp("privacy_agreed_at", { withTimezone: true }).notNull(),
  // 선택. 이메일·문자 중 하나라도 동의한 가장 이른 시각 (null 이면 둘 다 미동의). 예전에는 이 칸 하나뿐이었다:
  // 이 칸만 채워진 회원은 둘 다 동의한 것으로 읽는다 (lib/marketing-consent.ts)
  marketingAgreedAt: timestamp("marketing_agreed_at", { withTimezone: true }),
  marketingEmailAgreedAt: timestamp("marketing_email_agreed_at", { withTimezone: true }), // 이메일 수신 동의 시각
  marketingSmsAgreedAt: timestamp("marketing_sms_agreed_at", { withTimezone: true }), // 문자 수신 동의 시각
  failedLogins: integer("failed_logins").notNull().default(0),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  /** 관리자 메모 (고객에게 보이지 않음) */
  adminMemo: text("admin_memo").notNull().default(""),
  /** 탈퇴 시각. 주문 기록 보관 의무 때문에 행은 남기고 개인정보만 지운다 */
  withdrawnAt: timestamp("withdrawn_at", { withTimezone: true }),
  /** 카카오 회원번호. 카카오로 가입했거나 연결한 계정. 탈퇴하면 지운다 */
  kakaoId: text("kakao_id").unique(),
  /** 닉네임. 가입 때 비워 두면 아무 말 + 영문·숫자로 만든다. 이 기능 전에 가입한 회원은 null */
  nickname: text("nickname").unique(),
  /** 이전 쇼핑몰에서 옮겨 온 회원의 원래 아이디 ("출처:아이디"). 다시 가져올 때 찾는 키. 탈퇴하면 지운다 */
  externalId: text("external_id").unique(),
  /** 회원 등급 (customer_grades). null = 등급 없음 */
  gradeId: integer("grade_id").references((): AnyPgColumn => customerGrades.id, { onDelete: "set null" }),
  /** 관리자가 등급을 직접 정했다. true 면 자동 등급 산정(주문 완료·환불·매일 점검)이 이 회원의 등급을 바꾸지 않는다 */
  gradeLocked: boolean("grade_locked").notNull().default(false),
  /** 생일 (YYYY-MM-DD). 선택 수집 */
  birthday: text("birthday"),
  /** 관리자가 이용을 막은 시각. 값이 있으면 로그인·주문을 받지 않는다 */
  blockedAt: timestamp("blocked_at", { withTimezone: true }),
});

/**
 * 카카오 로그인 뒤 아직 가입을 끝내지 않은 사람 (약관 동의·이름·연락처 입력 전).
 * 브라우저에는 토큰만 쿠키로 주고, 카카오에서 받은 정보는 여기 둔다. 30분 뒤 버린다.
 */
export const socialSignups = pgTable("social_signups", {
  tokenHash: text("token_hash").primaryKey(),
  provider: text("provider").notNull(), // 'kakao'
  providerId: text("provider_id").notNull(),
  email: text("email").notNull().default(""),
  name: text("name").notNull().default(""),
  phone: text("phone").notNull().default(""),
  next: text("next").notNull().default("/"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

export const customerSessions = pgTable(
  "customer_sessions",
  {
    tokenHash: text("token_hash").primaryKey(),
    customerId: integer("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("customer_sessions_customer_idx").on(t.customerId)],
);

// ---- 리뷰 ----

/** pending 승인 대기 (승인제일 때 새 후기) · visible 노출 · hidden 숨김 */
export const reviewStatus = pgEnum("review_status", ["visible", "hidden", "pending"]);

/** 구매 후기. 배송 완료된 주문 상품 하나당 리뷰 하나 */
export const reviews = pgTable(
  "reviews",
  {
    id: serial("id").primaryKey(),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    customerId: integer("customer_id").references(() => customers.id, { onDelete: "set null" }),
    orderItemId: integer("order_item_id")
      .unique()
      .references(() => orderItems.id, { onDelete: "set null" }),
    /** 작성 시점 이름 (화면에는 '김**' 처럼 가려서 보여준다) */
    authorName: text("author_name").notNull(),
    optionName: text("option_name").notNull().default(""),
    rating: integer("rating").notNull(),
    content: text("content").notNull(),
    images: text("images").array().notNull().default(sql`'{}'::text[]`),
    status: reviewStatus("status").notNull().default("visible"),
    /** 베스트 후기 (관리자 지정, 맨 앞에 보인다) */
    best: boolean("best").notNull().default(false),
    /** 고정: 1 최상단 고정 · 0 없음 · -1 최하단 배치 (상품 페이지 후기 순서: 고정 → 베스트 → 최신) */
    pin: smallint("pin").notNull().default(0),
    /** 쇼핑몰 답글 (고객에게 보인다) */
    adminReply: text("admin_reply"),
    repliedAt: timestamp("replied_at", { withTimezone: true }),
    repliedBy: integer("replied_by").references(() => adminUsers.id, { onDelete: "set null" }),
    /** 이전 쇼핑몰에서 가져온 후기의 원래 번호 ("출처:번호"). 같은 후기를 두 번 가져오지 않게 한다 */
    externalId: text("external_id").unique(),
    /** 출처: purchase 이 쇼핑몰 구매 고객이 쓴 후기 · imported 이전 쇼핑몰에서 가져온 후기 (고객 화면에 표시, 평균 별점은 따로) */
    source: text("source").notNull().default("purchase"),
    /**
     * 관리자가 구매 후기를 다른 상품으로 옮겼을 때, 원래 구매한 상품. 값이 있으면 지금 붙어 있는 상품의 구매 인증 후기가 아니다
     * (평균 별점·구매 후기 수에서 빠지고 고객 화면에 '다른 상품에서 옮겨진 후기'로 표시). 원래 상품으로 되돌리면 비운다.
     * 가져온 후기(imported)에는 쓰지 않는다. 구매 인증 여부는 src/lib/server/review-verified.ts 한 곳에서 판단한다
     */
    movedFromProductId: integer("moved_from_product_id").references(() => products.id, { onDelete: "set null" }),
    /** 가져오기 한 번의 묶음 번호. 묶음 단위로 되돌린다 */
    importBatchId: text("import_batch_id"),
    /** 숨긴 사유 (관리자 기록, 작성자에게 보인다) */
    hiddenReason: text("hidden_reason"),
    /** 작성자가 마지막으로 고친 시각 */
    editedAt: timestamp("edited_at", { withTimezone: true }),
    /** 휴지통에 넣은 시각. 넣을 때 status 도 hidden 으로 바꾼다 (적립금 회수 포함) */
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("reviews_status_created_idx").on(t.status, t.createdAt),
    index("reviews_product_idx").on(t.productId, t.status),
    index("reviews_import_batch_idx").on(t.importBatchId),
    // 관리자 후기 목록 (최신순 쪽 넘김)·회원별 작성 기록
    index("reviews_created_idx").on(t.createdAt, t.id),
    index("reviews_customer_idx").on(t.customerId),
    check("reviews_rating_check", sql`${t.rating} BETWEEN 1 AND 5`),
    check("reviews_pin_check", sql`${t.pin} BETWEEN -1 AND 1`),
    check("reviews_source_check", sql`${t.source} IN ('purchase','imported')`),
    check("reviews_moved_from_check", sql`${t.movedFromProductId} IS NULL OR (${t.source} = 'purchase' AND ${t.movedFromProductId} <> ${t.productId})`),
  ],
);

// ---- 배송비 ----

/** 도서산간 추가배송비: 우편번호(5자리) 구간별 금액. 주문 시 받는 곳 우편번호로 찾는다 */
export const shippingZones = pgTable(
  "shipping_zones",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(), // 예: 제주, 울릉도
    zipFrom: text("zip_from").notNull(),
    zipTo: text("zip_to").notNull(),
    fee: integer("fee").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("shipping_zones_range_idx").on(t.zipFrom, t.zipTo),
    check("shipping_zones_check", sql`${t.fee} >= 0 AND ${t.zipFrom} <= ${t.zipTo}`),
  ],
);

// ---- 쇼핑몰 설정 · 메인 진열 ----

/** 쇼핑몰 설정 한 줄 (id = 1). 내용은 lib/server/settings.ts 의 zod 스키마로 검증한다 */
export const shopSettings = pgTable(
  "shop_settings",
  {
    id: integer("id").primaryKey().default(1),
    data: jsonb("data").notNull(),
    updatedBy: integer("updated_by").references(() => adminUsers.id, { onDelete: "set null" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("shop_settings_single_row", sql`${t.id} = 1`)],
);

/**
 * 후기 연결 그룹. 묶인 상품끼리 후기를 함께 보여 준다 (후기는 원래 상품에 그대로).
 * 상품을 직접 고르거나(2개 이상), 분류 하나를 고르면 그 분류와 하위 분류의 모든 상품(나중에 등록한 상품 포함).
 */
export const reviewLinkGroups = pgTable("review_link_groups", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  categoryId: text("category_id").references(() => categories.id, { onDelete: "cascade" }),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const reviewLinkProducts = pgTable(
  "review_link_products",
  {
    groupId: integer("group_id")
      .notNull()
      .references(() => reviewLinkGroups.id, { onDelete: "cascade" }),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.groupId, t.productId] }), index("review_link_products_product_idx").on(t.productId)],
);

/**
 * 메인 화면 상품 진열.
 * source: badge(그 배지를 붙인 상품) | category(분류와 하위 분류) | sale(할인율 높은 순) | best(최근 7일 판매량 순, 없으면 누적)
 * 직접 고른 상품(home_section_products)이 있으면 그것을 먼저 쓴다.
 */
export const homeSections = pgTable("home_sections", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  subtitle: text("subtitle").notNull().default(""),
  source: text("source").notNull(),
  sourceValue: text("source_value").notNull().default(""),
  layout: text("layout").notNull().default("slider"), // slider | grid
  maxItems: integer("max_items").notNull().default(12),
  sort: integer("sort").notNull().default(0),
  visible: boolean("visible").notNull().default(true),
  /** 진열 위 가로 띠 배너 사진 (PC 1920×400). 없으면 글자로 된 기본 띠를 그린다 */
  bannerImageUrl: text("banner_image_url"),
  /** 띠 배너 모바일용 사진 (720×280). 없으면 PC 사진을 쓴다 */
  bannerMobileImageUrl: text("banner_mobile_image_url"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** 메인 진열에 직접 고른 상품. 고른 게 없거나 모두 판매안함이면 진열 기준으로 자동 채운다 */
export const homeSectionProducts = pgTable(
  "home_section_products",
  {
    sectionId: integer("section_id")
      .notNull()
      .references(() => homeSections.id, { onDelete: "cascade" }),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    sort: integer("sort").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.sectionId, t.productId] }), index("home_section_products_product_idx").on(t.productId)],
);

/**
 * 분류별 진열 고정 순서. 고정한 상품이 그 분류 목록 맨 앞에 이 순서로 온다 (나머지는 기본 순서).
 * 따로 두어 상품 저장과 상관없이 남는다.
 */
export const categoryPins = pgTable(
  "category_pins",
  {
    categoryId: text("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "cascade" }),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    sort: integer("sort").notNull(),
  },
  (t) => [primaryKey({ columns: [t.categoryId, t.productId] }), index("category_pins_product_idx").on(t.productId)],
);

/**
 * 고객 혜택: 기간 동안 대상 상품을 정가에서 N원·N% 깎는다. 회원·비회원 같은 가격.
 * 여러 혜택이 겹치면 가장 싼 값 하나만, 상품 자체 할인가가 더 싸면 그것을 쓴다 (중복 할인 없음).
 * 판매가 컬럼을 덮어쓰지 않고 읽을 때 계산한다 (lib/price-rules.ts).
 * scope: all 전체 · items 고른 상품 · exclude 고른 상품 빼고 전체 · category 분류(하위 분류·추가 분류 포함)
 */
export const benefits = pgTable(
  "benefits",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    active: boolean("active").notNull().default(true),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    /** NULL = 끝나는 날 없음 (상시 혜택) */
    endsAt: timestamp("ends_at", { withTimezone: true }),
    type: text("type").notNull().default("percent"), // amount | percent
    value: integer("value").notNull(),
    /** 1 · 10 · 100 · 1000 원 단위로 */
    unit: integer("unit").notNull().default(1),
    rounding: text("rounding").notNull().default("round"), // round | floor | ceil
    scope: text("scope").notNull().default("items"),
    categoryIds: text("category_ids").array().notNull().default(sql`'{}'::text[]`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("benefits_value_check", sql`(${t.type} = 'amount' AND ${t.value} > 0) OR (${t.type} = 'percent' AND ${t.value} BETWEEN 1 AND 99)`),
    check("benefits_period_check", sql`${t.endsAt} > ${t.startsAt}`),
    check("benefits_unit_check", sql`${t.unit} IN (1, 10, 100, 1000)`),
    check("benefits_rounding_check", sql`${t.rounding} IN ('round', 'floor', 'ceil')`),
    check("benefits_scope_check", sql`${t.scope} IN ('all', 'items', 'exclude', 'category')`),
  ],
);

export const benefitProducts = pgTable(
  "benefit_products",
  {
    benefitId: integer("benefit_id")
      .notNull()
      .references(() => benefits.id, { onDelete: "cascade" }),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.benefitId, t.productId] }), index("benefit_products_product_idx").on(t.productId)],
);

// ---- 적립금 · 쿠폰 ----

export const pointKind = pgEnum("point_kind", [
  "signup", // 회원가입 적립
  "review", // 후기 작성 적립
  "order_reward", // 배송 완료 적립
  "order_reward_cancel", // 반품으로 적립 회수
  "order_use", // 주문에 사용
  "order_use_cancel", // 주문 취소·만료로 사용분 복원
  "refund", // 취소·반품 환불 중 적립금으로 돌려준 몫
  "admin", // 관리자 지급·차감
  "review_cancel", // 후기 숨김·삭제로 적립 회수
  "expire", // 유효기간 만료로 소멸 (ref exp:{적립 행 id})
]);

/**
 * 적립금 원장. 잔액 = available_at 이 지난 행의 delta 합계.
 * 배송 완료 적립은 반품 기간(7일)이 지난 뒤 쓸 수 있도록 available_at 을 미래로 둔다.
 */
export const pointLedger = pgTable(
  "point_ledger",
  {
    id: serial("id").primaryKey(),
    customerId: integer("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    delta: integer("delta").notNull(),
    kind: pointKind("kind").notNull(),
    memo: text("memo").notNull().default(""),
    orderId: integer("order_id").references(() => orders.id, { onDelete: "set null" }),
    adminId: integer("admin_id").references(() => adminUsers.id, { onDelete: "set null" }),
    /** 같은 일로 두 번 주지 않기 위한 키 (예: rv:{상품id} = 그 상품 후기 적립). 회수는 같은 키의 음수 행 */
    ref: text("ref"),
    availableAt: timestamp("available_at", { withTimezone: true }).notNull().defaultNow(),
    /** 소멸 시각 (적립 행에만). null = 소멸 없음. 지나면 자동 처리가 남은 만큼 'expire' 행으로 뺀다 (lib/server/point-expiry.ts) */
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("point_ledger_customer_idx").on(t.customerId, t.createdAt), index("point_ledger_ref_idx").on(t.customerId, t.ref), check("point_ledger_delta_check", sql`${t.delta} <> 0`)],
);

/** amount 정액 · percent 정률 · shipping 배송비 무료 (그 주문의 기본 배송비만 면제. value 는 쓰지 않고 1 로 둔다) */
export const couponKind = pgEnum("coupon_kind", ["amount", "percent", "shipping"]);
/** admin: 관리자가 회원에게 지급 | signup: 가입 시 자동 지급 | code: 고객이 코드 입력해 등록 */

/**
 * 쿠폰 틀. 고객이 받는 한 장 한 장은 customer_coupons.
 * 틀을 고치면 아직 안 쓴 쿠폰에도 그대로 적용된다 (할인·범위는 틀을 보고 계산, 고정 기간은 발급분에도 다시 적어 준다).
 */
export const coupons = pgTable(
  "coupons",
  {
    id: serial("id").primaryKey(),
    /** 고객에게 보이는 이름 */
    name: text("name").notNull(),
    /** 설명 (쿠폰존에 보인다) */
    description: text("description").notNull().default(""),
    /** false 면 새로 발급·다운로드하지 않는다 (이미 받은 쿠폰은 기간 안에 쓸 수 있다) */
    active: boolean("active").notNull().default(true),
    kind: couponKind("kind").notNull(),
    /** amount: 원, percent: % */
    value: integer("value").notNull(),
    /** percent 쿠폰의 최대 할인액. 0 이면 제한 없음 */
    maxDiscount: integer("max_discount").notNull().default(0),
    /** 정률 할인 절사 단위 (1·10·100·1000원) */
    truncUnit: integer("trunc_unit").notNull().default(1),

    /**
     * 발급 방식: target 대상자 지정(한 번) · cond 조건부 자동 · down 고객 다운로드 · regular 정기 자동 · code 코드 입력
     */
    issueType: text("issue_type").notNull(),
    /** target: all 전체 회원 · members 고른 회원 */
    targetMode: text("target_mode").notNull().default("all"),
    targetCustomerIds: integer("target_customer_ids").array().notNull().default(sql`'{}'::int[]`),
    /** target 발급을 마친 시각 (틀마다 한 번만) */
    targetIssuedAt: timestamp("target_issued_at", { withTimezone: true }),
    /** cond: join 가입 · order 결제 완료 · delivered 배송 완료 · first 첫 구매 · qty 구매 수량 · review 후기 작성 */
    cond: text("cond"),
    condQty: integer("cond_qty").notNull().default(2),
    /** down: member 모든 회원 · inactive 최근 N일 구매 없는 회원 */
    downMode: text("down_mode").notNull().default("member"),
    inactiveDays: integer("inactive_days").notNull().default(90),
    /** down: 다 쓰면 다시 받기 허용 */
    reissue: boolean("reissue").notNull().default(false),
    /** regular: N개월마다 그 달 regDay 일 regHour:regMinute 에 regQty 장 */
    regMonths: integer("reg_months").notNull().default(1),
    regDay: integer("reg_day").notNull().default(1),
    regHour: integer("reg_hour").notNull().default(8),
    regMinute: integer("reg_minute").notNull().default(0),
    regQty: integer("reg_qty").notNull().default(1),
    /** target·down: 이 시각부터 발급·노출 (null 이면 바로) */
    showAt: timestamp("show_at", { withTimezone: true }),
    /** code: 고객이 입력하는 코드 (대문자) */
    code: text("code").unique(),
    /** down·code: 총 발급 한도 (선착순). null 이면 제한 없음 */
    issueLimit: integer("issue_limit"),
    /** 이 날짜가 지나면 더 발급하지 않는다 (사용 기간이 '받은 날부터' 일 때) */
    issueUntil: timestamp("issue_until", { withTimezone: true }),

    /** 사용 기간: fixed 고정 기간(startsAt~endsAt) · days 받은 날부터 validDays 일 */
    periodMode: text("period_mode").notNull().default("days"),
    startsAt: timestamp("starts_at", { withTimezone: true }),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    validDays: integer("valid_days").notNull().default(30),

    /** 적용: order 주문서 쿠폰(주문 전체) · item 상품 쿠폰(상품 하나) */
    scope: text("scope").notNull().default("order"),
    /** 상품 범위: all · items 고른 상품만 · exclude 고른 상품 빼고 (coupon_products) */
    productMode: text("product_mode").notNull().default("all"),
    /** 분류 범위: all · in 고른 분류만 · ex 고른 분류 빼고 (하위 분류 포함, 추가 분류도 본다) */
    categoryMode: text("category_mode").notNull().default("all"),
    categoryIds: text("category_ids").array().notNull().default(sql`'{}'::text[]`),
    /** 최소 금액: none · order 주문 상품 전체 금액 · item 쿠폰 적용 가능 상품 금액 */
    minMode: text("min_mode").notNull().default("none"),
    minOrder: integer("min_order").notNull().default(0),
    /** 할인 기준: before 정가(기간 할인·할인가 전) · after 지금 판매가 */
    calcBase: text("calc_base").notNull().default("before"),
    /** 한 주문에 같은 쿠폰 몇 장까지 */
    sameLimit: integer("same_limit").notNull().default(1),
    /** 쓸 수 있는 결제수단. 비어 있으면 제한 없음 */
    payMethods: text("pay_methods").array().notNull().default(sql`'{}'::text[]`),

    /** 지운 틀 (안 쓴 쿠폰은 회수, 쓴 기록은 남긴다) */
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("coupons_value_check", sql`${t.value} > 0 AND (${t.kind} = 'amount' OR ${t.value} <= 99) AND ${t.maxDiscount} >= 0 AND ${t.minOrder} >= 0 AND ${t.validDays} > 0`),
    check("coupons_issue_type_check", sql`${t.issueType} IN ('target','cond','down','regular','code')`),
    check("coupons_cond_check", sql`${t.issueType} <> 'cond' OR ${t.cond} IN ('join','order','delivered','first','qty','review')`),
    check("coupons_modes_check", sql`${t.targetMode} IN ('all','members') AND ${t.downMode} IN ('member','inactive') AND ${t.periodMode} IN ('fixed','days') AND ${t.scope} IN ('order','item') AND ${t.productMode} IN ('all','items','exclude') AND ${t.categoryMode} IN ('all','in','ex') AND ${t.minMode} IN ('none','order','item') AND ${t.calcBase} IN ('before','after')`),
    check("coupons_trunc_check", sql`${t.truncUnit} IN (1,10,100,1000)`),
    check("coupons_period_check", sql`${t.periodMode} = 'days' OR (${t.startsAt} IS NOT NULL AND ${t.endsAt} IS NOT NULL AND ${t.endsAt} > ${t.startsAt})`),
  ],
);

/** 쿠폰 상품 범위 (productMode 가 items·exclude 일 때) */
export const couponProducts = pgTable(
  "coupon_products",
  {
    couponId: integer("coupon_id")
      .notNull()
      .references(() => coupons.id, { onDelete: "cascade" }),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.couponId, t.productId] })],
);

/**
 * 고객이 받은 쿠폰 한 장. (쿠폰, 회원, ref, seq) 가 같으면 다시 발급하지 않는다 (중복 방지 키).
 * ref 예: join · first · od:{주문번호} · rv:{후기id} · reg:2026-12 · dl:{n} · target · admin:{시각} · code
 */
export const customerCoupons = pgTable(
  "customer_coupons",
  {
    id: serial("id").primaryKey(),
    couponId: integer("coupon_id")
      .notNull()
      .references(() => coupons.id, { onDelete: "cascade" }),
    customerId: integer("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    ref: text("ref").notNull().default(""),
    seq: integer("seq").notNull().default(1),
    issuedAt: timestamp("issued_at", { withTimezone: true }).notNull().defaultNow(),
    /** 이 시각부터 쓸 수 있다 (고정 기간 쿠폰). null 이면 바로 */
    startsAt: timestamp("starts_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    /** 사용한 주문. 결제 전에 취소된 주문이면 다시 null (돌려줌) */
    usedOrderId: integer("used_order_id").references((): AnyPgColumn => orders.id, { onDelete: "set null" }),
    usedAt: timestamp("used_at", { withTimezone: true }),
    /** 그 주문에서 깎은 금액, 상품 쿠폰이면 적용한 상품 */
    usedDiscount: integer("used_discount").notNull().default(0),
    usedProductId: integer("used_product_id"),
    issuedBy: integer("issued_by").references(() => adminUsers.id, { onDelete: "set null" }),
  },
  (t) => [
    uniqueIndex("customer_coupons_issue_uq").on(t.couponId, t.customerId, t.ref, t.seq),
    index("customer_coupons_customer_idx").on(t.customerId),
    index("customer_coupons_order_idx").on(t.usedOrderId),
  ],
);

export const productQuestions = pgTable(
  "product_questions",
  {
    id: serial("id").primaryKey(),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    customerId: integer("customer_id").references(() => customers.id, { onDelete: "set null" }),
    /** 작성 시점 이름 (화면에는 가려서 보여준다) */
    authorName: text("author_name").notNull(),
    title: text("title").notNull(),
    content: text("content").notNull(),
    secret: boolean("secret").notNull().default(false),
    answer: text("answer"),
    answeredAt: timestamp("answered_at", { withTimezone: true }),
    answeredBy: integer("answered_by").references(() => adminUsers.id, { onDelete: "set null" }),
    status: reviewStatus("status").notNull().default("visible"),
    /** 작성자가 답변을 읽은 시각 (읽지 않은 답변 배지용) */
    answerSeenAt: timestamp("answer_seen_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("product_questions_product_idx").on(t.productId, t.createdAt),
    index("product_questions_customer_idx").on(t.customerId, t.createdAt),
    index("product_questions_unanswered_idx").on(t.answeredAt, t.createdAt),
  ],
);

/** 1:1 문의 유형 기본값 (설정 inquiryTypes 의 처음 값). 실제 목록은 설정에서 바꾸고, 작성·검증·필터는 설정을 읽는다. DB 제약은 두지 않는다 */
export const INQUIRY_TYPES = ["배송 문의", "결제 문의", "취소 문의", "교환 및 반품 문의", "제품 문의"] as const;

/** 1:1 문의. 회원만, 본인과 관리자만 본다. 답변하면 메일로 알린다 */
export const inquiries = pgTable(
  "inquiries",
  {
    id: serial("id").primaryKey(),
    customerId: integer("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    /** 관련 주문 (선택) */
    orderNo: text("order_no"),
    title: text("title").notNull(),
    content: text("content").notNull(),
    images: text("images").array().notNull().default(sql`'{}'::text[]`),
    answer: text("answer"),
    answeredAt: timestamp("answered_at", { withTimezone: true }),
    answeredBy: integer("answered_by").references(() => adminUsers.id, { onDelete: "set null" }),
    /** 작성자가 답변을 읽은 시각 (읽지 않은 답변 배지용) */
    answerSeenAt: timestamp("answer_seen_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("inquiries_customer_idx").on(t.customerId, t.createdAt),
    index("inquiries_unanswered_idx").on(t.answeredAt, t.createdAt),
  ],
);

/** 추천 검색어 (관리자가 직접 고른다). 노출 중인 것이 하나라도 있으면 그것만 보이고, 없으면 검색 기록으로 인기검색어를 자동으로 낸다 */
export const searchKeywords = pgTable(
  "search_keywords",
  {
    id: serial("id").primaryKey(),
    word: text("word").notNull(),
    visible: boolean("visible").notNull().default(true),
    sort: integer("sort").notNull().default(0),
  },
  (t) => [uniqueIndex("search_keywords_word_uq").on(t.word)],
);

/** 검색 기록: 같은 사람(ip 해시)·같은 날·같은 단어는 한 번만 센다 */
export const searchLogs = pgTable(
  "search_logs",
  {
    word: text("word").notNull(),
    day: text("day").notNull(), // YYYY-MM-DD (한국 날짜)
    who: text("who").notNull(),
  },
  (t) => [primaryKey({ columns: [t.word, t.day, t.who] }), index("search_logs_day_idx").on(t.day)],
);

// ---- 배너 · 팝업 · FAQ · 약관/안내문 (관리자 > 콘텐츠) ----

/**
 * hero: 메인 맨 위 슬라이드 · strip: BEST·후기 아래 띠 배너 (노출 중인 첫 번째 하나)
 * footer: 모든 화면 푸터 바로 위 이미지 배너 (노출 중인 첫 번째 하나)
 * lookbook: 메인 갤러리 카드 (노출 중인 것 모두, 순서대로)
 */
export const bannerPosition = pgEnum("banner_position", ["hero", "strip", "footer", "lookbook"]);

export const banners = pgTable(
  "banners",
  {
    id: serial("id").primaryKey(),
    position: bannerPosition("position").notNull().default("hero"),
    /** 작은 머리말 (기간·태그). strip 은 버튼 문구 */
    eyebrow: text("eyebrow").notNull().default(""),
    /** 줄바꿈 가능 */
    title: text("title").notNull(),
    subtitle: text("subtitle").notNull().default(""),
    /** 우리 사이트 안 주소만 (/ 로 시작) */
    href: text("href").notNull(),
    /** hero 는 PC 용 1920×600 */
    imageUrl: text("image_url"),
    /** hero 모바일용 720×767. 없으면 imageUrl 의 가운데를 잘라 쓴다 */
    mobileImageUrl: text("mobile_image_url"),
    /** hero 의 모션 배너: 관리자가 올린 HTML 파일 내용 (PC 1920×600). 있으면 이미지 대신 /slide-html/{id} 를 격리된 iframe 으로 보여 준다 */
    html: text("html"),
    /** 모바일용 HTML (720×767). 없으면 html 을 같이 쓴다 */
    mobileHtml: text("mobile_html"),
    /** 이미지에 글자가 들어 있는 배너: 제목·설명·버튼을 화면에 겹쳐 그리지 않는다 (제목은 관리자 목록·화면 낭독용) */
    hideText: boolean("hide_text").notNull().default(false),
    /** 문구 가로 정렬 (hero): left | center | right */
    textAlign: text("text_align").notNull().default("left"),
    /** 문구 세로 위치 (hero): auto(아래. 예전 모양) | top | middle | bottom */
    textValign: text("text_valign").notNull().default("auto"),
    /** 링크를 새 창으로 열지 */
    linkNewTab: boolean("link_new_tab").notNull().default(false),
    /** 노출 기기: both | pc | mobile */
    device: text("device").notNull().default("both"),
    /** 이미지가 없을 때 배경 (#rrggbb 두 색 그라데이션) */
    bgFrom: text("bg_from").notNull().default("#f3f4f6"),
    bgTo: text("bg_to").notNull().default("#e5e7eb"),
    /** 이미지·배경이 어두우면 글자를 흰색으로 (모바일) */
    dark: boolean("dark").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
    active: boolean("active").notNull().default(true),
    /** 노출 기간 (비우면 제한 없음) */
    startsAt: timestamp("starts_at", { withTimezone: true }),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("banners_position_idx").on(t.position, t.active, t.sortOrder),
    check(
      "banners_text_pos_check",
      sql`${t.textAlign} IN ('left','center','right') AND ${t.textValign} IN ('auto','top','middle','bottom')`,
    ),
    check("banners_device_check", sql`${t.device} IN ('both','pc','mobile')`),
  ],
);

/** 메인 화면에 뜨는 팝업. 고객이 '보지 않기'를 누르면 그 기기에서 hideHours 시간 동안 숨긴다 */
export const popups = pgTable(
  "popups",
  {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  content: text("content").notNull().default(""),
  imageUrl: text("image_url"),
  /** 누르면 갈 곳 (비우면 이동 없음) */
  href: text("href"),
  /** 노출 기기: both | pc | mobile */
  device: text("device").notNull().default("both"),
  /** '보지 않기'를 눌렀을 때 숨기는 시간 */
  hideHours: integer("hide_hours").notNull().default(24),
  /** 띄울 곳: home 메인만 · all 모든 화면 */
  target: text("target").notNull().default("home"),
  sortOrder: integer("sort_order").notNull().default(0),
  active: boolean("active").notNull().default(true),
  startsAt: timestamp("starts_at", { withTimezone: true }),
  endsAt: timestamp("ends_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("popups_device_check", sql`${t.device} IN ('both','pc','mobile')`),
    check("popups_target_check", sql`${t.target} IN ('home','all')`),
    check("popups_hide_hours_check", sql`${t.hideHours} > 0`),
  ],
);

export const faqs = pgTable(
  "faqs",
  {
    id: serial("id").primaryKey(),
    /** 주문·결제 / 배송 / 교환·반품 / 회원·적립금 / 기타 */
    category: text("category").notNull(),
    question: text("question").notNull(),
    answer: text("answer").notNull(),
    /** 메인 화면 '자주 묻는 질문'에도 보일지 */
    featured: boolean("featured").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("faqs_category_idx").on(t.category, t.sortOrder)],
);

/** 공지사항 (/notice). 고정 글이 먼저, 그다음 최신순 */
export const notices = pgTable(
  "notices",
  {
    id: serial("id").primaryKey(),
    title: text("title").notNull(),
    /** content_pages 와 같은 간단한 서식 텍스트. HTML 은 쓰지 않는다 */
    content: text("content").notNull(),
    /** 목록 맨 위에 고정 */
    pinned: boolean("pinned").notNull().default(false),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("notices_list_idx").on(t.active, t.pinned, t.createdAt)],
);

/** 이용약관·개인정보처리방침·배송/교환 안내 같은 글. key 는 lib/server/content.ts 의 PAGE_KEYS */
export const contentPages = pgTable("content_pages", {
  key: text("key").primaryKey(),
  title: text("title").notNull(),
  /** 간단한 서식 텍스트 (# 제목, ## 소제목, - 목록, 빈 줄 = 문단). HTML 은 쓰지 않는다 */
  content: text("content").notNull().default(""),
  /** 시행일 (약관·방침) */
  effectiveDate: text("effective_date"),
  updatedBy: integer("updated_by").references(() => adminUsers.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * 상품 상세페이지의 처음(top)·끝(bottom)에 기본으로 들어가는 공통 이미지. 상품마다 뺄 수 있다.
 * categoryId '' = 전체 공통. 분류 id 가 있으면 그 분류(와 하위 분류) 상품에는 전체 공통 대신 이것을 쓴다.
 * (NULL 이 든 unique 는 중복을 막지 못해 빈 문자열을 쓴다. 그래서 FK 는 걸지 않는다)
 */
export const detailBlocks = pgTable(
  "detail_blocks",
  {
    position: text("position").notNull(),
    categoryId: text("category_id").notNull().default(""),
    images: text("images").array().notNull().default(sql`'{}'::text[]`),
    updatedBy: integer("updated_by").references(() => adminUsers.id, { onDelete: "set null" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.position, t.categoryId] }),
    check("detail_blocks_position_check", sql`${t.position} IN ('top', 'bottom')`),
  ],
);

/**
 * 상세페이지 빌더 템플릿: 관리자가 빌더에서 [템플릿으로 저장] 한 블록 묶음 (모든 상품이 같이 쓴다).
 * 기본으로 들어 있는 템플릿은 DB 가 아니라 코드(lib/detail-templates.ts)에 있다.
 */
export const detailTemplates = pgTable("detail_templates", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  blocks: jsonb("blocks").$type<DetailBlock[]>().notNull(),
  createdBy: integer("created_by").references(() => adminUsers.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * 상세페이지 빌더 워터마크 스티커: 관리자가 올린 투명 배경 PNG (모든 상품이 같이 쓴다).
 * 기본 스티커(쇼핑몰 이름 글자·로고)는 DB 가 아니라 코드(lib/client/watermark.ts)에 있다.
 */
export const detailStickers = pgTable("detail_stickers", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  /** 업로드한 사진 주소 (큰 사진) */
  src: text("src").notNull(),
  createdBy: integer("created_by").references(() => adminUsers.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// ---- 메일 ----

/** 보낸 메일 기록 (본문은 남기지 않는다). 실패한 메일을 담당자가 확인할 수 있게 */
export const mailLogs = pgTable(
  "mail_logs",
  {
    id: serial("id").primaryKey(),
    /** password_reset | order_received | bank_pending | payment_confirmed | shipped | order_cancelled */
    kind: text("kind").notNull(),
    to: text("to_address").notNull(),
    subject: text("subject").notNull(),
    /** sent | failed | skipped(발송 설정 없음) */
    status: text("status").notNull(),
    /** resend | dev(개발: 파일로 저장) */
    provider: text("provider"),
    providerId: text("provider_id"),
    error: text("error"),
    orderId: integer("order_id").references(() => orders.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("mail_logs_order_idx").on(t.orderId), index("mail_logs_created_idx").on(t.createdAt)],
);

/** 비밀번호 재설정 링크. 토큰 원문은 메일에만 있고 DB 에는 SHA-256 해시만 둔다 */
export const passwordResetTokens = pgTable(
  "password_reset_tokens",
  {
    tokenHash: text("token_hash").primaryKey(),
    customerId: integer("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("password_reset_customer_idx").on(t.customerId, t.createdAt)],
);

/** 시도 횟수 제한 (서버가 여러 대여도 같은 값을 보도록 DB 에 둔다). key 예: lookup:order:<주문번호> */
export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  hits: integer("hits").notNull(),
  resetAt: timestamp("reset_at", { withTimezone: true }).notNull(),
});

/** 브랜드 모아보기에서 숨길 브랜드. 상품 판매·노출에는 영향 없음 */
export const hiddenBrands = pgTable("hidden_brands", {
  brand: text("brand").primaryKey(),
});

/**
 * 브랜드 로고·소개 (브랜드 페이지 /brand/[이름] 위쪽에 보인다).
 * 상품과는 products.brand 이름으로 잇는다. 행이 없는 브랜드는 로고·소개 없이 이름만 보인다.
 * 상품이 아직 없는 브랜드도 관리자가 미리 만들어 둘 수 있다.
 */
export const brands = pgTable("brands", {
  name: text("name").primaryKey(),
  /** 업로드한 로고 (/api/admin/uploads 가 돌려준 주소) */
  logoUrl: text("logo_url"),
  /** 소개 글 (줄바꿈 그대로 보인다) */
  intro: text("intro").notNull().default(""),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** 보관함(찜). 회원이 상품 상세에서 담는다. 관리자 > 보관함현황이 많이 담긴 순으로 보여 준다 */
export const wishlists = pgTable(
  "wishlists",
  {
    customerId: integer("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.customerId, t.productId] }), index("wishlists_product_idx").on(t.productId, t.createdAt)],
);

// =====================================================================================
// 아래 표는 뒤 작업 패키지가 쓸 자리를 미리 만든 것이다 (서버 코드는 각 패키지에서 붙인다).
// 이후 새 표·칸은 이 파일 끝에 블록으로 추가하고 순번 마이그레이션을 만든다.
// =====================================================================================

// ---- 결제 (서버 코드: lib/server/payments) ----

/**
 * 결제 시도. 결제창을 열 때마다 한 줄 (PG 주문번호는 시도마다 새로: 주문번호-시도순번).
 * 승인 요청이 오면 이 줄의 금액과 대조한다. orders.card_attempts(jsonb) 는 선택 어댑터(payments/paygate)만 쓴다
 */
export const paymentAttempts = pgTable(
  "payment_attempts",
  {
    id: serial("id").primaryKey(),
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "restrict" }),
    provider: text("provider").notNull(),
    method: text("method"),
    /** PG 에 넘긴 주문번호 */
    pgOrderId: text("pg_order_id").notNull().unique(),
    amount: integer("amount").notNull(),
    /** 추가 결제 요청으로 연 결제창이면 그 요청 (payment_requests). 처음 주문 결제는 null */
    paymentRequestId: integer("payment_request_id").references((): AnyPgColumn => paymentRequests.id, { onDelete: "restrict" }),
    /** ready 결제창 열림 · approved 승인 · failed 실패 · expired 기한 지남 · cancelled 취소(새 결제창으로 대체됨 포함) */
    status: text("status").notNull().default("ready"),
    /** 승인하지 않은 까닭 (관리자 확인용) */
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("payment_attempts_order_idx").on(t.orderId, t.createdAt),
    check("payment_attempts_amount_check", sql`${t.amount} > 0`),
    check("payment_attempts_status_check", sql`${t.status} IN ('ready','approved','failed','expired','cancelled')`),
  ],
);

/**
 * 결제 취소(환불) 건별 기록. 부분 환불 한 번에 한 줄. 합계는 payments.cancelled_amount (done 인 줄만 더한다).
 * pending 과 done 의 합이 결제 금액을 넘지 않게 결제 줄을 잠근 채 넣는다 (lib/server/payments/service.ts)
 */
export const paymentCancels = pgTable(
  "payment_cancels",
  {
    id: serial("id").primaryKey(),
    paymentId: integer("payment_id")
      .notNull()
      .references(() => payments.id, { onDelete: "restrict" }),
    amount: integer("amount").notNull(),
    taxFreeAmount: integer("tax_free_amount").notNull().default(0),
    reason: text("reason").notNull().default(""),
    /** 같은 환불 요청을 두 번 처리하지 않게 하는 키 (요청한 쪽이 만든다. 공급자에도 같은 키로 보낸다) */
    idempotencyKey: text("idempotency_key").notNull().unique(),
    /** pending 공급자에 요청함(결과 모름) · done 환불됨 · failed 공급자가 거절함 */
    status: text("status").notNull().default("done"),
    /** PG 가 준 취소 거래 키 (같은 취소를 두 번 기록하지 않는다). PG 를 거치지 않은 환불은 null */
    pgCancelKey: text("pg_cancel_key").unique(),
    error: text("error"),
    adminId: integer("admin_id").references(() => adminUsers.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (t) => [
    index("payment_cancels_payment_idx").on(t.paymentId),
    check("payment_cancels_amount_check", sql`${t.amount} > 0 AND ${t.taxFreeAmount} >= 0 AND ${t.taxFreeAmount} <= ${t.amount}`),
    check("payment_cancels_status_check", sql`${t.status} IN ('pending','done','failed')`),
  ],
);

/** PG 웹훅 원문과 처리 결과. event_key 가 같으면 한 번만 처리한다 */
export const paymentEvents = pgTable(
  "payment_events",
  {
    id: serial("id").primaryKey(),
    provider: text("provider").notNull(),
    /** 중복 방지 키 (공급자가 준 이벤트 id, 없으면 본문 해시) */
    eventKey: text("event_key").notNull(),
    eventType: text("event_type").notNull().default(""),
    orderId: integer("order_id").references(() => orders.id, { onDelete: "set null" }),
    paymentId: integer("payment_id").references(() => payments.id, { onDelete: "set null" }),
    attemptId: integer("attempt_id").references(() => paymentAttempts.id, { onDelete: "set null" }),
    payload: jsonb("payload"),
    /** received 받음 · processed 처리함 · ignored 처리할 것 없음 · failed 실패 (같은 이벤트가 다시 오면 다시 처리한다) */
    status: text("status").notNull().default("received"),
    error: text("error"),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("payment_events_key_uq").on(t.provider, t.eventKey),
    index("payment_events_order_idx").on(t.orderId),
    check("payment_events_status_check", sql`${t.status} IN ('received','processed','ignored','failed')`),
  ],
);

/**
 * 설정에 넣는 비밀 값 (결제 비밀 키 등). value 는 env APP_SECRET 으로 암호화한 문자열이고 원문은 저장하지 않는다.
 * 화면에는 '설정됨' 여부만 보여 준다
 */
export const shopSecrets = pgTable("shop_secrets", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedBy: integer("updated_by").references(() => adminUsers.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// ---- 회원 등급 · 배송지 (TODO(P13)) ----

/** 회원 등급. minSpend·minOrders 가 둘 다 0 이면 수동 지정 등급 */
export const customerGrades = pgTable(
  "customer_grades",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    sort: integer("sort").notNull().default(0),
    /** 자동 승급 기준: 누적 구매액 (원) */
    minSpend: integer("min_spend").notNull().default(0),
    /** 자동 승급 기준: 구매 횟수 */
    minOrders: integer("min_orders").notNull().default(0),
    /** 등급 할인 (%) */
    discountPercent: integer("discount_percent").notNull().default(0),
    /** 구매 적립률 (1/100 %. 150 = 1.5%) */
    pointRateBp: integer("point_rate_bp").notNull().default(0),
  },
  (t) => [
    uniqueIndex("customer_grades_name_uq").on(t.name),
    check(
      "customer_grades_check",
      sql`${t.minSpend} >= 0 AND ${t.minOrders} >= 0 AND ${t.discountPercent} BETWEEN 0 AND 99 AND ${t.pointRateBp} BETWEEN 0 AND 10000`,
    ),
  ],
);

/** 회원 배송지 주소록. 기본 배송지는 회원마다 하나 */
export const customerAddresses = pgTable(
  "customer_addresses",
  {
    id: serial("id").primaryKey(),
    customerId: integer("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    label: text("label").notNull().default(""),
    recipientName: text("recipient_name").notNull(),
    recipientPhone: text("recipient_phone").notNull(),
    zipcode: text("zipcode").notNull(),
    address1: text("address1").notNull(),
    address2: text("address2").notNull().default(""),
    deliveryMemo: text("delivery_memo").notNull().default(""),
    isDefault: boolean("is_default").notNull().default(false),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("customer_addresses_customer_idx").on(t.customerId, t.lastUsedAt),
    uniqueIndex("customer_addresses_default_uq").on(t.customerId).where(sql`${t.isDefault}`),
  ],
);

/** 재입고 알림 신청. 품절 옵션이 다시 들어오면 contact 로 알린다 */
export const restockAlerts = pgTable(
  "restock_alerts",
  {
    id: serial("id").primaryKey(),
    variantId: integer("variant_id")
      .notNull()
      .references(() => productVariants.id, { onDelete: "cascade" }),
    customerId: integer("customer_id").references(() => customers.id, { onDelete: "cascade" }),
    /** 이메일 또는 휴대폰 */
    contact: text("contact").notNull(),
    notifiedAt: timestamp("notified_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("restock_alerts_uq").on(t.variantId, t.contact), index("restock_alerts_pending_idx").on(t.variantId, t.notifiedAt)],
);

// ---- 고객 취소·반품·교환 신청 (TODO(P13)) ----

/**
 * 고객이 낸 취소·반품·교환 신청. 관리자가 처리 대기열에서 승인·거절한다.
 * 교환을 실제로 처리한 기록은 order_exchanges (관리자 교환 처리 창)이고, 교환 신청을 승인하면 그 기록을 가리키게 붙인다
 */
export const claims = pgTable(
  "claims",
  {
    id: serial("id").primaryKey(),
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    customerId: integer("customer_id").references(() => customers.id, { onDelete: "set null" }),
    /** cancel 취소 · return 반품 · exchange 교환 */
    type: text("type").notNull(),
    /** change_of_mind · size · defect · wrong_item · delayed · other (서버 검증) */
    reasonCode: text("reason_code").notNull(),
    reason: text("reason").notNull().default(""),
    images: text("images").array().notNull().default(sql`'{}'::text[]`),
    /** requested 신청 · approved 승인(회수·처리 중) · rejected 거절 · completed 완료 · withdrawn 고객 철회 */
    status: text("status").notNull().default("requested"),
    refundAmount: integer("refund_amount").notNull().default(0),
    /** 고객이 부담하는 반품·교환 배송비 */
    returnFee: integer("return_fee").notNull().default(0),
    /** 거절 사유 등 고객에게 보이는 답 */
    answer: text("answer").notNull().default(""),
    adminMemo: text("admin_memo").notNull().default(""),
    handledBy: integer("handled_by").references(() => adminUsers.id, { onDelete: "set null" }),
    handledAt: timestamp("handled_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("claims_order_idx").on(t.orderId),
    index("claims_status_idx").on(t.status, t.createdAt),
    index("claims_customer_idx").on(t.customerId, t.createdAt),
    check("claims_type_check", sql`${t.type} IN ('cancel','return','exchange')`),
    check("claims_status_check", sql`${t.status} IN ('requested','approved','rejected','completed','withdrawn')`),
    check("claims_amount_check", sql`${t.refundAmount} >= 0 AND ${t.returnFee} >= 0`),
  ],
);

export const claimItems = pgTable(
  "claim_items",
  {
    claimId: integer("claim_id")
      .notNull()
      .references(() => claims.id, { onDelete: "cascade" }),
    orderItemId: integer("order_item_id")
      .notNull()
      .references(() => orderItems.id, { onDelete: "cascade" }),
    quantity: integer("quantity").notNull(),
    /** 교환 신청이면 바꿔 받을 옵션 */
    exchangeVariantId: integer("exchange_variant_id").references(() => productVariants.id, { onDelete: "set null" }),
  },
  (t) => [
    primaryKey({ columns: [t.claimId, t.orderItemId] }),
    index("claim_items_order_item_idx").on(t.orderItemId),
    check("claim_items_qty_check", sql`${t.quantity} > 0`),
  ],
);

// ---- 운영 ----

/** 자동 처리(크론) 실행 기록. 관리자 화면의 '마지막 실행' 표시와 실패 확인용 */
export const cronRuns = pgTable(
  "cron_runs",
  {
    id: serial("id").primaryKey(),
    job: text("job").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    ok: boolean("ok"),
    detail: jsonb("detail"),
  },
  (t) => [index("cron_runs_job_idx").on(t.job, t.startedAt)],
);

/** 같은 자동 처리가 겹쳐 돌지 않게 하는 잠금. locked_until 이 지나면 다른 실행이 가져간다 */
export const jobLocks = pgTable("job_locks", {
  name: text("name").primaryKey(),
  lockedUntil: timestamp("locked_until", { withTimezone: true }).notNull(),
});

/** 관리자 비밀번호 재설정 링크. 토큰 원문은 메일에만 있고 DB 에는 SHA-256 해시만 둔다 */
export const adminPasswordResetTokens = pgTable(
  "admin_password_reset_tokens",
  {
    tokenHash: text("token_hash").primaryKey(),
    adminId: integer("admin_id")
      .notNull()
      .references(() => adminUsers.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("admin_password_reset_admin_idx").on(t.adminId, t.createdAt)],
);

/**
 * 추가 결제 요청. 결제한 주문에 더 받을 금액(미수금)이 생겼을 때 관리자가 고객에게 보낸다 (교환 차액·교환 배송비 등).
 * 한 주문에 열린(open) 요청은 하나. 고객은 메일의 링크(/order/extra/토큰)나 주문 상세에서 결제한다.
 * 서버 코드: lib/server/payment-requests.ts, 카드 결제는 lib/server/payments/service.ts
 */
export const paymentRequests = pgTable(
  "payment_requests",
  {
    id: serial("id").primaryKey(),
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "restrict" }),
    /** 요청한 금액 (요청 당시 미수금). 실제로 받는 금액은 결제할 때의 미수금과 비교해 작은 쪽 */
    amount: integer("amount").notNull(),
    /** 고객에게 보이는 안내 */
    message: text("message").notNull().default(""),
    /** open 결제 대기 · paid 결제됨 · cancelled 취소(관리자가 취소했거나 더 받을 금액이 없어 닫힘) */
    status: text("status").notNull().default("open"),
    /** 링크에 넣는 무작위 값. 로그인하지 않은 고객(비회원)은 이 값으로만 결제 화면을 연다 */
    token: text("token").notNull().unique(),
    adminId: integer("admin_id").references(() => adminUsers.id, { onDelete: "set null" }),
    /** 요청 당시 주문의 받은 금액. 나중에 받은 금액이 이보다 늘어 미수금이 없어지면 '결제됨'으로 닫는다 */
    receiptBefore: integer("receipt_before").notNull().default(0),
    /** 실제로 받은 금액 (paid 일 때) */
    paidAmount: integer("paid_amount"),
    /** 닫힌 까닭 (cancelled 일 때. 관리자 화면에 보인다) */
    closeNote: text("close_note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    closedAt: timestamp("closed_at", { withTimezone: true }),
  },
  (t) => [
    index("payment_requests_order_idx").on(t.orderId, t.createdAt),
    uniqueIndex("payment_requests_open_uq").on(t.orderId).where(sql`${t.status} = 'open'`),
    check("payment_requests_amount_check", sql`${t.amount} > 0`),
    check("payment_requests_status_check", sql`${t.status} IN ('open','paid','cancelled')`),
  ],
);
