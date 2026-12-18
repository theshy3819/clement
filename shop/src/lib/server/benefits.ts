// 고객 혜택. 가격은 읽을 때 계산한다 (lib/price-rules.ts sellingPrice)
import { and, desc, eq, gt, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { cacheLife, cacheTag } from "next/cache";
import { CATALOG_TAG, inCategoryTree } from "@/lib/commerce/db";
import { currentTx, db, schema, type Db, type Tx } from "@/lib/db";
import { benefitCalc, sellingPrice, withoutProducts, type BenefitRule, type PriceFields } from "@/lib/price-rules";
import { invalidateCatalog } from "./catalog";
import { badRequest, notFound } from "./errors";

const { benefits, benefitProducts, products, categories } = schema;

async function cachedBenefitRules(): Promise<BenefitRule[]> {
  "use cache";
  cacheTag(CATALOG_TAG);
  // 시작·종료는 읽을 때 시각으로 거른다. 새로 시작하는 혜택이 몇 분 안에 잡히도록 짧게
  cacheLife("minutes");
  return readBenefitRules(db);
}

/**
 * 아직 끝나지 않은 진행 혜택 (시작 전 포함). 상품·혜택이 바뀌면 CATALOG_TAG 로 비워진다.
 * 트랜잭션 안(주문 금액 계산 등)에서 불리면 캐시를 거치지 않고 그 트랜잭션 연결로 바로 읽는다 (이유는 settings.ts getSettings 와 같다)
 */
export async function getBenefitRules(): Promise<BenefitRule[]> {
  const tx = currentTx();
  return tx ? readBenefitRules(tx) : cachedBenefitRules();
}

async function readBenefitRules(conn: Db | Tx): Promise<BenefitRule[]> {
  const rows = await conn.select().from(benefits).where(and(eq(benefits.active, true), or(isNull(benefits.endsAt), gt(benefits.endsAt, new Date()))));
  if (!rows.length) return [];
  const listed = await conn.select().from(benefitProducts).where(inArray(benefitProducts.benefitId, rows.map((r) => r.id)));
  // 상품에서 '고객 혜택 적용 안 함'으로 둔 것은 어떤 혜택에서도 뺀다.
  // 가격을 읽는 곳(목록·상세·장바구니·주문·관리자)이 모두 이 규칙 목록을 쓰므로 여기 한 곳에서만 거른다
  const excluded = (await conn.select({ id: products.id }).from(products).where(eq(products.benefitExcluded, true))).map((p) => p.id);
  const out: BenefitRule[] = [];
  for (const r of rows) {
    let mode: BenefitRule["mode"];
    let productIds: number[] = [];
    if (r.scope === "all") mode = "all";
    else if (r.scope === "category") {
      mode = "in";
      if (r.categoryIds.length) {
        const found = await conn
          .select({ id: products.id })
          .from(products)
          .where(sql.join(r.categoryIds.map((c) => inCategoryTree(c)), sql` or `));
        productIds = found.map((f) => f.id);
      }
    } else {
      mode = r.scope === "exclude" ? "out" : "in";
      productIds = listed.filter((l) => l.benefitId === r.id).map((l) => l.productId);
    }
    ({ mode, productIds } = withoutProducts(mode, productIds, excluded));
    out.push({
      id: r.id,
      name: r.name,
      startsAt: r.startsAt.toISOString(),
      endsAt: r.endsAt?.toISOString() ?? null,
      type: r.type === "amount" ? "amount" : "percent",
      value: r.value,
      unit: r.unit,
      rounding: r.rounding === "floor" ? "floor" : r.rounding === "ceil" ? "ceil" : "round",
      mode,
      productIds,
    });
  }
  return out;
}

/** 판매가 계산기 (혜택 반영). 한 요청 안에서 여러 상품에 쓴다 */
export async function getPricer() {
  const rules = await getBenefitRules();
  const now = Date.now();
  return (p: PriceFields & { id: number }) => sellingPrice(p, rules, now);
}

// ---------------------------------------------------------------- 관리자

export type BenefitState = "on" | "wait" | "end" | "off";
export const benefitState = (b: { active: boolean; startsAt: Date; endsAt: Date | null }, now = Date.now()): BenefitState =>
  !b.active ? "off" : now < b.startsAt.getTime() ? "wait" : b.endsAt && now > b.endsAt.getTime() ? "end" : "on";

export async function listAdminBenefits() {
  const rows = await db
    .select({
      b: benefits,
      items: sql<number>`(select count(*)::int from benefit_products bp where bp.benefit_id = "benefits"."id")`,
    })
    .from(benefits)
    .orderBy(desc(benefits.id));
  const cats = await db.select({ id: categories.id, name: categories.name }).from(categories);
  const rules = await getBenefitRules();
  const pricer = await getPricer();
  // 지금 이 혜택이 판매가를 정한 상품 수 ('지금 할인중인 상품')
  const all = rules.length ? await db.select().from(products).where(inArray(products.status, ["active", "soldout"])) : [];
  const winning = new Map<number, number>();
  for (const p of all) {
    const s = pricer(p);
    if (s.benefit) winning.set(s.benefit.id, (winning.get(s.benefit.id) ?? 0) + 1);
  }
  return rows.map(({ b, items }) => ({
    ...b,
    items,
    state: benefitState(b),
    categoryNames: b.categoryIds.map((id) => cats.find((c) => c.id === id)?.name ?? id),
    applied: winning.get(b.id) ?? 0,
  }));
}

export async function getAdminBenefit(id: number) {
  const [b] = await db.select().from(benefits).where(eq(benefits.id, id));
  if (!b) return null;
  const items = await db
    .select({ id: products.id, name: products.name, price: products.price, salePrice: products.salePrice, saleType: products.saleType, saleValue: products.saleValue, saleStart: products.saleStart, saleEnd: products.saleEnd })
    .from(benefitProducts)
    .innerJoin(products, eq(products.id, benefitProducts.productId))
    // 휴지통에 든 상품은 폼에 올리지 않는다 (저장하면 대상에서도 빠진다)
    .where(and(eq(benefitProducts.benefitId, id), isNull(products.deletedAt)));
  return { ...b, products: items.map((p) => ({ id: p.id, name: p.name, price: p.price })) };
}

export type BenefitInput = {
  name: string;
  active: boolean;
  startsAt: Date;
  /** null = 끝나는 날 없음 */
  endsAt: Date | null;
  type: "amount" | "percent";
  value: number;
  unit: number;
  rounding: "round" | "floor" | "ceil";
  scope: "all" | "items" | "exclude" | "category";
  categoryIds: string[];
  productIds: number[];
};

export async function saveBenefit(id: number | null, input: BenefitInput) {
  if (input.endsAt && input.endsAt <= input.startsAt) throw badRequest("종료 시각이 시작 시각보다 뒤여야 합니다.");
  if (input.type === "percent" && (input.value < 1 || input.value > 99)) throw badRequest("할인율은 1~99% 사이로 입력하세요.");
  const productIds = input.scope === "items" || input.scope === "exclude" ? [...new Set(input.productIds)] : [];
  const categoryIds = input.scope === "category" ? [...new Set(input.categoryIds)] : [];
  if (input.scope === "items" && !productIds.length) throw badRequest("할인할 상품을 고르세요.");
  if (input.scope === "category" && !categoryIds.length) throw badRequest("분류를 하나 이상 고르세요.");
  if (categoryIds.length) {
    const found = await db.select({ id: categories.id }).from(categories).where(inArray(categories.id, categoryIds));
    if (found.length !== categoryIds.length) throw badRequest("없는 분류가 있습니다.");
  }
  const values = {
    name: input.name,
    active: input.active,
    startsAt: input.startsAt,
    endsAt: input.endsAt,
    type: input.type,
    value: input.value,
    unit: input.unit,
    rounding: input.rounding,
    scope: input.scope,
    categoryIds,
    updatedAt: new Date(),
  };
  const bid = await db.transaction(async (tx) => {
    let bid = id;
    if (bid) {
      const u = await tx.update(benefits).set(values).where(eq(benefits.id, bid)).returning({ id: benefits.id });
      if (!u.length) throw notFound("혜택");
    } else {
      [{ id: bid }] = await tx.insert(benefits).values(values).returning({ id: benefits.id });
    }
    await tx.delete(benefitProducts).where(eq(benefitProducts.benefitId, bid!));
    if (productIds.length) {
      // 있는 상품만 넣는다 (휴지통에 든 상품은 뺀다)
      const found = await tx
        .select({ id: products.id })
        .from(products)
        .where(and(inArray(products.id, productIds), isNull(products.deletedAt)));
      if (found.length) await tx.insert(benefitProducts).values(found.map((f) => ({ benefitId: bid!, productId: f.id })));
    }
    return bid!;
  });
  invalidateCatalog();
  return bid;
}

export async function deleteBenefit(id: number) {
  const d = await db.delete(benefits).where(eq(benefits.id, id)).returning({ id: benefits.id });
  if (!d.length) throw notFound("혜택");
  invalidateCatalog();
}

// ---------------------------------------------------------------- 상품 할인가 → 혜택으로 옮기기

type Fit = { unit: number; rounding: "round" | "floor" | "ceil" };
/** 할인가를 그대로 다시 만들 수 있는 계산 방식 후보 (앞의 것부터 고른다) */
const FITS: Fit[] = [
  { unit: 1, rounding: "round" },
  { unit: 10, rounding: "round" },
  { unit: 100, rounding: "round" },
  { unit: 1000, rounding: "round" },
  { unit: 10, rounding: "floor" },
  { unit: 100, rounding: "floor" },
  { unit: 1000, rounding: "floor" },
  { unit: 10, rounding: "ceil" },
  { unit: 100, rounding: "ceil" },
  { unit: 1000, rounding: "ceil" },
];

/** 혜택 하나에 담는 상품 수 (혜택 수정 폼의 한도와 같다) */
const GROUP_MAX = 3000;

export type DiscountGroup = {
  /** 할인율 (%) */
  pct: number;
  unit: number;
  rounding: Fit["rounding"];
  /** 혜택으로 옮길 수 있는 상품 */
  productIds: number[];
  /** 예시 상품명 */
  samples: string[];
  /** 같은 할인율이지만 금액이 딱 맞지 않거나, 기간 할인이 걸려 있거나, 고객 혜택 적용 안 함이라 그대로 두는 상품 수 */
  skipped: number;
};

export type DiscountRow = { id: number; name: string; price: number; salePrice: number | null; saleType: string; benefitExcluded: boolean };

/**
 * 할인가가 든 상품을 할인율별로 묶는다 (순수 계산).
 * 혜택으로 옮겨도 판매가가 1원도 달라지지 않는 상품만 옮길 대상이 된다:
 * 정가에서 그 할인율로 계산한 값(단위·반올림 방식 포함)이 지금 할인가와 똑같아야 한다.
 */
export function groupDiscounts(rows: DiscountRow[]): DiscountGroup[] {
  const byPct = new Map<number, DiscountRow[]>();
  for (const r of rows) {
    if (r.price <= 0 || r.salePrice == null) continue;
    const pct = Math.round((1 - r.salePrice / r.price) * 100);
    if (pct < 1 || pct > 99) continue;
    byPct.set(pct, [...(byPct.get(pct) ?? []), r]);
  }
  const out: DiscountGroup[] = [];
  for (const [pct, list] of byPct) {
    // 기간 할인이 따로 걸린 상품은 기간 밖 가격 규칙이 달라지므로 건드리지 않는다.
    // '고객 혜택 적용 안 함' 상품도 그대로 둔다: 혜택으로 옮기면 할인가가 비워지는데 혜택은 받지 못해 정가가 된다
    const plain = list.filter((r) => r.saleType === "none" && !r.benefitExcluded);
    let best: { fit: Fit; hit: DiscountRow[] } = { fit: FITS[0], hit: [] };
    for (const fit of FITS) {
      const hit = plain.filter((r) => benefitCalc(r.price, { type: "percent", value: pct, ...fit }) === r.salePrice);
      if (hit.length > best.hit.length) best = { fit, hit };
    }
    const hit = best.hit.slice(0, GROUP_MAX);
    out.push({ pct, ...best.fit, productIds: hit.map((r) => r.id), samples: hit.slice(0, 3).map((r) => r.name), skipped: list.length - hit.length });
  }
  return out.sort((a, b) => a.pct - b.pct);
}

/** 상품에 직접 넣은 할인가(엑셀 '할인가' 등)를 할인율별로 묶는다. 휴지통에 든 상품은 뺀다 */
export async function listDiscountGroups(conn: Db | Tx = db): Promise<DiscountGroup[]> {
  const rows = await conn
    .select({ id: products.id, name: products.name, price: products.price, salePrice: products.salePrice, saleType: products.saleType, benefitExcluded: products.benefitExcluded })
    .from(products)
    .where(and(isNotNull(products.salePrice), isNull(products.deletedAt)))
    .orderBy(products.id);
  return groupDiscounts(rows);
}

/**
 * 한 할인율 묶음을 고객 혜택으로 옮긴다: 혜택을 만들고 그 상품들의 할인가를 비운다.
 * 판매가는 그대로다 (혜택이 같은 값을 계산한다). 한 트랜잭션이라 중간에 실패하면 아무것도 바뀌지 않는다.
 * 옮긴 혜택은 끝나는 날이 없다 (상시 할인가였으므로). 관리자가 혜택 수정에서 기간을 정할 수 있다.
 */
export async function moveDiscountGroupToBenefit(pct: number) {
  const res = await db.transaction(async (tx) => {
    const g = (await listDiscountGroups(tx)).find((x) => x.pct === pct);
    if (!g || !g.productIds.length) throw badRequest("옮길 상품이 없습니다. 화면을 새로 고쳐 주세요.");
    const [{ id }] = await tx
      .insert(benefits)
      .values({ name: `상품 할인 ${pct}%`, active: true, startsAt: new Date(), endsAt: null, type: "percent", value: pct, unit: g.unit, rounding: g.rounding, scope: "items", categoryIds: [] })
      .returning({ id: benefits.id });
    await tx.insert(benefitProducts).values(g.productIds.map((productId) => ({ benefitId: id, productId })));
    await tx.update(products).set({ salePrice: null, updatedAt: new Date() }).where(inArray(products.id, g.productIds));
    return { id, moved: g.productIds.length };
  });
  invalidateCatalog();
  return res;
}
