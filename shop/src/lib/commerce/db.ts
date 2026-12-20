import { and, asc, desc, eq, inArray, or, sql, type SQL } from "drizzle-orm";
import { cacheLife, cacheTag } from "next/cache";
import { connection } from "next/server";
import { db, schema } from "@/lib/db";
import { knownBadges, type BadgeDef } from "@/lib/badges";
import { readAutoRule, type CategoryAutoRule } from "@/lib/category-auto-rule";
import { discountRate } from "@/lib/format";
import { sellingPrice, variantUnitPrice, type BenefitRule } from "@/lib/price-rules";
import { pageBounds, STORE_PAGE_SIZE } from "@/lib/product-list";
import { phraseLine } from "@/lib/product-phrase";
import { getBenefitRules } from "@/lib/server/benefits";
import { getHeroBanners } from "@/lib/server/content";
import { discountRateSql, sellingPriceSql } from "@/lib/server/selling-sql";
import { getSettings, SETTINGS_TAG } from "@/lib/server/settings";
import { availableSql, reservedSql, UNTRACKED_STOCK } from "@/lib/server/stock";
import { shopListOrder, SOLD_OUT_COLUMN } from "./list-order";
import { soldOutLast } from "./sort";
import type { Category, CommerceProvider, HomeSection, Product, ProductDetail, ProductListQuery, ProductPage } from "./types";

const { categories, products, productVariants, productCategories, productRelations, homeSections, homeSectionProducts } = schema;

/** 상품/카테고리 변경 시 revalidateTag(CATALOG_TAG, ...) 로 무효화한다. */
export const CATALOG_TAG = "catalog";

type ProductRow = typeof products.$inferSelect & { soldOut: boolean; extraCategories: string[] };

const toProduct = (r: ProductRow, rules: BenefitRule[], badgeDefs: BadgeDef[], now = Date.now()): Product => {
  // 판매가 = 상품 자체 할인(기간·상시)과 고객 혜택 중 싼 쪽
  const sell = sellingPrice(r, rules, now);
  const selling = sell.price;
  return {
    id: String(r.id),
    name: r.name,
    kind: r.kind,
    categoryId: r.categoryId,
    categoryIds: [r.categoryId, ...r.extraCategories.filter((c) => c !== r.categoryId)],
    price: r.price,
    salePrice: selling < r.price ? selling : undefined,
    saleEndsAt: selling < r.price && sell.endsAt ? sell.endsAt : undefined,
    imageUrl: r.imageUrl ?? undefined,
    tone: r.tone,
    // 설정의 배지 목록에 있는 것만 (지운 배지가 상품에 남아 있어도 나오지 않는다)
    badges: knownBadges(r.badges, badgeDefs).map((b) => ({ id: b.id, text: b.text })),
    soldOut: r.soldOut,
    brand: r.brand || undefined,
    phrase: phraseLine(r.description) || undefined,
    slides: r.thumbSlides.length >= 2 ? r.thumbSlides : undefined,
    priceInquiry: r.priceInquiry || undefined,
    // 장바구니 줄의 benefitPriced 와 같은 기준 (lib/server/cart.ts)
    benefitPriced: sell.benefit ? true : undefined,
  };
};

// 바깥 쿼리의 products.id 를 가리키도록 테이블 이름까지 명시한다.
// (select 절의 sql 안에서는 컬럼이 테이블 없이 "id" 로만 렌더링돼 서브쿼리 안쪽 테이블의 id 로 해석될 수 있다)
const outerProductId = sql`${sql.identifier("products")}.${sql.identifier("id")}`;
// 가용재고 합계 (창고재고 − 주문이 잡은 수량, 옵션별로 0 미만은 0. 재고 사용안함 옵션은 UNTRACKED_STOCK).
// 추가옵션은 빼고 선택옵션만. lib/server/stock.ts 참고
const totalStock = sql<number>`coalesce((
  select sum(case when pv.track_stock then greatest(pv.stock - ${reservedSql(sql.raw("pv.id"))}, 0) else ${sql.raw(String(UNTRACKED_STOCK))} end) from product_variants pv
  where pv.product_id = ${outerProductId} and pv.active and pv.kind = 'option'
), 0)::int`;
/**
 * 쇼핑몰에 품절로 보이는 상품: 판매 상태가 품절이거나 가용재고 합계가 0 이하.
 * 상품 카드의 품절 표시, 목록에서 품절을 맨 뒤로 보내는 순서, 관리자 진열 관리의 품절 표시가 같은 기준이다.
 */
