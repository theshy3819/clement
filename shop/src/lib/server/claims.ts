// 고객 취소·반품·교환 신청과 관리자 처리 대기열. 규칙·이름표는 lib/claims.ts
//
// 신청은 '요청과 답'만 담는다. 돈·재고·적립금 규칙은 새로 만들지 않고, 관리자가 주문 상세에서 손으로 하던 길을 그대로 부른다:
// - 취소 신청 승인 → order-flow.ts changeItemStatus 로 그 상품을 '취소' (재고·적립금·전체 취소·미수금이 손으로 할 때와 같다)
// - 반품 신청: 승인 = 회수 진행 (주문은 그대로), 완료 → changeItemStatus 로 '반품'
// - 교환 신청: 승인·완료 모두 표시만. 교환은 교환 처리 창(/admin/exchange/<주문번호>)에서 관리자가 접수한다
// - 신청 수량이 주문 수량보다 적으면 주문 상세의 '수량 변경'과 같은 길(상태는 그대로, 수량만 줄임)을 탄다
// 환불액·반품 배송비 칸은 고객에게 알려 주는 값일 뿐이고, 환불 자체는 주문 상세의 환불에서 한다.
// 신청이 열려 있어도 관리자는 주문 상세에서 상품 상태를 바꿀 수 있다. 이미 손으로 처리한 상품은 승인·완료 때 건너뛴다.
import { and, asc, count, desc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import {
  CLAIM_IMAGES_MAX,
  CLAIM_REASON_MAX,
  CLAIM_REASONS,
  CLAIM_TYPES,
  claimableTypes,
  claimTypeLabel,
  isClaimStatus,
  isClaimType,
  OPEN_CLAIM_STATUSES,
  type ClaimStatus,
  type ClaimType,
  type CustomerClaim,
  type OrderClaimView,
} from "@/lib/claims";
import { db, schema, type Tx } from "@/lib/db";
import { adminStatusLabel, type ItemStatus } from "@/lib/shop-types";
import { audit, type Admin } from "./admin/auth";
import { invalidateCatalog } from "./catalog";
import { badRequest, conflict, notFound } from "./errors";
import { queueClaimMail } from "./mail/claim-mails";
import { CANCEL_ITEM, changeItemStatus, lockOrder, WAITING_ITEM } from "./order-flow";
import { getSettings } from "./settings";
import { SHIPPED_STATUSES } from "./stock";
import { isUploadedImageUrl } from "./uploads";

const { claims, claimItems, orders, orderItems, adminUsers } = schema;
type Order = typeof orders.$inferSelect;
type Claim = typeof claims.$inferSelect;
type Conn = Tx | typeof db;

export const CLAIM_PAGE_SIZE = 30;

// ---------------------------------------------------------------- 입력 검사

export const claimCreateSchema = z.object({
  type: z.enum(CLAIM_TYPES, "신청 종류를 골라 주세요."),
  reasonCode: z.enum(CLAIM_REASONS, "신청 사유를 골라 주세요."),
  reason: z.string().trim().max(CLAIM_REASON_MAX, `내용은 ${CLAIM_REASON_MAX}자까지 적을 수 있습니다.`).default(""),
  /** 사진은 우리가 올린 파일만 (회원 사진 올리기) */
  images: z
    .array(z.string().max(500).refine(isUploadedImageUrl, "사진 주소가 올바르지 않습니다."))
    .max(CLAIM_IMAGES_MAX, `사진은 ${CLAIM_IMAGES_MAX}장까지 올릴 수 있습니다.`)
    .default([]),
  items: z
    .array(z.object({ orderItemId: z.coerce.number().int().positive(), quantity: z.coerce.number().int().min(1, "수량은 1 이상이어야 합니다.").max(1000) }))
    .min(1, "신청할 상품을 골라 주세요.")
    .max(100),
});
export type ClaimCreate = z.infer<typeof claimCreateSchema>;

export const claimWithdrawSchema = z.object({ action: z.literal("withdraw"), claimId: z.coerce.number().int().positive() });

const answer = z.string().trim().max(1000, "답변은 1000자까지 적을 수 있습니다.");
const money = z.coerce.number().int().min(0, "금액은 0 이상으로 입력하세요.").max(100_000_000).optional();
const adminMemo = z.string().trim().max(1000).optional();

/** 관리자 처리. 환불액·반품 배송비는 고객에게 알려 주는 값 (비우면 그대로 둔다) */
export const claimActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("approve"), answer: answer.default(""), refundAmount: money, returnFee: money, adminMemo }),
  z.object({ action: z.literal("reject"), answer: answer.min(1, "거절 사유를 입력하세요. 고객에게 그대로 보입니다."), adminMemo }),
  z.object({ action: z.literal("complete"), answer: answer.default(""), refundAmount: money, returnFee: money, adminMemo }),
]);
export type ClaimAction = z.infer<typeof claimActionSchema>;

