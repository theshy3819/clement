// 분류(카테고리) 관리. 2단계(대분류 > 소분류)까지.
// id 는 주소(/category/<id>)로 쓰이므로 만든 뒤 바꾸지 않는다. 소분류 id 는 '<대분류>-<영문>' 형태로 만든다.
import { and, asc, count, eq, inArray, isNotNull, isNull, max, or, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { readAutoRule, type CategoryAutoRule } from "@/lib/category-auto-rule";
import { getSettings } from "../settings";
import { invalidateCatalog } from "../catalog";
import { badRequest, conflict, notFound } from "../errors";

const { categories, products, homeSections } = schema;

export type AdminCategory = {
  id: string;
  name: string;
  parentId: string | null;
  sort: number;
  visible: boolean;
  /** 자동 규칙 (없으면 보통 분류). lib/category-auto-rule.ts */
  autoRule: CategoryAutoRule | null;
  /** 메뉴에서 강조색으로 보일지 */
  accent: boolean;
  /** 이 분류에 직접 넣은 상품 수 (자동 규칙으로 모이는 상품은 세지 않는다) */
  productCount: number;
  children: AdminCategory[];
};

export async function listAdminCategories(): Promise<AdminCategory[]> {
  const [rows, counts] = await Promise.all([
    db.select().from(categories).orderBy(asc(categories.sort), asc(categories.name)),
    // 기본 분류 + 추가 분류로 들어 있는 상품 수 (휴지통에 든 상품은 세지 않는다: 상품 목록에서 보이는 수와 같게)
    db
      .execute<{ id: string; n: number }>(sql`
        select category_id as id, count(distinct product_id)::int as n from (
          select ${products.categoryId} as category_id, ${products.id} as product_id from ${products} where ${products.deletedAt} is null
          union all
          select pc.category_id, pc.product_id from product_categories pc join products p on p.id = pc.product_id where p.deleted_at is null
        ) x group by category_id`)
      .then((r) => r.rows),
  ]);
  const n = new Map(counts.map((c) => [c.id, c.n]));
  const node = (c: (typeof rows)[number]): AdminCategory => ({
    id: c.id,
    name: c.name,
    parentId: c.parentId,
    sort: c.sort,
    visible: c.visible,
    autoRule: readAutoRule(c.autoRule),
    accent: c.accent,
    productCount: n.get(c.id) ?? 0,
    children: rows.filter((x) => x.parentId === c.id).map(node),
  });
  return rows.filter((c) => !c.parentId).map(node);
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export async function createCategory(input: { parentId: string | null; slug: string; name: string }) {
  const slug = input.slug.trim().toLowerCase();
  if (!SLUG.test(slug) || slug.length > 30) throw badRequest("주소용 이름은 영문 소문자·숫자·하이픈(-)으로 30자까지 쓸 수 있습니다.");
  let id = slug;
  if (input.parentId) {
    const [parent] = await db.select().from(categories).where(eq(categories.id, input.parentId));
    if (!parent) throw notFound("상위 분류");
    if (parent.parentId) throw badRequest("분류는 2단계(대분류 > 소분류)까지 만들 수 있습니다.");
    id = `${parent.id}-${slug}`;
  }
  const [{ last }] = await db
    .select({ last: max(categories.sort) })
    .from(categories)
    .where(input.parentId ? eq(categories.parentId, input.parentId) : isNull(categories.parentId));
  const created = await db
    .insert(categories)
    .values({ id, name: input.name.trim(), parentId: input.parentId, sort: (last ?? -1) + 1 })
    .onConflictDoNothing()
    .returning();
  if (!created.length) throw conflict("DUPLICATE_CATEGORY", `'${id}' 주소를 쓰는 분류가 이미 있습니다.`);
  invalidateCatalog();
  return created[0];
}

export async function updateCategory(id: string, input: { name?: string; visible?: boolean; autoRule?: CategoryAutoRule | null; accent?: boolean }) {
  // 배지 규칙은 쇼핑몰 설정의 배지 목록에 있는 배지만
  if (input.autoRule?.type === "badge") {
    const value = input.autoRule.value;
    if (!(await getSettings()).badges.some((b) => b.id === value)) throw badRequest("배지를 다시 골라 주세요. 쇼핑몰 설정의 배지 목록에 없는 배지입니다.");
  }
  const updated = await db
    .update(categories)
    .set({
      ...(input.name !== undefined ? { name: input.name.trim() } : {}),
      ...(input.visible !== undefined ? { visible: input.visible } : {}),
      ...(input.autoRule !== undefined ? { autoRule: input.autoRule } : {}),
      ...(input.accent !== undefined ? { accent: input.accent } : {}),
    })
    .where(eq(categories.id, id))
    .returning({ id: categories.id });
  if (!updated.length) throw notFound("분류");
  invalidateCatalog();
}

/** 같은 단계 안에서 한 칸 위/아래로. 순서를 0,1,2… 로 다시 매긴다 */
export async function moveCategory(id: string, direction: "up" | "down") {
  await db.transaction(async (tx) => {
    const [cur] = await tx.select().from(categories).where(eq(categories.id, id));
    if (!cur) throw notFound("분류");
    const siblings = await tx
      .select({ id: categories.id })
      .from(categories)
      .where(cur.parentId ? eq(categories.parentId, cur.parentId) : isNull(categories.parentId))
      .orderBy(asc(categories.sort), asc(categories.name));
    const ids = siblings.map((s) => s.id);
    const i = ids.indexOf(id);
    const j = direction === "up" ? i - 1 : i + 1;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    for (const [sort, cid] of ids.entries()) await tx.update(categories).set({ sort }).where(eq(categories.id, cid));
  });
  invalidateCatalog();
}

/**
 * 다른 대분류 아래로 옮기거나(parentId) 대분류로 뺀다(null). 주소(id)는 그대로 두고, 새 자리의 맨 뒤로 간다.
 * 2단계까지이므로 하위 분류가 있는 대분류는 다른 분류 아래로 넣을 수 없다.
 */
export async function setCategoryParent(id: string, parentId: string | null) {
  await db.transaction(async (tx) => {
    const [cur] = await tx.select().from(categories).where(eq(categories.id, id));
    if (!cur) throw notFound("분류");
    if (cur.parentId === parentId) return;
    if (parentId) {
      if (parentId === id) throw badRequest("자기 자신 아래로는 옮길 수 없습니다.");
      const [parent] = await tx.select().from(categories).where(eq(categories.id, parentId));
      if (!parent) throw notFound("상위 분류");
      if (parent.parentId) throw badRequest("분류는 2단계(대분류 > 소분류)까지 만들 수 있습니다. 대분류 아래로만 옮길 수 있습니다.");
      const [kids] = await tx.select({ n: count() }).from(categories).where(eq(categories.parentId, id));
      if (kids.n > 0) throw conflict("HAS_CHILDREN", "하위 분류가 있는 대분류는 다른 분류 아래로 옮길 수 없습니다. 하위 분류를 먼저 옮기세요.");
    }
    const [{ last }] = await tx
      .select({ last: max(categories.sort) })
      .from(categories)
      .where(parentId ? eq(categories.parentId, parentId) : isNull(categories.parentId));
    await tx.update(categories).set({ parentId, sort: (last ?? -1) + 1 }).where(eq(categories.id, id));
  });
  invalidateCatalog();
}

/** 상품이나 하위 분류가 있으면 지울 수 없다 (숨김을 쓰도록 안내) */
export async function deleteCategory(id: string) {
  const [[children], [items], [trashed], [sections]] = await Promise.all([
    db.select({ n: count() }).from(categories).where(eq(categories.parentId, id)),
    db.select({ n: count() }).from(products).where(and(eq(products.categoryId, id), isNull(products.deletedAt))),
    db.select({ n: count() }).from(products).where(and(eq(products.categoryId, id), isNotNull(products.deletedAt))),
    db.select({ n: count() }).from(homeSections).where(and(eq(homeSections.source, "category"), eq(homeSections.sourceValue, id))),
  ]);
  if (children.n > 0) throw conflict("HAS_CHILDREN", "하위 분류가 있어 지울 수 없습니다. 하위 분류를 먼저 지우거나 옮기세요.");
  if (items.n > 0) throw conflict("HAS_PRODUCTS", `상품 ${items.n}개가 이 분류에 있습니다. 상품의 분류를 바꾸거나, 지우는 대신 '숨김'을 쓰세요.`);
  if (trashed.n > 0) throw conflict("HAS_TRASHED_PRODUCTS", `휴지통에 이 분류의 상품 ${trashed.n}개가 남아 있습니다. 휴지통에서 완전히 삭제하거나 복구해 분류를 바꾼 뒤 지워 주세요.`);
  if (sections.n > 0) throw conflict("USED_IN_HOME", "메인 진열에서 이 분류를 쓰고 있습니다. 메인 진열을 먼저 바꾸세요.");
  const deleted = await db.delete(categories).where(eq(categories.id, id)).returning({ id: categories.id });
  if (!deleted.length) throw notFound("분류");
  invalidateCatalog();
}

/** 분류와 그 하위 분류 id 목록 (상품 조회용 서브쿼리) */
export const categoryAndChildren = (id: string) =>
  or(
    inArray(products.categoryId, sql`(select ${categories.id} from ${categories} where ${categories.id} = ${id} or ${categories.parentId} = ${id})`),
    inArray(
      products.id,
      sql`(select pc.product_id from product_categories pc join ${categories} c on c.id = pc.category_id where c.id = ${id} or c.parent_id = ${id})`,
    ),
  )!;