export const soldOutSql = sql<boolean>`(${sql.identifier("products")}.${sql.identifier("status")} = 'soldout' or ${totalStock} <= 0)`;
const extraCategories = sql<string[]>`coalesce((
  select array_agg(pc.category_id order by pc.sort) from product_categories pc where pc.product_id = ${outerProductId}
), '{}')`;

/** 분류와 그 하위 분류에 (기본 또는 추가 분류로) 들어 있는 상품 */
export function inCategoryTree(categoryId: string) {
  const ids = sql`(select ${categories.id} from ${categories} where ${categories.id} = ${categoryId} or ${categories.parentId} = ${categoryId})`;
  return or(
    inArray(products.categoryId, ids),
    inArray(products.id, sql`(select ${productCategories.productId} from ${productCategories} where ${productCategories.categoryId} in ${ids})`),
  )!;
}

/** 쇼핑몰에 보이는 상품 (판매중·품절) */
const onSale = inArray(products.status, ["active", "soldout"]);

/** 최근 days 일 동안 결제된 수량 (선택옵션만, 취소·반품 제외). days 가 0 이면 전체 기간 */
const soldQtySql = (days: number) => sql<number>`coalesce((
  select sum(oi.quantity) from order_items oi
  join orders o on o.id = oi.order_id
  join product_variants pv on pv.id = oi.variant_id and pv.kind = 'option'
  where oi.product_id = ${outerProductId} and oi.status in ('paid', 'preparing', 'shipped', 'delivered')
    ${days > 0 ? sql`and o.created_at > now() - make_interval(days => ${sql.raw(String(days))})` : sql``}
), 0)::int`;

/**
 * 분류 자동 규칙 → 그 규칙에 맞는 상품 조건과 정렬 (lib/category-auto-rule.ts).
 * selling 은 지금 판매가 SQL. 숫자는 저장할 때 검사하지만 여기서도 정수로 다듬어 넣는다.
 */
export function autoRuleSql(rule: CategoryAutoRule, selling: SQL): { where: SQL; order: SQL[] } {
  const int = (n: number, min: number, max: number) => Math.min(max, Math.max(min, Math.floor(Number(n)) || 0));
  switch (rule.type) {
    case "badge":
      return { where: sql`${rule.value} = any(${products.badges})`, order: [] };
    case "discount": {
      const rate = discountRateSql(selling);
      return { where: sql`${rate} >= ${sql.raw(String(int(rule.min, 1, 99)))}`, order: [sql`${rate} desc`] };
    }
    case "bestseller": {
      const qty = soldQtySql(int(rule.days, 0, 3650));
      return { where: sql`${qty} > 0`, order: [sql`${qty} desc`] };
    }
    case "new":
      return { where: sql`${products.createdAt} > now() - make_interval(days => ${sql.raw(String(int(rule.days, 1, 3650)))})`, order: [desc(products.createdAt)] };
  }
}

/**
 * 분류 화면에 나올 상품의 조건과 기본 순서.
 * - 보통 분류: 그 분류와 하위 분류에 (기본 또는 추가 분류로) 든 상품. 진열 고정 상품이 먼저 (관리자 > 분류 진열 순서)
 * - 자동 규칙 분류: 직접 넣은 상품 + 규칙에 맞는 상품. 고정 상품 → 직접 넣은 상품 → 규칙 순서(할인율·판매량·등록일)
 * 없는 분류면 아무 상품도 나오지 않는다.
 */
