import { and, asc, desc, eq, gte, ilike, inArray, isNotNull, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { categoryAndChildren, listAdminCategories } from "./categories";
import { invalidateCatalog } from "../catalog";
import { badRequest, conflict, notFound } from "../errors";
import { audit, type Admin } from "./auth";
import type { ProductInput } from "./validation";
import { periodSaleActive, sellingPrice, type PriceFields } from "@/lib/price-rules";
import { PRODUCT_PAGE_SIZE, type ProductSort, type SortKey } from "@/lib/admin-product-sort";
import { getBenefitRules } from "../benefits";
import { sellingPriceSql } from "../selling-sql";
import { getSettings } from "../settings";
import { availableSql } from "../stock";
import { productThumbUrl } from "../product-thumb";
import { kstDayEnd, kstDayStart, type ProductFilter } from "@/lib/admin-product-filter";
import { MAX_RELATED } from "@/lib/product-relations";

const { products, productVariants, productCategories, productRelations, categories, orderItems } = schema;

export type AdminProductRow = {
  id: number;
  code: string | null;
  name: string;
  categoryId: string;
  categoryName: string | null;
  extraCategoryCount: number;
  price: number;
  salePrice: number | null;
  /** 지금 판매가 (기간 할인 반영) */
  sellingPrice: number;
  /** 판매가를 정한 고객 혜택 */
  benefitName: string | null;
  /** 기간 할인 상태: on 진행 중 · wait 시작 전 · end 끝남 · null 없음 */
  periodSale: "on" | "wait" | "end" | null;
  imageUrl: string | null;
  /** 전환 썸네일 (2~5장, 없으면 빈 배열). 있으면 목록에서 쇼핑몰처럼 차례로 바꿔 보여 준다 */
  thumbSlides: string[];
  tone: string;
  status: "active" | "hidden" | "soldout";
  badges: string[];
  /** 선택옵션 가용재고 합계 */
  totalStock: number;
  /** 재고 사용안함 옵션이 있어 재고 합계가 뜻이 없는 상품 */
  stockUntracked: boolean;
  variantCount: number;
  supplyCount: number;
  lowStock: boolean;
  /** 진열 순서 값 (products.sort). 목록의 "진열 순서" 정렬에 쓴다 */
  displaySort: number;
  createdAt: Date;
  updatedAt: Date;
};

export function periodSaleState(p: PriceFields, now = Date.now()): AdminProductRow["periodSale"] {
  if (p.saleType !== "amount" && p.saleType !== "percent") return null;
  if (periodSaleActive(p, now)) return "on";
  if (p.saleStart && now < new Date(p.saleStart).getTime()) return "wait";
  return "end";
}

/** LIKE 에 넣을 글자 (%, _ 를 글자 그대로 찾게) */
const like = (w: string) => `%${w.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
/** integer 컬럼에 넣을 수 있는 번호 */
const intId = (w: string) => (/^\d{1,10}$/.test(w) && Number(w) <= 2_147_483_647 ? Number(w) : null);

/**
 * 검색어 조건 (lib/admin-product-filter.ts SEARCH_FIELDS).
 * 상품명·브랜드·검색어·통합은 띄어 쓴 단어가 모두 들어간 상품, 코드·번호는 띄어쓰기나 쉼표로 나눈 것 중 하나라도 맞는 상품
 */
function searchCondition(q: string, field: ProductFilter["field"]): SQL | undefined {
  const words = q.split(/\s+/).filter(Boolean).slice(0, 8);
  const tokens = q.split(/[\s,]+/).filter(Boolean).slice(0, 200);
  if (!words.length) return undefined;
  const none = sql`false`;
  switch (field) {
    case "name":
      return and(...words.map((w) => ilike(products.name, like(w))));
    case "brand":
      // 브랜드를 달리 부르는 말(브랜드 검색어)로도 찾는다
      return and(...words.map((w) => or(ilike(products.brand, like(w)), ilike(products.brandKeywords, like(w)))!));
    case "keywords":
      return and(...words.map((w) => ilike(products.keywords, like(w))));
    case "code": {
      // 숫자만 적으면 상품번호로도 찾는다
      const conds = tokens.map((t) => {
        const id = intId(t);
        return or(ilike(products.code, like(t)), id !== null ? eq(products.id, id) : undefined)!;
      });
      return conds.length ? or(...conds) : none;
    }
    case "id": {
      const ids = tokens.map(intId).filter((n): n is number => n !== null);
      return ids.length ? inArray(products.id, ids) : none;
    }
    case "ext":
      // external_id 는 "출처:번호". 번호만 적어도, 출처까지 적어도 찾는다
      return tokens.length ? or(...tokens.flatMap((t) => [eq(products.externalId, t), ilike(products.externalId, `%:${t.replace(/[%_\\]/g, (m) => `\\${m}`)}`)])) : none;
    default:
      return and(
        ...words.map((w) => {
          const id = intId(w);
          return or(ilike(products.name, like(w)), ilike(products.code, like(w)), id !== null ? eq(products.id, id) : undefined)!;
        }),
      );
  }
}

/** 바깥 쿼리의 products.id (서브쿼리 안에서 다른 표의 id 로 읽히지 않게 테이블 이름까지 적는다) */
const outerId = sql`${sql.identifier("products")}.${sql.identifier("id")}`;
/** 그 상품의 사용 중인 선택옵션 줄들 (재고 합계·부족 여부를 따질 대상) */
const optionRowsOf = sql`from product_variants where product_variants.product_id = ${outerId} and product_variants.active and product_variants.kind = 'option'`;

/** 상품별 재고 값 (조건·정렬에만 쓴다. 화면에 보일 값은 한 쪽 분량만 따로 읽는다) */
function stockSql() {
  const available = availableSql();
  return {
    /** 선택옵션 가용재고 합계 (옵션별로 0 미만은 0) */
    total: sql<number>`coalesce((select sum(greatest(${available}, 0)) ${optionRowsOf}), 0)`,
    /** 재고 사용안함 옵션이 있는지 */
    untracked: sql<boolean>`exists (select 1 ${optionRowsOf} and not product_variants.track_stock)`,
    /** 통보수량 이하인 옵션이 있는지 */
    low: sql<boolean>`exists (select 1 ${optionRowsOf} and product_variants.track_stock and ${available} <= product_variants.notify_qty)`,
  };
}

/** 정렬 (lib/admin-product-sort.ts). 값이 같으면 최근 등록순. 상품코드·분류가 빈 상품은 어느 방향이든 맨 뒤 */
function orderSql(sort: ProductSort, selling: SQL, stock: ReturnType<typeof stockSql>): SQL[] {
  const recent = desc(products.id);
  if (sort === "") return [recent];
  const down = sort.startsWith("-");
  const key = (down ? sort.slice(1) : sort) as SortKey;
  const dir = (e: SQL) => (down ? sql`${e} desc` : sql`${e} asc`);
  switch (key) {
    case "code":
      return [sql`(${products.code} is null or ${products.code} = '') asc`, dir(sql`${products.code}`), recent];
    case "category":
      return [sql`(${categories.name} is null) asc`, dir(sql`${categories.name}`), recent];
    case "name":
      return [dir(sql`${products.name}`), recent];
    case "price":
      return [dir(selling), recent];
    case "stock":
      return [dir(stock.total), recent];
    case "status":
      return [dir(sql`(case ${products.status} when 'active' then 0 when 'soldout' then 1 when 'hidden' then 2 else 9 end)`), recent];
    case "created":
      return [dir(sql`${products.createdAt}`), down ? recent : asc(products.id)];
    case "updated":
      return [dir(sql`${products.updatedAt}`), recent];
    case "display":
      return [dir(sql`${products.sort}`), down ? asc(products.id) : recent];
  }
}

export type AdminProductPage = {
  rows: AdminProductRow[];
  /** 조건에 맞는 전체 상품 수 */
  total: number;
  /** 범위 안으로 맞춘 쪽 번호 */
  page: number;
  pages: number;
};

/**
 * 관리자 상품 목록 한 쪽. 조건은 lib/admin-product-filter.ts, 정렬은 lib/admin-product-sort.ts (둘 다 주소의 쿼리 값).
 * 거르기·정렬·쪽 나누기를 모두 DB 에서 한다 (상품이 많아도 한 쪽 분량만 읽는다):
 * 1) 조건에 맞는 수를 세고 2) 그 쪽의 상품 번호만 정렬해 뽑은 뒤 3) 그 상품들의 내용과 옵션 재고를 읽는다.
 * 판매가·재고처럼 계산이 필요한 조건은 SQL 식으로 푼다 (판매가: lib/server/selling-sql.ts).
 */
export async function listAdminProducts(f: Partial<ProductFilter> = {}, opts: { sort?: ProductSort; page?: number; size?: number } = {}): Promise<AdminProductPage> {
  const size = Math.min(200, Math.max(1, Math.floor(opts.size ?? PRODUCT_PAGE_SIZE)));
  const sort = opts.sort ?? "";
  const rules = await getBenefitRules();
  const nowDate = new Date();
  const selling = sellingPriceSql(rules, nowDate);
  const stock = stockSql();

  // 휴지통에 넣은 상품은 목록에서 뺀다 (휴지통 화면에서만 보인다)
  const where: SQL[] = [isNull(products.deletedAt)];
  const search = f.q ? searchCondition(f.q, f.field ?? "") : undefined;
  if (search) where.push(search);
  if (f.status) where.push(eq(products.status, f.status));
  if (f.category) where.push(categoryAndChildren(f.category));
  if (f.badge) where.push(sql`${f.badge} = ANY(${products.badges})`);
  if (f.kind) where.push(eq(products.kind, f.kind));
  const dateCol = f.date === "updated" ? products.updatedAt : products.createdAt;
  if (f.from) where.push(gte(dateCol, kstDayStart(f.from)));
  if (f.to) where.push(lt(dateCol, kstDayEnd(f.to)));
  if (f.low) where.push(stock.low);
  if (f.stock === "on") where.push(sql`not ${stock.untracked}`);
  if (f.stock === "off") where.push(stock.untracked);
  // 재고 사용안함 상품은 수량이 없어 범위를 주면 빠진다
  if (f.stockMin != null || f.stockMax != null) {
    where.push(sql`not ${stock.untracked}`);
    if (f.stockMin != null) where.push(sql`${stock.total} >= ${f.stockMin}`);
    if (f.stockMax != null) where.push(sql`${stock.total} <= ${f.stockMax}`);
  }
  // 쇼핑몰이 품절로 보여 주는 기준과 같다 (lib/commerce/db.ts toProduct)
  const soldOut = sql`(${products.status} = 'soldout' or ${stock.total} <= 0)`;
  if (f.soldout === "y") where.push(soldOut);
  if (f.soldout === "n") where.push(sql`not ${soldOut}`);
  const priceCol = f.priceField === "list" ? sql`${products.price}` : selling;
  if (f.priceMin != null) where.push(sql`${priceCol} >= ${f.priceMin}`);
  if (f.priceMax != null) where.push(sql`${priceCol} <= ${f.priceMax}`);
  const cond = and(...where);

  const [{ total }] = await db.select({ total: sql<number>`count(*)::int` }).from(products).where(cond);
  const pages = Math.max(1, Math.ceil(total / size));
  const page = Math.min(Math.max(1, Math.floor(opts.page ?? 1) || 1), pages);
  if (!total) return { rows: [], total: 0, page: 1, pages: 1 };

  const picked = await db
    .select({ id: products.id })
    .from(products)
    .leftJoin(categories, eq(categories.id, products.categoryId))
    .where(cond)
    .orderBy(...orderSql(sort, selling, stock))
    .limit(size)
    .offset((page - 1) * size);
  const ids = picked.map((r) => r.id);
  if (!ids.length) return { rows: [], total, page, pages };

  // 여기부터는 그 쪽의 상품만
  const available = availableSql();
  const stats = db
    .select({
      productId: productVariants.productId,
      total: sql<number>`coalesce(sum(greatest(${available}, 0)) filter (where ${productVariants.kind} = 'option'), 0)::int`.as("total"),
      count: sql<number>`(count(*) filter (where ${productVariants.kind} = 'option'))::int`.as("count"),
      supplies: sql<number>`(count(*) filter (where ${productVariants.kind} = 'supply'))::int`.as("supplies"),
      low: sql<boolean>`coalesce(bool_or(${productVariants.trackStock} and ${available} <= ${productVariants.notifyQty}) filter (where ${productVariants.kind} = 'option'), false)`.as("low"),
      untracked: sql<boolean>`coalesce(bool_or(not ${productVariants.trackStock}) filter (where ${productVariants.kind} = 'option'), false)`.as("untracked"),
    })
    .from(productVariants)
    .where(and(eq(productVariants.active, true), inArray(productVariants.productId, ids)))
    .groupBy(productVariants.productId)
    .as("stats");
  const extraCount = sql<number>`(select count(*) from product_categories pc where pc.product_id = ${outerId})::int`;

  const found = await db
    .select({ p: products, categoryName: categories.name, total: stats.total, untracked: stats.untracked, count: stats.count, supplies: stats.supplies, low: stats.low, extra: extraCount })
    .from(products)
    .leftJoin(categories, eq(categories.id, products.categoryId))
    .leftJoin(stats, eq(stats.productId, products.id))
    .where(inArray(products.id, ids));

  const now = nowDate.getTime();
  const byId = new Map(found.map((r) => [r.p.id, r]));
  const rows: AdminProductRow[] = ids.flatMap((id) => {
    const r = byId.get(id);
    if (!r) return [];
    const sell = sellingPrice(r.p, rules, now);
    return {
      id: r.p.id,
      code: r.p.code,
      name: r.p.name,
      categoryId: r.p.categoryId,
      categoryName: r.categoryName,
      extraCategoryCount: r.extra,
      price: r.p.price,
      salePrice: r.p.salePrice,
      sellingPrice: sell.price,
      benefitName: sell.benefit?.name ?? null,
      periodSale: periodSaleState(r.p, now),
      imageUrl: r.p.imageUrl,
      thumbSlides: r.p.thumbSlides,
      tone: r.p.tone,
      status: r.p.status,
      badges: r.p.badges,
      totalStock: r.total ?? 0,
      stockUntracked: !!r.untracked,
      variantCount: r.count ?? 0,
      supplyCount: r.supplies ?? 0,
      lowStock: !!r.low,
      displaySort: r.p.sort,
      createdAt: r.p.createdAt,
      updatedAt: r.p.updatedAt,
    };
  });
  return { rows, total, page, pages };
}

export async function getAdminProduct(id: number) {
  const [p] = await db.select().from(products).where(and(eq(products.id, id), isNull(products.deletedAt)));
  if (!p) return null;
  const [variants, extras, related, removed] = await Promise.all([
    // 미노출(active=false) 줄도 옵션 목록에 다시 보이도록 가져온다 (삭제한 줄은 빼고). 화면은 지금 옵션 단계와 맞는 줄만 쓴다
    db
      .select({ v: productVariants, available: availableSql() })
      .from(productVariants)
      .where(and(eq(productVariants.productId, id), isNull(productVariants.deletedAt)))
      .orderBy(asc(productVariants.sort), asc(productVariants.id)),
    db
      .select({ categoryId: productCategories.categoryId })
      .from(productCategories)
      .where(eq(productCategories.productId, id))
      .orderBy(asc(productCategories.sort)),
    // 관련상품은 판매안함·품절 상품도 관리자에게는 보인다 (쇼핑몰에서는 판매안함이 빠진다). 휴지통에 든 상품은 뺀다
    db
      .select({ id: products.id, name: products.name, price: products.price, status: products.status })
      .from(productRelations)
      .innerJoin(products, eq(products.id, productRelations.relatedId))
      .where(and(eq(productRelations.productId, id), isNull(products.deletedAt)))
      .orderBy(asc(productRelations.sort), asc(productRelations.relatedId)),
    // 지운 선택옵션 조합·추가옵션. 옵션 편집의 [모든 … 품목추가] 가 되살리지 않게 화면에 알려 준다
    db
      .select({ kind: productVariants.kind, values: productVariants.optionValues })
      .from(productVariants)
      .where(and(eq(productVariants.productId, id), isNotNull(productVariants.deletedAt))),
  ]);
  return {
    ...p,
    extraCategoryIds: extras.map((e) => e.categoryId),
    related,
    removedOptions: removed.filter((r) => r.kind === "option" && r.values.length > 0).map((r) => r.values),
    removedSupplies: removed.filter((r) => r.kind === "supply" && r.values.length === 2).map((r) => r.values),
    variants: variants.map((r) => ({ ...r.v, available: Number(r.available) })),
  };
}

export type AdminProduct = NonNullable<Awaited<ReturnType<typeof getAdminProduct>>>;

/** 상품 등록 화면의 카테고리 선택지: '대분류 > 소분류' */
/**
 * 관리자 상품 검색 (혜택·진열에서 상품 고르기). 상품명·코드를 띄어쓰기로 나눈 단어가 모두 들어간 상품, 번호도 된다.
 * 판매 중인 상품을 먼저, 최근 등록순
 */
export async function searchAdminProducts(q: string, categoryId?: string) {
  const words = q.split(/\s+/).filter(Boolean).slice(0, 5);
  const esc = (w: string) => `%${w.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
  const conds: SQL[] = words.map((w) => or(ilike(products.name, esc(w)), ilike(products.code, esc(w)), /^\d+$/.test(w) ? eq(products.id, Number(w)) : undefined)!);
  if (categoryId) conds.push(categoryAndChildren(categoryId)!);
  if (!conds.length) return [];
  conds.push(isNull(products.deletedAt));
  return db
    .select({ id: products.id, name: products.name, price: products.price, status: products.status, imageUrl: productThumbUrl, brand: products.brand })
    .from(products)
    .where(and(...conds))
    .orderBy(sql`${products.status} = 'active' desc`, desc(products.id))
    .limit(100);
}

export async function listCategoryOptions() {
  // 분류 관리 화면과 같은 순서 (대분류 순서 → 그 아래 소분류 순서)
  const tree = await listAdminCategories();
  return tree.flatMap((c) => [
    { id: c.id, label: c.visible ? c.name : `${c.name} (숨김)` },
    ...c.children.map((s) => ({ id: s.id, label: `${c.name} > ${s.name}${s.visible ? "" : " (숨김)"}` })),
  ]);
}

/** 상품코드 중복(유니크 인덱스 위반)을 알기 쉬운 오류로 바꾼다 */
export function rethrowCodeTaken(e: unknown, code: string | null | undefined): never {
  const err = e as { code?: string; constraint?: string; cause?: { code?: string; constraint?: string } };
  const pg = err?.cause ?? err;
  if (pg?.code === "23505" && pg.constraint === "products_code_uq") {
    throw conflict("PRODUCT_CODE_TAKEN", `상품코드 '${code}' 은(는) 이미 다른 상품이 쓰고 있습니다.`);
  }
  throw e;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** 상품 행 값. 엑셀처럼 보내지 않은 항목(옵션명·기간 할인)은 수정 때 건드리지 않는다 */
export function productValues(input: ProductInput) {
  return {
    name: input.name,
    code: input.code ?? null,
    kind: input.kind,
    categoryId: input.categoryId,
    price: input.price,
    salePrice: input.salePrice ?? null,
    description: input.description,
    imageUrl: input.imageUrl || input.images[0] || null,
    images: input.images,
    detailImages: input.detailImages,
    ...(input.thumbSlides !== undefined ? { thumbSlides: input.thumbSlides } : {}),
    ...(input.detailLayout !== undefined ? { detailLayout: input.detailLayout } : {}),
    showDetailTop: input.showDetailTop,
    showDetailBottom: input.showDetailBottom,
    tone: input.tone,
    badges: input.badges,
    notice: input.notice,
    status: input.status,
    sort: input.sort,
    ...(input.brand !== undefined ? { brand: input.brand } : {}),
    ...(input.brandKeywords !== undefined ? { brandKeywords: input.brandKeywords } : {}),
    ...(input.keywords !== undefined ? { keywords: input.keywords } : {}),
    ...(input.videoUrl !== undefined ? { videoUrl: input.videoUrl } : {}),
    ...(input.saleType
      ? {
          saleType: input.saleType,
          saleValue: input.saleType === "none" ? 0 : input.saleValue,
          saleStart: input.saleType === "none" ? null : (input.saleStart ?? null),
          saleEnd: input.saleType === "none" ? null : (input.saleEnd ?? null),
        }
      : {}),
    ...(input.benefitExcluded !== undefined ? { benefitExcluded: input.benefitExcluded } : {}),
    // 판매 조건 (최소·최대 수량은 화면이 늘 둘 다 보낸다)
    ...(input.minQty !== undefined ? { minQty: input.minQty } : {}),
    ...(input.maxQty !== undefined ? { maxQty: input.maxQty } : {}),
    ...(input.couponExcluded !== undefined ? { couponExcluded: input.couponExcluded } : {}),
    ...(input.priceInquiry !== undefined ? { priceInquiry: input.priceInquiry } : {}),
    // 배송비: 개별 배송비가 아니면 금액은 0 으로 둔다
    ...(input.shippingType !== undefined ? { shippingType: input.shippingType, shippingExtra: input.shippingType === "extra" ? (input.shippingExtra ?? 0) : 0 } : {}),
  };
}

type VariantRow = {
  kind: "option" | "supply";
  optionName: string;
  optionValues: string[];
  sku: string | null;
  stock: number;
  baseStock?: number;
  notifyQty?: number;
  trackStock?: boolean;
  priceDelta: number;
  active: boolean;
};

const OPTION_SEP = " / ";
const supplyName = (subject: string, item: string) => `${subject}: ${item}`;

/**
 * 입력 옵션을 저장할 줄로 바꾼다.
 * - 화면: optionSubjects + 줄마다 values → optionName = 값들을 ' / ' 로 이음 (옵션 없으면 '기본')
 * - 엑셀(optionSubjects 없음): optionName 만 온다. 지금 상품에 같은 이름 옵션이 있으면 그 값들을 그대로 쓰고,
 *   새 상품·1단 옵션 상품이면 '옵션' 1단으로 본다. 여러 단 옵션 상품에 없는 이름이면 오류.
 */
function optionRows(input: ProductInput, current: { subjects: string[]; byName: Map<string, string[]> } | null) {
  let subjects = input.optionSubjects;
  const rows: VariantRow[] = [];
  const common = (v: ProductInput["variants"][number]) => ({
    sku: v.sku || null,
    stock: v.stock,
    baseStock: v.baseStock,
    notifyQty: v.notifyQty,
    trackStock: v.trackStock,
    priceDelta: v.priceDelta,
    active: v.active,
  });
  if (subjects) {
    for (const v of input.variants) {
      const values = subjects.length ? v.values! : [];
      rows.push({ kind: "option", optionName: values.length ? values.join(OPTION_SEP) : "기본", optionValues: values, ...common(v) });
    }
  } else {
    const names = input.variants.map((v) => v.optionName ?? "기본");
    const single = names.length === 1 && names[0] === "기본";
    const multi = current && current.subjects.length > 1 ? current : null;
    subjects = single ? [] : multi ? multi.subjects : current?.subjects.length === 1 ? current.subjects : ["옵션"];
    for (const [i, v] of input.variants.entries()) {
      const name = names[i];
      let values: string[] = [];
      if (!single) {
        if (multi) {
          const known = multi.byName.get(name);
          if (!known) throw badRequest(`옵션 '${name}' 은(는) 이 상품의 옵션 목록에 없습니다. 옵션이 여러 단계인 상품은 상품 수정 화면에서 옵션을 추가해 주세요.`);
          values = known;
        } else values = [name];
      }
      rows.push({ kind: "option", optionName: name, optionValues: values, ...common(v) });
    }
  }
  for (const s of input.supplies ?? []) {
    rows.push({
      kind: "supply",
      optionName: supplyName(s.subject, s.item),
      optionValues: [s.subject, s.item],
      sku: s.sku || null,
      stock: s.stock,
      baseStock: s.baseStock,
      notifyQty: s.notifyQty,
      trackStock: s.trackStock,
      priceDelta: s.price,
      active: s.active,
    });
  }
  return { subjects, rows };
}

async function assertCategories(input: ProductInput) {
  const ids = [input.categoryId, ...(input.extraCategoryIds ?? [])];
  const found = await db.select({ id: categories.id }).from(categories).where(inArray(categories.id, ids));
  if (found.length !== new Set(ids).size) throw badRequest("존재하지 않는 카테고리입니다.");
}

/** 추가 분류를 다시 쓴다 (기본 분류와 같은 것·중복은 뺀다). 보내지 않았으면 그대로 */
async function writeExtraCategories(tx: Tx, productId: number, input: ProductInput) {
  if (!input.extraCategoryIds) return;
  const ids = [...new Set(input.extraCategoryIds)].filter((c) => c !== input.categoryId);
  await tx.delete(productCategories).where(eq(productCategories.productId, productId));
  if (ids.length) await tx.insert(productCategories).values(ids.map((categoryId, sort) => ({ productId, categoryId, sort })));
}

/**
 * 관련상품을 다시 쓴다 (양방향). 보내지 않았으면 그대로.
 * - 이 상품의 목록은 보낸 순서대로 새로 쓴다.
 * - 뺀 상품은 상대 쪽 목록에서도 이 상품을 뺀다.
 * - 새로 넣은 상품은 상대 쪽 목록 맨 뒤에 이 상품을 붙인다. 상대 쪽의 기존 순서는 건드리지 않는다.
 * - 휴지통에 든 상품·없는 상품·자기 자신은 조용히 뺀다. 휴지통에 든 상품과 맺어 둔 관계는 건드리지 않는다 (복구하면 돌아온다).
 */
async function writeRelations(tx: Tx, productId: number, input: ProductInput) {
  if (!input.relatedIds) return;
  const wanted = [...new Set(input.relatedIds)].filter((r) => r !== productId);
  const exists = wanted.length
    ? new Set(
        (
          await tx
            .select({ id: products.id })
            .from(products)
            .where(and(inArray(products.id, wanted), isNull(products.deletedAt)))
        ).map((r) => r.id),
      )
    : new Set<number>();
  const ids = wanted.filter((r) => exists.has(r));
  // 화면에 보이던 것(휴지통에 없는 상품)만 다시 쓴다
  const before = (
    await tx
      .select({ id: productRelations.relatedId })
      .from(productRelations)
      .innerJoin(products, eq(products.id, productRelations.relatedId))
      .where(and(eq(productRelations.productId, productId), isNull(products.deletedAt)))
  ).map((r) => r.id);

  const added = ids.filter((r) => !before.includes(r));
  if (added.length) {
    // 상대 쪽 목록이 이미 가득 찼으면 거기에 이 상품을 붙일 수 없다
    const full = await tx
      .select({ id: products.id, name: products.name })
      .from(products)
      .where(and(inArray(products.id, added), sql`(select count(*) from product_relations pr where pr.product_id = ${products.id}) >= ${MAX_RELATED}`));
    if (full.length) throw badRequest(`'${full[0].name}' 상품의 관련상품이 이미 ${MAX_RELATED}개라서 서로 연결할 수 없습니다. 그 상품에서 관련상품을 먼저 줄여 주세요.`);
  }

  const removed = before.filter((r) => !ids.includes(r));
  if (before.length) await tx.delete(productRelations).where(and(eq(productRelations.productId, productId), inArray(productRelations.relatedId, before)));
  if (removed.length) await tx.delete(productRelations).where(and(inArray(productRelations.productId, removed), eq(productRelations.relatedId, productId)));
  if (!ids.length) return;
  // 휴지통에 든 상품과의 관계가 남아 있으면 그 뒤 번호를 피해 앞에서부터 쓴다
  await tx.insert(productRelations).values(ids.map((relatedId, sort) => ({ productId, relatedId, sort }))).onConflictDoNothing();
  // 상대 쪽: 이번에 새로 넣은 상품에만 맨 뒤에 추가 (위에서 가득 찼는지 확인한 상품들).
  // 그대로 둔 상품은 건드리지 않는다: 상품 복사로 한쪽에만 들어 있는 관계는 다시 저장해도 한쪽 그대로다 (상대 쪽 한도를 넘기지 않는다)
  for (const other of added) {
    await tx.execute(sql`
      insert into product_relations (product_id, related_id, sort)
      select ${other}, ${productId}, coalesce(max(sort) + 1, 0) from product_relations where product_id = ${other}
      on conflict do nothing`);
  }
}

/**
 * 상품 종류·배지를 쇼핑몰 설정의 목록에 맞춘다.
 * - 종류: 목록에 있어야 한다. 다만 수정할 때 지금 값 그대로면(설정에서 지운 종류의 옛 상품) 통과시킨다
 * - 배지: 목록에 없는 것은 버린다 (설정에서 지운 배지가 폼에 남아 따라 들어온 경우)
 */
export async function withCatalogRefs(input: ProductInput, currentKind?: string): Promise<ProductInput> {
  const settings = await getSettings();
  if (input.kind !== currentKind && !settings.productKinds.some((k) => k.id === input.kind)) throw badRequest("상품 종류를 다시 골라 주세요. 쇼핑몰 설정의 상품 종류 목록에 없는 값입니다.");
  const known = new Set(settings.badges.map((b) => b.id));
  return { ...input, badges: [...new Set(input.badges)].filter((b) => known.has(b)) };
}

export async function createProduct(admin: Admin, raw: ProductInput) {
  const input = await withCatalogRefs(raw);
  await assertCategories(input);
  const id = await db.transaction((tx) => insertProduct(tx, input)).catch((e) => rethrowCodeTaken(e, input.code));
  invalidateCatalog();
  await audit(admin.id, "product.create", `product:${id}`, { name: input.name });
  return id;
}

/** 상품 등록 본체 (트랜잭션 안에서). 엑셀 일괄 등록도 이것을 쓴다 */
export async function insertProduct(tx: Tx, input: ProductInput) {
  const { subjects, rows } = optionRows(input, null);
  const [row] = await tx.insert(products).values({ ...productValues(input), optionSubjects: subjects }).returning({ id: products.id });
  await tx.insert(productVariants).values(
    rows.map((v, sort) => ({
      productId: row.id,
      kind: v.kind,
      optionName: v.optionName,
      optionValues: v.optionValues,
      sku: v.sku,
      stock: v.stock,
      notifyQty: v.notifyQty ?? 3,
      trackStock: v.trackStock ?? true,
      priceDelta: v.priceDelta,
      active: v.active,
      sort,
    })),
  );
  await writeExtraCategories(tx, row.id, input);
  await writeRelations(tx, row.id, input);
  return row.id;
}

/**
 * 상품 수정. 옵션은 (선택옵션/추가옵션, 옵션명) 으로 맞춘다.
 * - 같은 줄이 있으면 수정 (재고는 화면을 연 뒤 주문으로 빠진 수량을 덮어쓰지 않도록 차이만 반영)
 * - 새 줄이면 추가
 * - 목록에서 빠진 줄은 미노출(active=false). 주문 내역·재고 복원을 위해 지우지 않는다.
 *   수정 화면에서 저장했으면 '지운 줄'로도 표시해(deletedAt) 수정 화면에 다시 나오지 않게 한다.
 *   추가옵션을 보내지 않았으면(엑셀) 추가옵션은 그대로 두고, 빠진 선택옵션도 미노출로만 둔다 (지운 줄로 표시하지 않는다).
 * - 지웠던 줄을 다시 보내면 되살린다 (deletedAt 을 비운다).
 */
export async function updateProduct(admin: Admin, id: number, raw: ProductInput) {
  const [cur] = await db.select({ kind: products.kind }).from(products).where(eq(products.id, id));
  const input = await withCatalogRefs(raw, cur?.kind);
  await assertCategories(input);
  await db.transaction((tx) => applyProductUpdate(tx, id, input)).catch((e) => rethrowCodeTaken(e, input.code));
  invalidateCatalog();
  await audit(admin.id, "product.update", `product:${id}`, { name: input.name, status: input.status });
}

/** 상품 수정 본체 (트랜잭션 안에서). 엑셀 일괄 수정도 이것을 쓴다 */
export async function applyProductUpdate(tx: Tx, id: number, input: ProductInput) {
  const [cur] = await tx.select({ subjects: products.optionSubjects }).from(products).where(eq(products.id, id)).for("update");
  if (!cur) throw notFound("상품");
  const existing = await tx.select().from(productVariants).where(eq(productVariants.productId, id));
  const byName = new Map(existing.filter((v) => v.kind === "option").map((v) => [v.optionName, v.optionValues]));
  const { subjects, rows } = optionRows(input, { subjects: cur.subjects, byName });

  await tx
    .update(products)
    .set({ ...productValues(input), optionSubjects: subjects, updatedAt: new Date() })
    .where(eq(products.id, id));

  const key = (kind: string, name: string) => `${kind}\u001e${name}`;
  const byKey = new Map(existing.map((v) => [key(v.kind, v.optionName), v]));
  const keep = new Set<number>();
  for (const [sort, v] of rows.entries()) {
    const found = byKey.get(key(v.kind, v.optionName));
    if (found) {
      keep.add(found.id);
      const stock = v.baseStock != null ? sql`${productVariants.stock} + ${v.stock - v.baseStock}` : sql`${v.stock}`;
      await tx
        .update(productVariants)
        .set({
          stock,
          optionValues: v.optionValues,
          sku: v.sku,
          ...(v.notifyQty != null ? { notifyQty: v.notifyQty } : {}),
          ...(v.trackStock != null ? { trackStock: v.trackStock } : {}),
          priceDelta: v.priceDelta,
          sort,
          active: v.active,
          // 지웠던 옵션을 다시 만들면 되살린다
          deletedAt: null,
        })
        .where(eq(productVariants.id, found.id));
    } else {
      await tx.insert(productVariants).values({
        productId: id,
        kind: v.kind,
        optionName: v.optionName,
        optionValues: v.optionValues,
        sku: v.sku,
        stock: v.stock,
        notifyQty: v.notifyQty ?? 3,
        trackStock: v.trackStock ?? true,
        priceDelta: v.priceDelta,
        active: v.active,
        sort,
      });
    }
  }
  // 수정 화면은 추가옵션까지 늘 함께 보낸다. 화면에서 뺀 줄만 '지운 줄'로 표시한다 (엑셀에 없는 줄은 미노출만)
  const fromScreen = !!input.supplies;
  const removed = existing
    .filter((v) => !v.deletedAt && !keep.has(v.id) && (v.kind === "option" || input.supplies))
    .filter((v) => v.active || fromScreen)
    .map((v) => v.id);
  if (removed.length) {
    await tx
      .update(productVariants)
      .set({ active: false, ...(fromScreen ? { deletedAt: new Date() } : {}) })
      .where(inArray(productVariants.id, removed));
  }
  await writeExtraCategories(tx, id, input);
  await writeRelations(tx, id, input);
}


// ---------------------------------------------------------------- 휴지통
// 삭제는 바로 지우지 않고 휴지통에 넣는다: deletedAt 을 찍고 status 를 hidden 으로 바꾼다.
// 쇼핑몰은 hidden 상품을 어디서도 보여 주지 않으므로 고객 화면 쪽 조회는 손대지 않아도 되고, 관리자 목록만 deletedAt 으로 거른다.
// 복구하면 숨김 상태로 돌아온다 (확인한 뒤 직접 판매중으로 바꾸게). 완전히 지우는 것은 휴지통 화면에서 대표만.

/** 휴지통으로 보낸다. 한 번도 주문되지 않은 상품만 (주문 이력이 있으면 '숨김'을 쓰도록 안내) */
export async function deleteProduct(admin: Admin, id: number) {
  const [ordered] = await db.select({ id: orderItems.id }).from(orderItems).where(eq(orderItems.productId, id)).limit(1);
  if (ordered) throw conflict("PRODUCT_HAS_ORDERS", "주문 이력이 있는 상품은 삭제할 수 없습니다. 판매 상태를 '숨김'으로 바꿔 주세요.");
  const trashed = await db
    .update(products)
    .set({ deletedAt: new Date(), status: "hidden" })
    .where(and(eq(products.id, id), isNull(products.deletedAt)))
    .returning({ name: products.name });
  if (!trashed.length) throw notFound("상품");
  invalidateCatalog();
  await audit(admin.id, "product.trash", `product:${id}`, { name: trashed[0].name });
}

/** 휴지통에 있는 상품 (최근에 넣은 것부터) */
export async function listTrashedProducts() {
  return db
    .select({ id: products.id, name: products.name, code: products.code, price: products.price, imageUrl: productThumbUrl, deletedAt: products.deletedAt })
    .from(products)
    .where(isNotNull(products.deletedAt))
    .orderBy(desc(products.deletedAt))
    .limit(500);
}

/** 휴지통에 든 상품 수 (상품 목록 머리의 "휴지통 (N)") */
export async function countTrashedProducts() {
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(products).where(isNotNull(products.deletedAt));
  return n;
}

/** 휴지통에서 꺼낸다. 숨김 상태로 돌아온다 */
export async function restoreProducts(admin: Admin, ids: number[]) {
  const rows = await db
    .update(products)
    .set({ deletedAt: null, updatedAt: new Date() })
    .where(and(inArray(products.id, ids), isNotNull(products.deletedAt)))
    .returning({ id: products.id });
  invalidateCatalog();
  await audit(admin.id, "product.restore", "products", { ids: rows.map((r) => r.id) });
  return rows.length;
}

/** 휴지통의 상품을 완전히 지운다 (되돌릴 수 없음). 휴지통에 없는 상품은 건드리지 않는다. 그 상품의 후기·문의도 함께 지워진다 */
export async function purgeProducts(admin: Admin, ids: number[]) {
  const ordered = new Set((await db.selectDistinct({ id: orderItems.productId }).from(orderItems).where(inArray(orderItems.productId, ids))).map((r) => r.id));
  const target = ids.filter((id) => !ordered.has(id));
  const deleted = target.length
    ? await db
        .delete(products)
        .where(and(inArray(products.id, target), isNotNull(products.deletedAt)))
        .returning({ id: products.id, name: products.name })
    : [];
  invalidateCatalog();
  await audit(admin.id, "product.purge", "products", { deleted: deleted.map((d) => ({ id: d.id, name: d.name })) });
  return deleted.length;
}

// ---------------------------------------------------------------- 목록 선택수정 · 복사

export type BulkProductRow = { id: number; name: string; categoryId: string; price: number; salePrice: number | null; status: "active" | "hidden" | "soldout" };

/**
 * 목록에서 고른 상품의 이름·기본 분류·정가·할인가·판매 상태를 한꺼번에 저장.
 * 기본 분류를 바꾸면 추가 분류표에서 같은 분류를 빼서 겹치지 않게 한다.
 */
export async function bulkUpdateProducts(admin: Admin, rows: BulkProductRow[]) {
  if (!rows.length) throw badRequest("수정할 상품을 고르세요.");
  const catIds = [...new Set(rows.map((r) => r.categoryId))];
  const found = await db.select({ id: categories.id }).from(categories).where(inArray(categories.id, catIds));
  if (found.length !== catIds.length) throw badRequest("없는 분류가 있습니다.");
  for (const r of rows) {
    if (r.salePrice != null && r.salePrice >= r.price) throw badRequest(`'${r.name}': 할인가는 정가보다 낮아야 합니다.`);
  }
  await db.transaction(async (tx) => {
    for (const r of rows) {
      const u = await tx
        .update(products)
        .set({ name: r.name, categoryId: r.categoryId, price: r.price, salePrice: r.salePrice, status: r.status, updatedAt: new Date() })
        .where(and(eq(products.id, r.id), isNull(products.deletedAt)))
        .returning({ id: products.id });
      if (!u.length) throw notFound(`상품 #${r.id}`);
      await tx.delete(productCategories).where(and(eq(productCategories.productId, r.id), eq(productCategories.categoryId, r.categoryId)));
    }
  });
  invalidateCatalog();
  await audit(admin.id, "product.bulk_update", "products", { ids: rows.map((r) => r.id) });
}

/** 여러 개를 휴지통으로. 주문 이력이 있는 상품은 건너뛰고 알려 준다 */
export async function bulkDeleteProducts(admin: Admin, ids: number[]) {
  const ordered = new Set(
    (await db.selectDistinct({ id: orderItems.productId }).from(orderItems).where(inArray(orderItems.productId, ids))).map((r) => r.id),
  );
  const target = ids.filter((id) => !ordered.has(id));
  const deleted = target.length
    ? await db
        .update(products)
        .set({ deletedAt: new Date(), status: "hidden" })
        .where(and(inArray(products.id, target), isNull(products.deletedAt)))
        .returning({ id: products.id, name: products.name })
    : [];
  invalidateCatalog();
  await audit(admin.id, "product.bulk_trash", "products", { deleted: deleted.map((d) => d.id), skipped: [...ordered] });
  return { deleted: deleted.length, skipped: ids.filter((id) => ordered.has(id)) };
}

/**
 * 상품 복사. 이름 뒤 " (복사본)", 옵션·추가옵션·추가 분류·사진·상세·고시정보를 그대로.
 * - 복사본은 '숨김'으로 만든다 (판매 상태를 그대로 두면 같은 상품이 바로 두 개 보인다)
 * - 상품코드와 이전 쇼핑몰 번호(external_id)는 겹치면 안 되니 비운다 (원본만 갖는다: 다시 가져올 때의 키·예전 주소 연결용).
 *   재고는 0 (실물 재고를 두 번 세지 않게). 재고 사용 여부는 그대로
 * - 관련상품은 복사본 쪽에만 같은 순서로 넣는다 (한 방향, MAX_RELATED 개까지). 상대 상품의 목록에는 복사본을 넣지 않는다:
 *   숨김 상태의 복사본이 다른 상품의 관련상품 자리를 차지하지 않게. 복사본을 수정·저장할 때 관련상품을 바꾸면 그때부터 양방향 규칙을 따른다.
 *   휴지통에 든 상품과의 관계는 가져오지 않는다
 * - 메인 진열·고정 순서·고객 혜택 대상·후기는 복사하지 않는다
 */
export async function copyProduct(admin: Admin, id: number) {
  const newId = await db.transaction(async (tx) => {
    const [p] = await tx.select().from(products).where(and(eq(products.id, id), isNull(products.deletedAt)));
    if (!p) throw notFound("상품");
    const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = p;
    void _id;
    void _c;
    void _u;
    const [row] = await tx
      .insert(products)
      .values({ ...rest, name: `${p.name} (복사본)`.slice(0, 100), code: null, externalId: null, status: "hidden", deletedAt: null })
      .returning({ id: products.id });
    const vs = await tx.select().from(productVariants).where(and(eq(productVariants.productId, id), eq(productVariants.active, true)));
    if (vs.length)
      await tx.insert(productVariants).values(
        vs.map((v) => ({ productId: row.id, kind: v.kind, optionName: v.optionName, optionValues: v.optionValues, sku: null, stock: 0, notifyQty: v.notifyQty, trackStock: v.trackStock, priceDelta: v.priceDelta, active: true, sort: v.sort })),
      );
    const extra = await tx.select().from(productCategories).where(eq(productCategories.productId, id));
    if (extra.length) await tx.insert(productCategories).values(extra.map((e) => ({ productId: row.id, categoryId: e.categoryId, sort: e.sort })));
    const related = await tx
      .select({ relatedId: productRelations.relatedId })
      .from(productRelations)
      .innerJoin(products, eq(products.id, productRelations.relatedId))
      .where(and(eq(productRelations.productId, id), isNull(products.deletedAt)))
      .orderBy(asc(productRelations.sort), asc(productRelations.relatedId))
      .limit(MAX_RELATED);
    if (related.length) await tx.insert(productRelations).values(related.map((r, sort) => ({ productId: row.id, relatedId: r.relatedId, sort })));
    return row.id;
  });
  invalidateCatalog();
  await audit(admin.id, "product.copy", `product:${newId}`, { from: id });
  return newId;
}

// ---------------------------------------------------------------- 재고 관리

export const STOCK_PAGE_SIZE = 50;

/** 옵션별 창고재고·주문대기(예약)·가용재고. 기본은 가용재고 적은 순. 재고 사용안함 옵션은 재고가 없으니 나오지 않는다 */
export async function listStock(opts: { q?: string; categoryId?: string; low?: boolean; kind?: string; page?: number }) {
  const where: SQL[] = [eq(productVariants.active, true), eq(productVariants.trackStock, true), isNull(products.deletedAt)];
  if (opts.q?.trim()) {
    const q = opts.q.trim();
    const id = Number(q);
    where.push(or(ilike(products.name, `%${q}%`), ilike(productVariants.optionName, `%${q}%`), eq(productVariants.sku, q), Number.isInteger(id) && id > 0 ? eq(products.id, id) : undefined)!);
  }
  if (opts.categoryId) where.push(categoryAndChildren(opts.categoryId));
  if (opts.kind === "option" || opts.kind === "supply") where.push(eq(productVariants.kind, opts.kind));
  const available = availableSql();
  if (opts.low) where.push(sql`${available} <= ${productVariants.notifyQty}`);
  const cond = and(...where);
  const page = Math.max(1, opts.page ?? 1);
  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        id: productVariants.id,
        productId: products.id,
        productName: products.name,
        productStatus: products.status,
        productCode: products.code,
        imageUrl: productThumbUrl,
        kind: productVariants.kind,
        optionName: productVariants.optionName,
        sku: productVariants.sku,
        stock: productVariants.stock,
        available,
        notifyQty: productVariants.notifyQty,
      })
      .from(productVariants)
      .innerJoin(products, eq(products.id, productVariants.productId))
      .where(cond)
      .orderBy(asc(available), asc(products.id), asc(productVariants.sort))
      .limit(STOCK_PAGE_SIZE)
      .offset((page - 1) * STOCK_PAGE_SIZE),
    db.select({ total: sql<number>`count(*)::int` }).from(productVariants).innerJoin(products, eq(products.id, productVariants.productId)).where(cond),
  ]);
  return { rows: rows.map((r) => ({ ...r, reserved: r.stock - r.available })), total, page, pages: Math.max(1, Math.ceil(total / STOCK_PAGE_SIZE)) };
}