// ---------------------------------------------------------------- 읽기

/**
 * 이 주문에서 진행 중(신청·승인)인 신청이 걸린 주문상품.
 * 승인된 취소는 뺀다: 승인하는 순간 상품은 이미 취소됐고 남은 일은 환불뿐이다.
 * 일부 수량만 취소한 상품은 같은 주문상품에 남은 수량이 있어, 여기서 막으면 환불이 끝날 때까지 남은 상품의 반품·교환을 신청하지 못한다
 */
async function openItemIds(conn: Conn, orderId: number) {
  const rows = await conn
    .select({ id: claimItems.orderItemId })
    .from(claimItems)
    .innerJoin(claims, eq(claims.id, claimItems.claimId))
    .where(
      and(
        eq(claims.orderId, orderId),
        inArray(claims.status, OPEN_CLAIM_STATUSES),
        sql`not (${claims.type} = 'cancel' and ${claims.status} = 'approved')`,
      ),
    );
  return new Set(rows.map((r) => r.id));
}

/** 신청에 담긴 상품 (신청 번호별) */
async function itemsOfClaims(conn: Conn, claimIds: number[]) {
  const out = new Map<number, { orderItemId: number; productName: string; optionName: string; quantity: number; orderQuantity: number; itemStatus: string; unitPrice: number }[]>();
  if (!claimIds.length) return out;
  const rows = await conn
    .select({
      claimId: claimItems.claimId,
      orderItemId: claimItems.orderItemId,
      quantity: claimItems.quantity,
      productName: orderItems.productName,
      optionName: orderItems.optionName,
      orderQuantity: orderItems.quantity,
      itemStatus: orderItems.status,
      unitPrice: orderItems.unitPrice,
    })
    .from(claimItems)
    .innerJoin(orderItems, eq(orderItems.id, claimItems.orderItemId))
    .where(inArray(claimItems.claimId, claimIds))
    .orderBy(asc(claimItems.orderItemId));
  for (const { claimId, ...r } of rows) out.set(claimId, [...(out.get(claimId) ?? []), r]);
  return out;
}

const toCustomerClaim = (c: Claim, items: { orderItemId: number; productName: string; optionName: string; quantity: number }[]): CustomerClaim => ({
  id: c.id,
  type: c.type as ClaimType,
  status: c.status as ClaimStatus,
  reasonCode: c.reasonCode,
  reason: c.reason,
  images: c.images,
  answer: c.answer,
  refundAmount: c.refundAmount,
  returnFee: c.returnFee,
  createdAt: c.createdAt.toISOString(),
  handledAt: c.handledAt?.toISOString() ?? null,
  items: items.map((i) => ({ orderItemId: i.orderItemId, productName: i.productName, optionName: i.optionName, quantity: i.quantity })),
});

/**
 * 주문 상세의 신청 영역: 지금 신청할 수 있는 상품과 이 주문의 신청 내역.
 * order 는 이미 본인 확인을 거친 주문이어야 한다 (findOwnOrder). viewerCustomerId: 로그인한 회원 (사진을 올릴 수 있는지)
 */