async function categoryScope(categoryId: string, selling: SQL): Promise<{ where: SQL; order: SQL[] }> {
  const [cat] = await db.select({ id: categories.id, autoRule: categories.autoRule }).from(categories).where(eq(categories.id, categoryId));
  if (!cat) return { where: sql`false`, order: [] };
  const pin = sql`(select cp.sort from category_pins cp where cp.category_id = ${categoryId} and cp.product_id = ${outerProductId}) asc nulls last`;
  const direct = inCategoryTree(categoryId);
  const rule = readAutoRule(cat.autoRule);
  if (!rule) return { where: direct, order: [pin] };
  const auto = autoRuleSql(rule, selling);
  return { where: or(direct, auto.where)!, order: [pin, sql`(case when ${direct} then 0 else 1 end)`, ...auto.order] };
}

/** 가격 계산에 쓰는 것 한 묶음: 혜택 규칙 · 기준 시각 · 판매가 SQL · 배지 목록 */
async function pricing() {
  const [rules, settings] = await Promise.all([getBenefitRules(), getSettings()]);
  const now = new Date();
  return { rules, badges: settings.badges, now: now.getTime(), selling: sellingPriceSql(rules, now) };
}

async function listProducts(categoryId?: string): Promise<Product[]> {
  "use cache";
  // 배지 목록(설정)이 바뀌어도 카드의 배지가 바로 바뀌게 설정 태그도 건다
  cacheTag(CATALOG_TAG, SETTINGS_TAG);
  // 기간 할인 시작·종료가 몇 분 안에 반영되도록 짧게 둔다
  cacheLife("minutes");
  const { rules, badges, now, selling } = await pricing();
  const scope = categoryId ? await categoryScope(categoryId, selling) : null;
  const rows = await db
    .select({ p: products, soldOut: soldOutSql.as(SOLD_OUT_COLUMN), extraCategories })
    .from(products)
    .where(and(onSale, scope?.where))
    // 품절은 맨 뒤. 전체 목록도 품절이 뒤라, 이 목록을 거르기만 하는 메인 진열·관련 상품도 품절이 뒤에 온다
    .orderBy(...shopListOrder("recommend", selling, scope?.order));
  return rows.map((r) => toProduct({ ...r.p, soldOut: r.soldOut, extraCategories: r.extraCategories }, rules, badges, now));
}

/**
 * 검색어 조건: 띄어 쓴 단어가 상품명·브랜드·숨은 검색어(브랜드 검색어 + 검색어) 어딘가에 모두 들어 있어야 한다.
 * 띄어쓰기를 무시하고 맞춘다 ("토트 백" 으로 "토트백" 을 찾는다). lib/server/search.ts matchesSearch 와 같은 기준.
 * 단어가 하나도 없으면 null.
 */
export function searchWordsSql(q: string): SQL | null {
  const words = q.replace(/\s+/g, " ").trim().slice(0, 50).toLowerCase().split(" ").filter(Boolean).slice(0, 10);
  if (!words.length) return null;
  const flat = sql`(regexp_replace(lower(${products.name} || ' ' || ${products.brand}), '\\s+', '', 'g') || regexp_replace(lower(${products.brandKeywords} || ' ' || ${products.keywords}), '[\\s,]+', '', 'g'))`;
  return and(...words.map((w) => sql`strpos(${flat}, ${w}) > 0`))!;
}

/**
 * 정렬·필터를 적용한 목록 한 쪽 (분류 · 검색 · 브랜드 화면). 거르기·정렬·쪽 나누기를 모두 DB 에서 한다.
 * 조건이 같으면 캐시된 결과를 준다 (상품·설정이 바뀌면 태그로 비워진다).
 */
