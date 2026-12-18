import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { db, schema, type Db, type Tx } from "@/lib/db";
import { badRequest, conflict, notFound } from "./errors";
import type { CartLine, CartView } from "@/lib/shop-types";
import { MAX_QTY_PER_ITEM } from "./pricing";
import { getShippingPolicy, type ShippingPolicy } from "./settings";
import { getCustomer } from "./customer/auth";
import { displayGradeOf } from "./grades";
import { availableSql } from "./stock";
import { sellingPrice, variantUnitPrice } from "@/lib/price-rules";
import { getBenefitRules } from "./benefits";
import { productThumbUrl } from "./product-thumb";
import { COOKIES } from "@/lib/app-keys";
import { maxQtyOf, qtyLimitIssue } from "@/lib/qty-rules";
import { lineShippingExtra, shippingParts } from "@/lib/shipping-calc";

export type { CartLine, CartView };

const { carts, cartItems, productVariants, products } = schema;

export const CART_COOKIE = COOKIES.cart;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 쿠키의 장바구니 id. 없거나 DB 에 없거나, 지금 로그인한 회원의 것이 아닌 회원 장바구니면 null. */
export async function readCartId(): Promise<string | null> {
  // 쿠키만 읽고 바로 DB 로 가면 미리 그리기 단계에서 DB 를 건드린다. 요청 시점에만 실행되게 한다 (getCustomer 와 같은 규칙)
  await connection();
  const id = (await cookies()).get(CART_COOKIE)?.value;
  if (!id || !UUID_RE.test(id)) return null;
  const [row] = await db.select({ id: carts.id, customerId: carts.customerId }).from(carts).where(eq(carts.id, id));
  if (!row) return null;
  // 회원 장바구니는 그 회원이 로그인해 있을 때만 (세션이 끝난 공용 PC 에서 앞 사람 장바구니가 보이지 않게)
  if (row.customerId != null && (await getCustomer())?.id !== row.customerId) return null;
  return row.id;
}