export async function orderClaimView(order: Order, viewerCustomerId: number | null): Promise<OrderClaimView> {
  const { claims: cfg } = await getSettings();
  const items = await db.select().from(orderItems).where(eq(orderItems.orderId, order.id)).orderBy(asc(orderItems.id));
  const open = await openItemIds(db, order.id);
  const list = await db.select().from(claims).where(eq(claims.orderId, order.id)).orderBy(desc(claims.createdAt), desc(claims.id));
  const byClaim = await itemsOfClaims(
    db,
    list.map((c) => c.id),
  );
  const now = new Date();
  return {
    enabled: cfg.enabled,
    returnDays: cfg.returnDays,
    canUpload: viewerCustomerId != null,
    items: cfg.enabled
      ? items
          .filter((i) => !open.has(i.id))
          .map((i) => ({ id: i.id, productName: i.productName, optionName: i.optionName, quantity: i.quantity, types: claimableTypes(order, i, cfg.returnDays, now) }))
          .filter((i) => i.types.length > 0)
      : [],
    claims: list.map((c) => toCustomerClaim(c, byClaim.get(c.id) ?? [])),
  };
}

/** 회원 본인의 신청 내역 (최근 순, 최근 100건) */
export async function listCustomerClaims(customerId: number) {
  const rows = await db
    .select({ c: claims, orderNo: orders.orderNo })
    .from(claims)
    .innerJoin(orders, eq(orders.id, claims.orderId))
    // 주문도 본인 것인지 함께 본다 (신청의 회원 번호만 믿지 않는다)
    .where(and(eq(claims.customerId, customerId), eq(orders.customerId, customerId)))
    .orderBy(desc(claims.createdAt), desc(claims.id))
    .limit(100);
  const byClaim = await itemsOfClaims(
    db,
    rows.map((r) => r.c.id),
  );
  return rows.map((r) => ({ ...toCustomerClaim(r.c, byClaim.get(r.c.id) ?? []), orderNo: r.orderNo }));
}

// ---------------------------------------------------------------- 고객: 신청·철회

const notClaimable = (type: ClaimType, returnDays: number) =>
  type === "cancel"
    ? "이미 출고됐거나 취소된 상품은 취소 신청을 할 수 없습니다. 받은 뒤 반품으로 신청해 주세요."
    : `${claimTypeLabel[type]} 신청은 배송된 상품만, 배송 완료 후 ${returnDays}일 안에 할 수 있습니다.`;

/**
 * 신청 접수. order 는 이미 본인 확인을 거친 주문이어야 한다 (findOwnOrder).
 * viewerCustomerId: 로그인한 회원. 사진은 회원만 올릴 수 있어(사진 올리기 API) 비회원 신청에는 붙이지 못한다
 */
export async function createClaim(order: Pick<Order, "id">, viewerCustomerId: number | null, input: ClaimCreate) {
  // 설정은 트랜잭션 밖에서 읽는다
  const { claims: cfg } = await getSettings();
  if (!cfg.enabled) throw conflict("CLAIMS_OFF", "취소·교환·반품은 고객센터로 문의해 주세요.");
  if (input.images.length && viewerCustomerId == null) throw badRequest("사진은 로그인한 회원만 붙일 수 있습니다.");
  if (new Set(input.items.map((i) => i.orderItemId)).size !== input.items.length) throw badRequest("같은 상품을 두 번 골랐습니다.");
  if (input.type === "exchange" && !input.reason) throw badRequest("바꿔 받을 옵션(색상·사이즈 등)을 내용에 적어 주세요.");
  if (input.reasonCode === "other" && !input.reason) throw badRequest("사유를 내용에 적어 주세요.");

  return db.transaction(async (tx) => {
    // 주문을 잠가 같은 상품의 신청이 동시에 두 건 들어오지 않게 한다
    const o = await lockOrder(tx, { id: order.id });
    const items = await tx.select().from(orderItems).where(eq(orderItems.orderId, o.id));
    const open = await openItemIds(tx, o.id);
    const now = new Date();
    for (const line of input.items) {
      const it = items.find((i) => i.id === line.orderItemId);
      if (!it) throw badRequest("이 주문의 상품이 아닙니다.");
      const name = it.productName + (it.optionName ? `(${it.optionName})` : "");
      if (open.has(it.id)) throw conflict("CLAIM_OPEN", `이미 진행 중인 신청이 있는 상품입니다: ${name}`);
      if (!claimableTypes(o, it, cfg.returnDays, now).includes(input.type)) throw conflict("NOT_CLAIMABLE", notClaimable(input.type, cfg.returnDays));
      if (line.quantity > it.quantity) throw badRequest(`신청 수량이 주문 수량(${it.quantity}개)보다 많습니다: ${name}`);
    }
    const [c] = await tx
      .insert(claims)
      .values({ orderId: o.id, customerId: o.customerId, type: input.type, reasonCode: input.reasonCode, reason: input.reason, images: input.images })
      .returning({ id: claims.id });
    await tx.insert(claimItems).values(input.items.map((i) => ({ claimId: c.id, orderItemId: i.orderItemId, quantity: i.quantity })));
    return c.id;
  });
}