async function listProductPage(q: ProductListQuery): Promise<ProductPage> {
  "use cache";
  cacheTag(CATALOG_TAG, SETTINGS_TAG);
  cacheLife("minutes");
  const size = Math.min(100, Math.max(1, Math.floor(q.size ?? STORE_PAGE_SIZE)));
  const empty: ProductPage = { products: [], total: 0, page: 1, pages: 1 };
  const { rules, badges, now, selling } = await pricing();

  const where: (SQL | undefined)[] = [onSale];
  let base: SQL[] = [];
  if (q.categoryId) {
    const scope = await categoryScope(q.categoryId, selling);
    where.push(scope.where);
    base = scope.order;
  }
  if (q.brand) where.push(eq(products.brand, q.brand));
  if (q.search !== undefined) {
    const words = searchWordsSql(q.search);
    if (!words) return empty;
    where.push(words);
  }
  if (q.badge) where.push(sql`${q.badge} = any(${products.badges})`);
  if (q.priceMin != null) where.push(sql`${selling} >= ${Math.floor(q.priceMin)}`);
  if (q.priceMax != null) where.push(sql`${selling} <= ${Math.floor(q.priceMax)}`);
  // 품절 = 판매 상태가 품절이거나 가용재고 0 (toProduct 의 soldOut 과 같은 기준)
  if (q.inStock) where.push(sql`${products.status} = 'active' and ${totalStock} > 0`);
  const cond = and(...where);

  // 어떤 정렬이든 품절은 맨 뒤 (list-order.ts)
  const order = shopListOrder(q.sort, selling, base);

  const [{ total }] = await db.select({ total: sql<number>`count(*)::int` }).from(products).where(cond);
  if (!total) return empty;
  const { page, pages } = pageBounds(total, q.page ?? 1, size);
  const rows = await db
    .select({ p: products, soldOut: soldOutSql.as(SOLD_OUT_COLUMN), extraCategories })
    .from(products)
    .where(cond)
    .orderBy(...order)
    .limit(size)
    .offset((page - 1) * size);
  return {
    products: rows.map((r) => toProduct({ ...r.p, soldOut: r.soldOut, extraCategories: r.extraCategories }, rules, badges, now)),
    total,
    page,
    pages,
  };
}

async function listCategories(): Promise<Category[]> {
  "use cache";
  cacheTag(CATALOG_TAG);
  cacheLife("hours");

  // 숨긴 분류(와 그 아래)는 메뉴에서 뺀다
  const rows = await db.select().from(categories).where(eq(categories.visible, true)).orderBy(asc(categories.sort));
  const build = (parentId: string | null): Category[] =>
    rows
      .filter((c) => c.parentId === parentId)
      .map((c) => {
        const children = build(c.id);
        return { id: c.id, name: c.name, ...(children.length ? { children } : {}), ...(c.accent ? { accent: true } : {}) };
      });
  return build(null);
}

/** 상세는 재고가 바로 보여야 하므로 캐시하지 않는다. */
async function findProduct(id: string): Promise<ProductDetail | null> {
  // 캐시하지 않는 DB 조회는 요청 시점에 실행되도록 표시 (Cache Components 규칙)
  await connection();
  const productId = Number(id);
  if (!Number.isInteger(productId) || productId <= 0) return null;

  const [row] = await db
    .select({ p: products, soldOut: soldOutSql, extraCategories })
    .from(products)
    .where(and(eq(products.id, productId), inArray(products.status, ["active", "soldout"])));
  if (!row) return null;

  const variants = await db
    .select({
      id: productVariants.id,
      kind: productVariants.kind,
      optionName: productVariants.optionName,
      values: productVariants.optionValues,
      priceDelta: productVariants.priceDelta,
      stock: availableSql(),
    })
    .from(productVariants)
    .where(and(eq(productVariants.productId, productId), eq(productVariants.active, true)))
    .orderBy(asc(productVariants.sort), asc(productVariants.id));

  const now = Date.now();
  const [rules, settings] = await Promise.all([getBenefitRules(), getSettings()]);
  const product = toProduct({ ...row.p, soldOut: row.soldOut, extraCategories: row.extraCategories }, rules, settings.badges, now);
  const selling = sellingPrice(row.p, rules, now).price;
  const stockOf = (n: number) => (row.p.status === "soldout" ? 0 : Math.max(0, n));
  return {
    ...product,
    description: row.p.description,
    videoUrl: row.p.videoUrl,
    images: row.p.images.filter((u) => u !== row.p.imageUrl),
    detailImages: row.p.detailImages,
    detailLayout: row.p.detailLayout ?? [],
    showDetailTop: row.p.showDetailTop,
    showDetailBottom: row.p.showDetailBottom,
    notice: row.p.notice ?? {},
    optionSubjects: row.p.optionSubjects,
    minQty: row.p.minQty,
    maxQty: row.p.maxQty,
    shippingType: row.p.shippingType === "free" || row.p.shippingType === "extra" ? row.p.shippingType : "default",
    shippingExtra: row.p.shippingExtra,
    variants: variants
      .filter((v) => v.kind === "option")
      .map((v) => ({
        id: String(v.id),
        optionName: v.optionName,
        values: row.p.optionSubjects.length ? v.values : [],
        price: variantUnitPrice("option", row.p.price, selling, v.priceDelta),
        stock: stockOf(v.stock),
      })),
    supplies: variants
      .filter((v) => v.kind === "supply" && v.values.length === 2)
      .map((v) => ({ id: String(v.id), subject: v.values[0], item: v.values[1], price: v.priceDelta, stock: stockOf(v.stock) })),
  };
}