/**
 * 상품별 재고: 옵션 재고를 상품 단위로 더한 값. 기본은 가용재고 적은 순.
 * 옵션이 하나뿐인 상품은 그 옵션(variantId)의 재고를 이 화면에서 바로 고칠 수 있다.
 * 재고 사용안함 옵션은 더하지 않는다 (모든 옵션이 사용안함인 상품은 나오지 않는다).
 */
export async function listProductStock(opts: { q?: string; categoryId?: string; low?: boolean; page?: number }) {
  const where: SQL[] = [eq(productVariants.active, true), eq(productVariants.trackStock, true), isNull(products.deletedAt)];
  if (opts.q?.trim()) {
    const q = opts.q.trim();
    const id = Number(q);
    where.push(or(ilike(products.name, `%${q}%`), Number.isInteger(id) && id > 0 ? eq(products.id, id) : undefined)!);
  }
  if (opts.categoryId) where.push(categoryAndChildren(opts.categoryId));
  const cond = and(...where);
  const available = sql<number>`sum(${availableSql()})::int`;
  // 옵션 가운데 하나라도 가용재고가 통보수량 이하인 상품
  const low = sql<boolean>`bool_or(${availableSql()} <= ${productVariants.notifyQty})`;
  const having = opts.low ? low : undefined;
  const page = Math.max(1, opts.page ?? 1);
  const [rows, counted] = await Promise.all([
    db
      .select({
        productId: products.id,
        productName: products.name,
        productStatus: products.status,
        options: sql<number>`count(*)::int`,
        stock: sql<number>`sum(${productVariants.stock})::int`,
        available,
        low,
        variantId: sql<number>`min(${productVariants.id})::int`,
        notifyQty: sql<number>`min(${productVariants.notifyQty})::int`,
      })
      .from(productVariants)
      .innerJoin(products, eq(products.id, productVariants.productId))
      .where(cond)
      .groupBy(products.id)
      .having(having)
      .orderBy(asc(available), asc(products.id))
      .limit(STOCK_PAGE_SIZE)
      .offset((page - 1) * STOCK_PAGE_SIZE),
    // 조건에 맞는 상품 수 (묶은 줄 수)
    db.select({ id: products.id }).from(productVariants).innerJoin(products, eq(products.id, productVariants.productId)).where(cond).groupBy(products.id).having(having),
  ]);
  const total = counted.length;
  return { rows: rows.map((r) => ({ ...r, reserved: r.stock - r.available })), total, page, pages: Math.max(1, Math.ceil(total / STOCK_PAGE_SIZE)) };
}

/**
 * 재고 일괄 저장. baseStock 은 화면을 열 때의 창고재고 — 그 사이 배송 처리로 빠진 수량을 덮어쓰지 않게 차이만 더한다.
 * 결과가 음수가 되면 거절한다.
 */
export async function saveStock(admin: Admin, rows: { id: number; stock: number; baseStock: number; notifyQty: number }[]) {
  if (!rows.length) throw badRequest("바꾼 재고가 없습니다.");
  await db.transaction(async (tx) => {
    for (const r of rows) {
      const [u] = await tx
        .update(productVariants)
        .set({ stock: sql`${productVariants.stock} + ${r.stock - r.baseStock}`, notifyQty: r.notifyQty })
        .where(eq(productVariants.id, r.id))
        .returning({ stock: productVariants.stock, name: productVariants.optionName });
      if (!u) throw notFound("옵션");
      if (u.stock < 0) throw badRequest(`'${u.name}' 재고가 0보다 작아집니다. 새로고침 후 다시 입력하세요.`);
    }
  });
  invalidateCatalog();
  await audit(admin.id, "stock.update", "variants", { n: rows.length, changes: rows.map((r) => [r.id, r.stock - r.baseStock]) });
}