/** 고객 철회: 아직 '신청' 상태일 때만. 승인된 뒤에는 고객센터로 */
export async function withdrawClaim(order: Pick<Order, "id">, claimId: number) {
  const done = await db
    .update(claims)
    .set({ status: "withdrawn", updatedAt: new Date() })
    .where(and(eq(claims.id, claimId), eq(claims.orderId, order.id), eq(claims.status, "requested")))
    .returning({ id: claims.id });
  if (done.length) return;
  const [c] = await db
    .select({ id: claims.id })
    .from(claims)
    .where(and(eq(claims.id, claimId), eq(claims.orderId, order.id)));
  if (!c) throw notFound("신청");
  throw conflict("CLAIM_HANDLED", "이미 처리 중이거나 끝난 신청은 철회할 수 없습니다. 고객센터로 문의해 주세요.");
}

// ---------------------------------------------------------------- 관리자: 목록

export type ClaimListOpts = { status?: string; type?: string; id?: number; page?: number };

export async function listAdminClaims(opts: ClaimListOpts) {
  const where: SQL[] = [];
  if (isClaimStatus(opts.status)) where.push(eq(claims.status, opts.status));
  if (isClaimType(opts.type)) where.push(eq(claims.type, opts.type));
  if (opts.id && Number.isInteger(opts.id) && opts.id > 0) where.push(eq(claims.id, opts.id));
  const cond = where.length ? and(...where) : undefined;
  const page = Math.max(1, opts.page ?? 1);
  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        c: claims,
        orderNo: orders.orderNo,
        orderStatus: orders.status,
        ordererName: orders.ordererName,
        ordererPhone: orders.ordererPhone,
        misu: orders.misu,
        handlerName: adminUsers.name,
      })
      .from(claims)
      .innerJoin(orders, eq(orders.id, claims.orderId))
      .leftJoin(adminUsers, eq(adminUsers.id, claims.handledBy))
      .where(cond)
      // 처리할 신청이 먼저 (신청 → 승인 → 끝난 것). 기다리는 신청은 오래된 것부터, 끝난 것은 최근 것부터
      .orderBy(
        sql`case ${claims.status} when 'requested' then 0 when 'approved' then 1 else 2 end`,
        sql`case when ${claims.status} in ('requested', 'approved') then ${claims.createdAt} end asc`,
        desc(claims.createdAt),
        desc(claims.id),
      )
      .limit(CLAIM_PAGE_SIZE)
      .offset((page - 1) * CLAIM_PAGE_SIZE),
    db.select({ total: count() }).from(claims).where(cond),
  ]);
  const byClaim = await itemsOfClaims(
    db,
    rows.map((r) => r.c.id),
  );
  return {
    rows: rows.map(({ c, ...r }) => ({ ...c, type: c.type as ClaimType, status: c.status as ClaimStatus, ...r, items: byClaim.get(c.id) ?? [] })),
    total,
    page,
    pages: Math.max(1, Math.ceil(total / CLAIM_PAGE_SIZE)),
  };
}
export type AdminClaimRow = Awaited<ReturnType<typeof listAdminClaims>>["rows"][number];