/**
 * 관련상품 (관리자 > 상품 수정에서 고른 것). 고른 순서대로, 품절은 뒤로. 숨김·휴지통 상품은 빠진다 (목록 캐시에 없다).
 * 상품을 저장하면 CATALOG_TAG 로 무효화된다.
 */
async function listRelatedProducts(id: string): Promise<Product[]> {
  "use cache";
  cacheTag(CATALOG_TAG);
  cacheLife("minutes");
  const productId = Number(id);
  if (!Number.isInteger(productId) || productId <= 0 || productId > 2_147_483_647) return [];
  const rows = await db
    .select({ relatedId: productRelations.relatedId })
    .from(productRelations)
    .where(eq(productRelations.productId, productId))
    .orderBy(asc(productRelations.sort), asc(productRelations.relatedId));
  if (!rows.length) return [];
  const byId = new Map((await listProducts()).map((p) => [p.id, p]));
  const list = rows.flatMap((r) => byId.get(String(r.relatedId)) ?? []);
  return soldOutLast(list);
}

/** 메인 진열 (관리자 > 메인 진열). 상품·진열이 바뀌면 CATALOG_TAG 로 무효화된다 */
async function listHomeSections(): Promise<HomeSection[]> {
  "use cache";
  cacheTag(CATALOG_TAG, SETTINGS_TAG);
  cacheLife("minutes");
  const [sections, all, cats, picks, tree] = await Promise.all([
    db.select().from(homeSections).where(eq(homeSections.visible, true)).orderBy(asc(homeSections.sort), asc(homeSections.id)),
    listProducts(),
    db.select({ id: categories.id, parentId: categories.parentId, autoRule: categories.autoRule }).from(categories).orderBy(asc(categories.sort), asc(categories.id)),
    db.select().from(homeSectionProducts).orderBy(asc(homeSectionProducts.sort)),
    listCategories(),
  ]);
  // '더 보기'가 갈 곳: 같은 기준으로 상품을 모으는 (메뉴에 보이는) 자동 규칙 분류가 있으면 그 분류
  const shown = new Set(tree.flatMap((c) => [c.id, ...(c.children ?? []).map((x) => x.id)]));
  const autoHref = (match: (r: CategoryAutoRule) => boolean) => {
    const hit = cats.find((c) => {
      const rule = shown.has(c.id) ? readAutoRule(c.autoRule) : null;
      return !!rule && match(rule);
    });
    return hit ? `/category/${hit.id}` : undefined;
  };
  const byId = new Map(all.map((p) => [p.id, p]));
  const sales = sections.some((s) => s.source === "best") ? await salesRanking() : null;
  const inCategory = (p: Product, id: string) => p.categoryIds.some((pc) => pc === id || cats.some((c) => c.id === pc && c.parentId === id));
  // 분류 진열은 분류 진열 순서(고정 상품 먼저)를 따른다
  const byCategory = new Map(
    await Promise.all(
      [...new Set(sections.filter((s) => s.source === "category").map((s) => s.sourceValue))].map(async (c) => [c, await listProducts(c)] as const),
    ),
  );
  return sections
    .map((s) => {
      // 직접 고른 상품 (판매안함 상품은 빠진다). 하나도 없으면 진열 기준으로 자동 채움. 어느 쪽이든 품절은 맨 뒤
      const picked = picks.filter((x) => x.sectionId === s.id).flatMap((x) => byId.get(String(x.productId)) ?? []);
      let list: Product[];
      if (picked.length) list = picked;
      else if (s.source === "best") list = all.filter((p) => !!sales?.has(p.id)).sort((a, b) => sales!.get(b.id)! - sales!.get(a.id)!);
      else if (s.source === "badge") list = all.filter((p) => p.badges?.some((b) => b.id === s.sourceValue));
      else if (s.source === "category") list = byCategory.get(s.sourceValue) ?? all.filter((p) => inCategory(p, s.sourceValue));
      else if (s.source === "sale")
        list = all
          .filter((p) => discountRate(p.price, p.salePrice) > 0)
          .sort((a, b) => discountRate(b.price, b.salePrice) - discountRate(a.price, a.salePrice));
      else list = [];
      const moreHref =
        s.source === "category"
          ? `/category/${s.sourceValue}`
          : s.source === "sale"
            ? autoHref((r) => r.type === "discount")
            : s.source === "best"
              ? autoHref((r) => r.type === "bestseller")
              : autoHref((r) => r.type === "badge" && r.value === s.sourceValue);
      return {
        id: `s${s.id}`,
        title: s.title,
        subtitle: s.subtitle || undefined,
        layout: s.layout === "grid" ? ("grid" as const) : ("slider" as const),
        // 고른 순서·진열 기준 순서는 그대로 두고 품절만 맨 뒤로 (판매순·할인율순은 위에서 다시 줄 세우므로 여기서 한 번 더)
        products: soldOutLast(list).slice(0, s.maxItems),
        moreHref,
        bannerImageUrl: s.bannerImageUrl ?? undefined,
        bannerMobileImageUrl: s.bannerMobileImageUrl ?? undefined,
      };
    })
    .filter((s) => s.products.length > 0);
}