async function setCartCookie(id: string) {
  (await cookies()).set(CART_COOKIE, id, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
}

/** 장바구니가 없으면 만들고 httpOnly 쿠키로 심는다 (Route Handler 에서만 호출). 로그인 중이면 회원 장바구니로 만든다. */
export async function ensureCartId(): Promise<string> {
  const existing = await readCartId();
  if (existing) return existing;
  const customer = await getCustomer();
  if (customer) {
    const [mine] = await db.select({ id: carts.id }).from(carts).where(eq(carts.customerId, customer.id));
    if (mine) {
      await setCartCookie(mine.id);
      return mine.id;
    }
  }
  const [row] = await db
    .insert(carts)
    .values({ customerId: customer?.id ?? null })
    .onConflictDoNothing()
    .returning({ id: carts.id });
  const id = row?.id ?? (await db.select({ id: carts.id }).from(carts).where(eq(carts.customerId, customer!.id)))[0].id;
  await setCartCookie(id);
  return id;
}

/**
 * 로그인(가입·비밀번호 변경 포함) 직후: 지금 브라우저의 비회원 장바구니를 회원 장바구니로 합친다.
 * 회원 장바구니가 없으면 비회원 장바구니를 그대로 회원 것으로 바꾼다. 같은 옵션은 수량을 더한다(최대 수량까지).
 */
export async function adoptCartOnLogin(customerId: number) {
  const jar = await cookies();
  const raw = jar.get(CART_COOKIE)?.value;
  const [guest] = raw && UUID_RE.test(raw) ? await db.select().from(carts).where(and(eq(carts.id, raw), isNull(carts.customerId))) : [];
  const [mine] = await db.select({ id: carts.id }).from(carts).where(eq(carts.customerId, customerId));
  if (!guest) {
    if (mine) await setCartCookie(mine.id);
    else if (raw) jar.delete(CART_COOKIE); // 다른 회원의 장바구니 쿠키
    return;
  }
  if (!mine) {
    await db.update(carts).set({ customerId, updatedAt: new Date() }).where(eq(carts.id, guest.id));
    return;
  }
  await db.transaction(async (tx) => {
    await tx.execute(sql`
      INSERT INTO cart_items (cart_id, variant_id, quantity)
      SELECT ${mine.id}, variant_id, quantity FROM cart_items WHERE cart_id = ${guest.id}
      ON CONFLICT (cart_id, variant_id) DO UPDATE SET quantity = LEAST(cart_items.quantity + EXCLUDED.quantity, ${MAX_QTY_PER_ITEM})`);
    await tx.delete(carts).where(eq(carts.id, guest.id));
    await tx.update(carts).set({ updatedAt: new Date() }).where(eq(carts.id, mine.id));
  });
  await setCartCookie(mine.id);
}

/** 로그아웃·탈퇴: 이 브라우저에서 장바구니 쿠키를 지운다 (회원 장바구니는 다음 로그인 때 다시 찾는다) */
export async function forgetCartCookie() {
  (await cookies()).delete(CART_COOKIE);
}

/** 장바구니 줄 + 현재 가격/재고. 주문 생성 시에는 트랜잭션(tx)으로 읽는다. */
export async function loadCartLines(cartId: string, conn: Db | Tx = db): Promise<CartLine[]> {
  const rows = await conn
    .select({
      itemId: cartItems.id,
      quantity: cartItems.quantity,
      variantId: productVariants.id,
      kind: productVariants.kind,
      optionName: productVariants.optionName,
      // 가용재고 (창고재고 − 다른 주문이 잡은 수량)
      stock: availableSql(),
      priceDelta: productVariants.priceDelta,
      variantActive: productVariants.active,
      productId: products.id,
      productName: products.name,
      price: products.price,
      salePrice: products.salePrice,
      saleType: products.saleType,
      saleValue: products.saleValue,
      saleStart: products.saleStart,
      saleEnd: products.saleEnd,
      status: products.status,
      tone: products.tone,
      imageUrl: productThumbUrl,
      minQty: products.minQty,
      maxQty: products.maxQty,
      couponExcluded: products.couponExcluded,
      priceInquiry: products.priceInquiry,
      shippingType: products.shippingType,
      shippingExtra: products.shippingExtra,
    })
    .from(cartItems)
    .innerJoin(productVariants, eq(productVariants.id, cartItems.variantId))
    .innerJoin(products, eq(products.id, productVariants.productId))
    .where(eq(cartItems.cartId, cartId))
    .orderBy(asc(products.id), asc(productVariants.kind), asc(cartItems.id));

  const now = Date.now();
  // 주문 금액도 화면과 같은 판매가 (고객 혜택 포함)
  const rules = await getBenefitRules();
  // 추가옵션은 같은 상품의 본상품(선택옵션)이 장바구니에 있어야 살 수 있다 (장바구니는 상품 단위로 묶인다)
  const withMain = new Set(rows.filter((r) => r.kind === "option").map((r) => r.productId));
  // 수량 제한은 상품 단위: 같은 상품의 선택옵션 수량을 모두 더해 따진다 (추가옵션 수량은 세지 않는다)
  const mainQty = new Map<number, number>();
  for (const r of rows) if (r.kind === "option") mainQty.set(r.productId, (mainQty.get(r.productId) ?? 0) + r.quantity);
  return rows.map((r) => {
    const kind = r.kind === "supply" ? "supply" : "option";
    const sold = sellingPrice({ ...r, id: r.productId }, rules, now);
    const selling = sold.price;
    const unitPrice = variantUnitPrice(kind, r.price, selling, r.priceDelta);
    const needsMain = kind === "supply" && !withMain.has(r.productId);
    const limitIssue = r.priceInquiry ? "가격 문의 상품은 주문할 수 없습니다." : needsMain ? null : qtyLimitIssue(r, mainQty.get(r.productId) ?? 0);
    const shippingType = r.shippingType === "free" || r.shippingType === "extra" ? r.shippingType : "default";
    return {
      itemId: r.itemId,
      variantId: r.variantId,
      productId: r.productId,
      productName: r.productName,
      optionName: r.optionName,
      kind,
      needsMain,
      tone: r.tone,
      imageUrl: r.imageUrl,
      unitPrice,
      optionPrice: kind === "supply" ? 0 : unitPrice - selling,
      listUnitPrice: kind === "supply" ? r.priceDelta : r.price + r.priceDelta,
      quantity: r.quantity,
      lineTotal: unitPrice * r.quantity,
      stock: Math.max(0, Number(r.stock)),
      available: r.status === "active" && r.variantActive && Number(r.stock) >= r.quantity && !needsMain && !limitIssue,
      minQty: r.minQty,
      maxQty: maxQtyOf(r),
      ...(limitIssue ? { limitIssue } : {}),
      ...(r.couponExcluded ? { couponExcluded: true } : {}),
      shippingType,
      shippingExtra: lineShippingExtra(kind, shippingType, r.shippingExtra),
      // 고객 혜택가 상품(그 상품의 추가옵션 줄 포함)에는 회원 등급 할인을 걸지 않는다. 혜택가가 아니면 칸을 넣지 않는다
      ...(sold.benefit ? { benefitPriced: true } : {}),
    };
  });
}

export function summarize(id: string | null, lines: CartLine[], policy: ShippingPolicy): CartView {
  const ok = lines.filter((l) => l.available);
  const subtotal = ok.reduce((s, l) => s + l.lineTotal, 0);
  // 배송비 = 기본 배송비(무료배송 상품·무료배송 기준 반영) + 상품 개별 배송비 — lib/shipping-calc.ts
  const ship = shippingParts(policy, ok, subtotal);
  const shippingFee = ship.base + ship.extra;
  return {
    id,
    lines,
    subtotal,
    shippingFee,
    shippingBase: ship.base,
    shippingExtra: ship.extra,
    // 무료배송 상품만 담았으면 '더 담으면 무료배송' 안내를 하지 않는다
    freeShippingThreshold: policy.baseFee > 0 && !(ok.length > 0 && ok.every((l) => l.shippingType === "free")) ? policy.freeThreshold : 0,
    total: subtotal + shippingFee,
    orderable: lines.length > 0 && lines.every((l) => l.available),
  };
}

export async function getCart(): Promise<CartView> {
  const id = await readCartId();
  const [lines, policy] = await Promise.all([id ? loadCartLines(id) : Promise.resolve([]), getShippingPolicy()]);
  const view = summarize(id, lines, policy);
  // 등급가 표시용: 주문 생성(orders.ts)과 같이 '지금 로그인한 회원'의 등급을 본다. 금액은 건드리지 않는다
  const grade = lines.length ? await displayGradeOf((await getCustomer())?.id) : null;
  return grade ? { ...view, grade } : view;
}

async function assertVariantOrderable(variantId: number, quantity: number) {
  const [v] = await db
    .select({
      stock: availableSql(),
      active: productVariants.active,
      status: products.status,
      kind: productVariants.kind,
      productId: productVariants.productId,
      productName: products.name,
      minQty: products.minQty,
      maxQty: products.maxQty,
      priceInquiry: products.priceInquiry,
    })
    .from(productVariants)
    .innerJoin(products, eq(products.id, productVariants.productId))
    .where(eq(productVariants.id, variantId));
  if (!v || !v.active || v.status === "hidden") throw notFound("상품 옵션");
  if (v.priceInquiry) throw conflict("PRICE_INQUIRY", "가격 문의 상품은 장바구니에 담을 수 없습니다. 상품 문의로 물어봐 주세요.");
  if (v.status === "soldout" || v.stock <= 0) throw conflict("SOLD_OUT", "품절된 상품입니다.");
  if (quantity > v.stock) throw conflict("INSUFFICIENT_STOCK", `재고가 ${v.stock}개 남아 있습니다.`, { stock: v.stock });
  return v;
}

type QtyProduct = { productName: string; minQty: number; maxQty: number };

/** 상품의 한 번 주문 수량 제한 (최소·최대). total = 그 상품의 선택옵션 수량 합계 */
function assertQtyLimit(p: QtyProduct, total: number) {
  const issue = qtyLimitIssue(p, total);
  if (issue) throw conflict("QTY_LIMIT", `${p.productName}: ${issue}`, { minQty: p.minQty, maxQty: p.maxQty });
}

/**
 * 여러 옵션을 한 번에 담는다 (상품 화면에서 고른 선택옵션·추가옵션 목록). 같은 옵션이 이미 있으면 수량을 더한다.
 * 추가옵션은 같은 상품의 선택옵션이 장바구니에 이미 있거나 이번에 같이 담길 때만 담을 수 있다.
 */
export async function addItems(items: { variantId: number; quantity: number }[]) {
  const cartId = await ensureCartId();
  const merged = new Map<number, number>();
  for (const it of items) merged.set(it.variantId, (merged.get(it.variantId) ?? 0) + it.quantity);

  const current = await db
    .select({ variantId: cartItems.variantId, quantity: cartItems.quantity, kind: productVariants.kind, productId: productVariants.productId })
    .from(cartItems)
    .innerJoin(productVariants, eq(productVariants.id, cartItems.variantId))
    .where(eq(cartItems.cartId, cartId));
  const mainProducts = new Set(current.filter((c) => c.kind === "option").map((c) => c.productId));

  const checked: { variantId: number; quantity: number; kind: string; productId: number }[] = [];
  // 상품별 선택옵션 수량 합계 (지금 장바구니 + 이번에 담는 것). 수량 제한은 이 합계로 따진다
  const mainQty = new Map<number, number>();
  for (const c of current) if (c.kind === "option") mainQty.set(c.productId, (mainQty.get(c.productId) ?? 0) + c.quantity);
  const limits = new Map<number, QtyProduct>();
  for (const [variantId, quantity] of merged) {
    const next = (current.find((c) => c.variantId === variantId)?.quantity ?? 0) + quantity;
    if (next > MAX_QTY_PER_ITEM) throw badRequest(`한 옵션당 최대 ${MAX_QTY_PER_ITEM}개까지 담을 수 있습니다.`);
    const v = await assertVariantOrderable(variantId, next);
    checked.push({ variantId, quantity, kind: v.kind, productId: v.productId });
    if (v.kind === "option") {
      mainProducts.add(v.productId);
      mainQty.set(v.productId, (mainQty.get(v.productId) ?? 0) + quantity);
      limits.set(v.productId, v);
    }
  }
  for (const [productId, p] of limits) assertQtyLimit(p, mainQty.get(productId) ?? 0);
  if (checked.some((c) => c.kind === "supply" && !mainProducts.has(c.productId))) {
    throw badRequest("추가옵션은 상품 옵션을 먼저 선택해야 담을 수 있습니다.");
  }

  await db.transaction(async (tx) => {
    for (const c of checked) {
      await tx
        .insert(cartItems)
        .values({ cartId, variantId: c.variantId, quantity: c.quantity })
        .onConflictDoUpdate({
          target: [cartItems.cartId, cartItems.variantId],
          set: { quantity: sql`${cartItems.quantity} + ${c.quantity}` },
        });
    }
  });
  await touch(cartId);
}

/** 옵션 하나 담기 */
export const addItem = (variantId: number, quantity: number) => addItems([{ variantId, quantity }]);

export async function updateItem(itemId: number, quantity: number) {
  const cartId = await readCartId();
  if (!cartId) throw notFound("장바구니");
  const [item] = await db
    .select({ variantId: cartItems.variantId, quantity: cartItems.quantity })
    .from(cartItems)
    .where(and(eq(cartItems.id, itemId), eq(cartItems.cartId, cartId)));
  if (!item) throw notFound("장바구니 상품");
  const v = await assertVariantOrderable(item.variantId, quantity);
  if (v.kind === "option") {
    // 같은 상품의 다른 선택옵션 수량까지 더해 상품의 수량 제한을 따진다
    const [{ others }] = await db
      .select({ others: sql<number>`coalesce(sum(${cartItems.quantity}), 0)::int` })
      .from(cartItems)
      .innerJoin(productVariants, eq(productVariants.id, cartItems.variantId))
      .where(and(eq(cartItems.cartId, cartId), eq(productVariants.productId, v.productId), eq(productVariants.kind, "option"), sql`${cartItems.id} <> ${itemId}`));
    // 제한에서 더 벗어나는 변경만 막는다 (제한이 바뀌기 전에 담아 둔 수량은 한 개씩 고쳐 나갈 수 있게). 주문할 때는 정확히 맞아야 한다
    const issue = qtyLimitIssue(v, Number(others) + quantity);
    const worse = quantity < item.quantity ? Number(others) + quantity < v.minQty : quantity > item.quantity && v.maxQty > 0 && Number(others) + quantity > v.maxQty;
    if (issue && worse) throw conflict("QTY_LIMIT", `${v.productName}: ${issue}`, { minQty: v.minQty, maxQty: v.maxQty });
  }
  await db.update(cartItems).set({ quantity }).where(eq(cartItems.id, itemId));
  await touch(cartId);
}

export async function removeItem(itemId: number) {
  const cartId = await readCartId();
  if (!cartId) throw notFound("장바구니");
  const deleted = await db
    .delete(cartItems)
    .where(and(eq(cartItems.id, itemId), eq(cartItems.cartId, cartId)))
    .returning({ id: cartItems.id });
  if (!deleted.length) throw notFound("장바구니 상품");
  await dropOrphanSupplies(cartId);
  await touch(cartId);
}

/** 본상품(선택옵션)이 모두 빠진 상품의 추가옵션은 같이 뺀다 */
async function dropOrphanSupplies(cartId: string) {
  await db.execute(sql`
    DELETE FROM cart_items ci USING product_variants v
    WHERE ci.cart_id = ${cartId} AND v.id = ci.variant_id AND v.kind = 'supply'
      AND NOT EXISTS (
        SELECT 1 FROM cart_items m JOIN product_variants mv ON mv.id = m.variant_id
        WHERE m.cart_id = ${cartId} AND mv.kind = 'option' AND mv.product_id = v.product_id
      )`);
}

const touch = (cartId: string) => db.update(carts).set({ updatedAt: new Date() }).where(eq(carts.id, cartId));