/** 처리 대기(신청) 건수 — 대시보드 */
export async function pendingClaimCount() {
  const [r] = await db.select({ n: count() }).from(claims).where(eq(claims.status, "requested"));
  return r.n;
}

/** 이 주문의 진행 중인 신청 (주문 상세 위쪽 알림) */
export async function openClaimsOfOrder(orderId: number) {
  const rows = await db
    .select({ id: claims.id, type: claims.type, status: claims.status, createdAt: claims.createdAt })
    .from(claims)
    .where(and(eq(claims.orderId, orderId), inArray(claims.status, OPEN_CLAIM_STATUSES)))
    .orderBy(asc(claims.createdAt));
  return rows.map((r) => ({ ...r, type: r.type as ClaimType, status: r.status as ClaimStatus }));
}

// ---------------------------------------------------------------- 관리자: 처리

const lineName = (i: { productName: string; optionName: string }) => i.productName + (i.optionName ? `(${i.optionName})` : "");

/**
 * 신청한 상품을 주문 상세의 상품 상태 변경과 같은 길(changeItemStatus)로 취소·반품 처리한다.
 * - 이미 취소·반품·품절이거나 교환된 상품(관리자가 손으로 처리)은 건너뛴다
 * - 그 밖에 신청 때와 다른 상태가 된 상품이 있으면 멈춘다 (예: 취소 신청 뒤 출고됨)
 * 바꾼 주문상품 번호를 돌려준다
 */
async function applyToItems(tx: Tx, order: Order, lines: { orderItemId: number; quantity: number }[], to: "cancelled" | "returned", from: readonly string[], admin: Admin) {
  const actor = { type: "admin" as const, adminId: admin.id };
  const items = await tx
    .select()
    .from(orderItems)
    .where(
      and(
        eq(orderItems.orderId, order.id),
        inArray(
          orderItems.id,
          lines.map((l) => l.orderItemId),
        ),
      ),
    );
  const todo = items.filter((i) => !CANCEL_ITEM.includes(i.status as ItemStatus) && i.exchangeRole !== "old");
  const blocked = todo.filter((i) => !from.includes(i.status));
  if (blocked.length) {
    throw conflict(
      "CLAIM_ITEM_CHANGED",
      `상품 상태가 신청 때와 달라졌습니다 (${blocked.map((i) => `${lineName(i)}: ${adminStatusLabel[i.status as ItemStatus] ?? i.status}`).join(", ")}). 주문 상세에서 확인한 뒤 거절하거나 직접 처리해 주세요.`,
    );
  }
  const qtyOf = (id: number) => lines.find((l) => l.orderItemId === id)?.quantity ?? 0;
  const full = todo.filter((i) => qtyOf(i.id) >= i.quantity);
  const part = todo.filter((i) => qtyOf(i.id) < i.quantity);
  let o = order;
  // 일부 수량만 신청한 상품: 주문 상세의 '수량 변경'과 같다 (상태는 그대로 두고 수량만 줄인다)
  for (const i of part) {
    if (to === "cancelled" && i.status !== o.status) {
      throw conflict("CLAIM_PARTIAL_MANUAL", `${lineName(i)}: 주문 상태와 상품 상태가 달라 수량을 자동으로 줄일 수 없습니다. 주문 상세에서 수량을 직접 바꿔 주세요.`);
    }
    o = await changeItemStatus(tx, o, { itemIds: [i.id], to: i.status as ItemStatus, quantities: { [i.id]: i.quantity - qtyOf(i.id) } }, actor);
  }
  if (full.length) o = await changeItemStatus(tx, o, { itemIds: full.map((i) => i.id), to }, actor);
  return { order: o, changed: [...part, ...full].map((i) => ({ id: i.id, quantity: qtyOf(i.id), whole: qtyOf(i.id) >= i.quantity })) };
}

const NEXT: Record<ClaimAction["action"], { from: ClaimStatus[]; to: ClaimStatus; word: string }> = {
  approve: { from: ["requested"], to: "approved", word: "승인" },
  reject: { from: ["requested", "approved"], to: "rejected", word: "거절" },
  complete: { from: ["approved"], to: "completed", word: "완료 처리" },
};