/**
 * 판매 순위 (원본 WEEKLY BEST): 최근 7일 판매수량 순, 같으면 누적 판매수량 순. 7일 판매가 없는 상품은 누적만으로 뒤에.
 * 원본은 배송완료 주문만 셌다. 여기서는 결제된 뒤 취소·반품되지 않은 주문을 센다 (선택옵션 수량만).
 */
async function salesRanking(): Promise<Map<string, number>> {
  const rows = await db.execute<{ product_id: number; week: string; total: string }>(sql`
    select oi.product_id,
      coalesce(sum(oi.quantity) filter (where o.created_at > now() - interval '7 days'), 0) as week,
      sum(oi.quantity) as total
    from order_items oi
    join orders o on o.id = oi.order_id
    join product_variants pv on pv.id = oi.variant_id and pv.kind = 'option'
    where oi.status in ('paid', 'preparing', 'shipped', 'delivered')
    group by oi.product_id`);
  // 점수: 7일 수량이 우선, 누적은 동점 깨기
  return new Map(rows.rows.map((r) => [String(r.product_id), Number(r.week) * 1_000_000 + Number(r.total)]));
}

export const dbProvider: CommerceProvider = {
  getCategories: listCategories,
  getHomeBanners: getHeroBanners,
  getHomeSections: listHomeSections,
  getProducts: (params) => listProducts(params?.categoryId),
  getProductPage: listProductPage,
  getProduct: findProduct,
  getRelatedProducts: listRelatedProducts,
};