/**
 * 관리자 처리: 승인 · 거절(답 필수) · 완료.
 * 돌려주는 값의 misu: 처리 뒤 주문 미수금 (음수면 돌려줄 돈 — 환불은 주문 상세에서)
 */
export async function handleClaim(admin: Admin, claimId: number, input: ClaimAction) {
  const step = NEXT[input.action];
  const result = await db.transaction(async (tx) => {
    const [found] = await tx.select({ orderId: claims.orderId }).from(claims).where(eq(claims.id, claimId));
    if (!found) throw notFound("신청");
    // 주문 → 신청 순서로 잠근다 (고객 신청·주문 상세 처리와 같은 순서)
    let order = await lockOrder(tx, { id: found.orderId });
    const [claim] = await tx.select().from(claims).where(eq(claims.id, claimId)).for("update");
    const type = claim.type as ClaimType;
    const status = claim.status as ClaimStatus;
    if (!step.from.includes(status)) {
      throw conflict(
        "CLAIM_STATE",
        status === "withdrawn"
          ? "고객이 철회한 신청입니다."
          : input.action === "complete" && status === "requested"
            ? "먼저 승인한 뒤 완료 처리하세요."
            : `지금 상태에서는 ${step.word}할 수 없습니다. 새로고침 후 다시 확인해 주세요.`,
      );
    }
    // 승인된 취소 신청은 이미 상품을 취소했다. 되돌리려면 주문 상세의 취소 철회·상품 상태 변경으로
    if (input.action === "reject" && type === "cancel" && status === "approved") {
      throw conflict("CLAIM_STATE", "이미 승인해 상품을 취소한 신청입니다. 되돌리려면 주문 상세에서 처리한 뒤 완료 처리하세요.");
    }
    const lines = await tx.select({ orderItemId: claimItems.orderItemId, quantity: claimItems.quantity }).from(claimItems).where(eq(claimItems.claimId, claimId));
    let changed: { id: number; quantity: number; whole: boolean }[] = [];
    let itemsTo: "cancelled" | "returned" | null = null;
    if (input.action === "approve" && type === "cancel") itemsTo = "cancelled";
    if (input.action === "complete" && type === "return") itemsTo = "returned";
    if (itemsTo) {
      const r = await applyToItems(tx, order, lines, itemsTo, itemsTo === "cancelled" ? WAITING_ITEM : SHIPPED_STATUSES, admin);
      order = r.order;
      changed = r.changed;
    }
    await tx
      .update(claims)
      .set({
        status: step.to,
        // 답을 비워 보내면 앞서 적은 답을 그대로 둔다
        ...(input.answer ? { answer: input.answer } : {}),
        ...("refundAmount" in input && input.refundAmount != null ? { refundAmount: input.refundAmount } : {}),
        ...("returnFee" in input && input.returnFee != null ? { returnFee: input.returnFee } : {}),
        ...(input.adminMemo != null ? { adminMemo: input.adminMemo } : {}),
        handledBy: admin.id,
        handledAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(claims.id, claimId));
    return { orderNo: order.orderNo, misu: order.misu, type, changed, itemsTo };
  });
  if (result.changed.length) {
    invalidateCatalog();
    // 주문 상세의 작업 기록에도 남긴다 (손으로 바꿨을 때와 같은 이름)
    await audit(admin.id, "order.items", `order:${result.orderNo}`, { claimId, to: result.itemsTo, items: result.changed });
  }
  await audit(admin.id, `claim.${input.action}`, `claim:${claimId}`, {
    orderNo: result.orderNo,
    type: result.type,
    ...("refundAmount" in input ? { refundAmount: input.refundAmount, returnFee: input.returnFee } : {}),
    ...(input.action === "reject" ? { answer: input.answer } : {}),
  });
  queueClaimMail(input.action === "approve" ? "claim_approved" : input.action === "reject" ? "claim_rejected" : "claim_completed", claimId);
  return { orderNo: result.orderNo, misu: result.misu, status: step.to };
}
