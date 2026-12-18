// 재입고 알림 (이메일).
// - 품절인 선택옵션에만 신청할 수 있다. 같은 옵션·같은 이메일은 한 줄 (restock_alerts_uq).
// - 그 옵션을 다시 살 수 있게 되면 (판매중 · 가용재고 있음 또는 재고 사용안함) 메일을 한 번 보내고 notified_at 을 찍는다.
//   알린 뒤 다시 품절되면 다시 신청할 수 있고, 그때 notified_at 을 비운다.
// - 보내는 때: 자동 처리(크론)마다, 그리고 관리자가 재고·상품을 고친 직후 (queueRestockAlerts).
//   주문 취소·반품으로 재고가 돌아온 경우는 크론이 챙긴다.
// - 비회원 신청은 알린 뒤 GUEST_KEEP_DAYS 일이 지나면 지운다 (이메일을 알림에만 쓴다는 안내를 지키려고).
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { sellingPrice, variantUnitPrice } from "@/lib/price-rules";
import { getBenefitRules } from "./benefits";
import { badRequest, notFound } from "./errors";
import { button, esc, layout, plain, rows, won } from "./mail/layout";
import { mailConfigured, queueMail, sendMail, siteUrl } from "./mail/send";
import { limit } from "./rate-limit";
import { availableSql } from "./stock";

const { restockAlerts, productVariants, products, mailLogs } = schema;

/** 한 이메일이 걸어 둘 수 있는 대기 중인 알림 수 */
export const RESTOCK_MAX_ACTIVE = 50;
/** 한 번에 보내는 알림 수 (나머지는 다음 실행 때) */
export const RESTOCK_BATCH = 100;
/** 비회원 신청을 알린 뒤 지우기까지의 날수 */
export const GUEST_KEEP_DAYS = 7;
/** 알리지 못한 비회원 신청을 지우기까지의 날수 (이메일을 끝없이 들고 있지 않게) */
export const GUEST_PENDING_DAYS = 365;
/** 같은 주소로 이만큼 발송에 실패하면 (FAIL_WINDOW_DAYS 일 안) 그 알림은 그만 보낸다 */
const MAX_FAILS = 3;
const FAIL_WINDOW_DAYS = 7;
/** 연달아 이만큼 실패하면 발송 서비스 문제로 보고 이번 실행을 멈춘다 */
const STOP_AFTER_FAILS = 3;

const emailSchema = z.string().trim().toLowerCase().max(254).email("이메일 주소를 확인해 주세요.");

/** 이메일을 다듬는다 (소문자). 형식이 틀리면 400 */
export function restockContact(raw: string | null | undefined) {
  const r = emailSchema.safeParse(raw ?? "");
  if (!r.success) throw badRequest("이메일 주소를 확인해 주세요.");
  return r.data;
}

type Who = { id: number; email: string } | null;

/** 쇼핑몰에 보이는 상품인가 (판매중·품절, 휴지통 아님) */
const visibleProduct = and(inArray(products.status, ["active", "soldout"]), isNull(products.deletedAt));
/** 지금 살 수 있는 옵션인가 */
const purchasable = and(eq(productVariants.active, true), eq(products.status, "active"), isNull(products.deletedAt), sql`${availableSql()} > 0`);

/**
 * 알림 신청. 회원은 이메일을 따로 적지 않으면 계정 이메일로, 비회원은 적은 이메일로 받는다.
 * 비회원은 ip 로 횟수를 제한한다. 이미 신청했으면 그대로 두고, 알린 적이 있는 신청이면 다시 대기로 돌린다.
 */
export async function subscribeRestock(input: { variantId: number; customer: Who; email?: string | null; ip?: string }) {
  const { customer } = input;
  if (!customer) await limit(`restock:${input.ip ?? "unknown"}`, 10, 10 * 60_000, "알림 신청을 너무 자주 했습니다. 잠시 후 다시 시도해 주세요.");
  // 회원은 계정 이메일로만 받는다 (이메일 없는 계정만 적은 주소로). 남의 주소로 알림을 걸지 못하게
  const raw = customer?.email || input.email?.trim();
  if (!raw) throw badRequest("알림을 받을 이메일을 입력해 주세요.");
  const contact = restockContact(raw);

  const [v] = await db
    .select({ id: productVariants.id, status: products.status, available: availableSql() })
    .from(productVariants)
    .innerJoin(products, eq(products.id, productVariants.productId))
    .where(and(eq(productVariants.id, input.variantId), eq(productVariants.active, true), eq(productVariants.kind, "option"), visibleProduct));
  if (!v) throw notFound("상품");
  if (v.status !== "soldout" && Number(v.available) > 0) throw badRequest("지금 구매할 수 있는 상품입니다.");

  const [existing] = await db
    .select({ id: restockAlerts.id, notifiedAt: restockAlerts.notifiedAt })
    .from(restockAlerts)
    .where(and(eq(restockAlerts.variantId, input.variantId), eq(restockAlerts.contact, contact)));
  if (!existing || existing.notifiedAt) {
    const [{ n }] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(restockAlerts)
      .where(and(eq(restockAlerts.contact, contact), isNull(restockAlerts.notifiedAt)));
    if (n >= RESTOCK_MAX_ACTIVE) throw badRequest(`재입고 알림은 ${RESTOCK_MAX_ACTIVE}개까지 신청할 수 있습니다. 필요 없는 알림을 취소한 뒤 다시 신청해 주세요.`);
  }
  await db
    .insert(restockAlerts)
    .values({ variantId: input.variantId, customerId: customer?.id ?? null, contact })
    .onConflictDoUpdate({
      target: [restockAlerts.variantId, restockAlerts.contact],
      set: {
        // 알린 적이 있으면 다시 대기로 (신청한 때도 새로)
        createdAt: sql`case when ${restockAlerts.notifiedAt} is null then ${restockAlerts.createdAt} else now() end`,
        notifiedAt: null,
        // 비회원으로 걸어 둔 신청을 회원이 다시 신청하면 그 회원 것으로 붙인다
        customerId: sql`coalesce(excluded.customer_id, ${restockAlerts.customerId})`,
      },
    });
  return { contact };
}

/**
 * 알림 취소. 회원은 자기 신청(번호 또는 옵션), 비회원은 옵션 + 신청한 이메일로 지운다.
 * 지운 줄 수를 돌려준다 (없어도 오류가 아니다)
 */
export async function unsubscribeRestock(input: { customer: Who; id?: number; variantId?: number; email?: string | null; ip?: string }) {
  const { customer } = input;
  if (customer) {
    const mine = customer.email ? or(eq(restockAlerts.customerId, customer.id), eq(restockAlerts.contact, customer.email.toLowerCase())) : eq(restockAlerts.customerId, customer.id);
    const target = input.id ? eq(restockAlerts.id, input.id) : input.variantId ? eq(restockAlerts.variantId, input.variantId) : null;
    if (!target) throw badRequest("취소할 알림을 골라 주세요.");
    return (await db.delete(restockAlerts).where(and(target, mine)).returning({ id: restockAlerts.id })).length;
  }
  await limit(`restock:${input.ip ?? "unknown"}`, 10, 10 * 60_000, "요청을 너무 자주 했습니다. 잠시 후 다시 시도해 주세요.");
  if (!input.variantId) throw badRequest("취소할 알림을 골라 주세요.");
  const contact = restockContact(input.email);
  // 비회원은 비회원으로 건 신청만 지울 수 있다 (남의 회원 신청을 이메일만 알고 지우지 못하게)
  return (
    await db
      .delete(restockAlerts)
      .where(and(eq(restockAlerts.variantId, input.variantId), eq(restockAlerts.contact, contact), isNull(restockAlerts.customerId)))
      .returning({ id: restockAlerts.id })
  ).length;
}

/** 회원이 이 상품에 걸어 둔 (아직 알리지 않은) 알림의 옵션 번호들 */
export async function restockVariantIds(customerId: number, productId: number) {
  const found = await db
    .select({ variantId: restockAlerts.variantId })
    .from(restockAlerts)
    .innerJoin(productVariants, eq(productVariants.id, restockAlerts.variantId))
    .where(and(eq(restockAlerts.customerId, customerId), isNull(restockAlerts.notifiedAt), eq(productVariants.productId, productId)));
  return found.map((r) => r.variantId);
}

export type RestockAlertRow = {
  id: number;
  variantId: number;
  productId: number;
  productName: string;
  optionName: string;
  imageUrl: string | null;
  contact: string;
  createdAt: Date;
  /** 상품이 내려갔거나 옵션이 없어져 더는 알릴 수 없는 신청 */
  gone: boolean;
};

/** 회원의 대기 중인 알림 (최근 신청 순) */
export async function listRestockAlerts(customerId: number): Promise<RestockAlertRow[]> {
  const found = await db
    .select({
      id: restockAlerts.id,
      variantId: restockAlerts.variantId,
      productId: products.id,
      productName: products.name,
      optionName: productVariants.optionName,
      hasOptions: sql<boolean>`cardinality(${products.optionSubjects}) > 0`,
      imageUrl: products.imageUrl,
      contact: restockAlerts.contact,
      createdAt: restockAlerts.createdAt,
      gone: sql<boolean>`not (${productVariants.active} and ${products.status} in ('active','soldout') and ${products.deletedAt} is null)`,
    })
    .from(restockAlerts)
    .innerJoin(productVariants, eq(productVariants.id, restockAlerts.variantId))
    .innerJoin(products, eq(products.id, productVariants.productId))
    .where(and(eq(restockAlerts.customerId, customerId), isNull(restockAlerts.notifiedAt)))
    .orderBy(desc(restockAlerts.createdAt), desc(restockAlerts.id))
    .limit(RESTOCK_MAX_ACTIVE * 2);
  return found.map(({ hasOptions, ...r }) => ({ ...r, optionName: hasOptions ? r.optionName : "", gone: !!r.gone }));
}

/** 옵션별 대기 중인 알림 수 (관리자 재고 화면) */
export async function restockWaitingCounts(variantIds: number[]) {
  if (!variantIds.length) return new Map<number, number>();
  const found = await db
    .select({ variantId: restockAlerts.variantId, n: sql<number>`count(*)::int` })
    .from(restockAlerts)
    .where(and(inArray(restockAlerts.variantId, variantIds), isNull(restockAlerts.notifiedAt)))
    .groupBy(restockAlerts.variantId);
  return new Map(found.map((r) => [r.variantId, r.n]));
}

const absolute = (url: string) => (/^https?:\/\//.test(url) ? url : `${siteUrl()}${url.startsWith("/") ? "" : "/"}${url}`);

/** 알림 메일 내용 */
async function buildRestockMail(a: { productId: number; productName: string; optionName: string; price: number; imageUrl: string | null }) {
  const link = `${siteUrl()}/product/${a.productId}`;
  const info: [string, string][] = [["상품", a.productName], ...(a.optionName ? ([["옵션", a.optionName]] as [string, string][]) : []), ["판매가", won(a.price)]];
  const image = a.imageUrl
    ? `<p style="margin:0 0 16px"><a href="${esc(link)}"><img src="${esc(absolute(a.imageUrl))}" alt="${esc(a.productName)}" width="160" style="display:block;width:160px;max-width:100%;height:auto;border-radius:8px;border:1px solid #eee"></a></p>`
    : "";
  const html = await layout(
    "기다리시던 상품이 다시 들어왔습니다",
    `<p style="margin:0 0 16px">재입고 알림을 신청하신 상품을 지금 구매하실 수 있습니다. 수량이 많지 않을 수 있으니 서둘러 주세요.</p>${image}${rows(info)}<p style="margin:24px 0 0">${button(link, "상품 보러 가기")}</p><p style="margin:20px 0 0;font-size:12px;color:#888">이 메일은 재입고 알림을 신청하신 분께 한 번만 보냅니다.</p>`,
  );
  const text = plain(["재입고 알림을 신청하신 상품을 지금 구매하실 수 있습니다.", "", ...info.map(([k, v]) => `${k}: ${v}`), "", `상품 보러 가기: ${link}`]);
  return { subject: `[재입고 알림] ${a.productName}${a.optionName ? ` (${a.optionName})` : ""}`, html, text };
}

export type RestockSendResult = { sent: number; failed: number; gaveUp: number; note?: string };

/**
 * 다시 살 수 있게 된 옵션의 알림을 보낸다 (오래 기다린 순, 한 번에 max 건).
 * 한 건씩 notified_at 을 먼저 찍어 잡은 뒤 보내므로 크론과 관리자 저장 뒤 실행이 겹쳐도 두 번 나가지 않는다.
 * 발송에 실패한 건은 다시 대기로 돌려 다음 실행 때 다시 보낸다. 메일 하나가 실패해도 던지지 않는다.
 */
export async function sendRestockAlerts(opts: { max?: number } = {}): Promise<RestockSendResult> {
  const out: RestockSendResult = { sent: 0, failed: 0, gaveUp: 0 };
  // 발송 설정이 없는 운영 환경에서는 신청을 그대로 둔다 (설정한 뒤에 나가게)
  if (process.env.NODE_ENV === "production" && !mailConfigured()) return { ...out, note: "메일 발송 설정이 없어 보내지 않았습니다." };

  const due = await db
    .select({
      id: restockAlerts.id,
      contact: restockAlerts.contact,
      optionName: productVariants.optionName,
      priceDelta: productVariants.priceDelta,
      product: products,
    })
    .from(restockAlerts)
    .innerJoin(productVariants, eq(productVariants.id, restockAlerts.variantId))
    .innerJoin(products, eq(products.id, productVariants.productId))
    .where(and(isNull(restockAlerts.notifiedAt), purchasable))
    .orderBy(asc(restockAlerts.createdAt), asc(restockAlerts.id))
    .limit(Math.max(1, opts.max ?? RESTOCK_BATCH));
  if (!due.length) return out;

  // 같은 주소로 최근에 여러 번 실패했으면 그 알림은 그만 보낸다 (끝없이 다시 보내지 않게)
  const fails = new Map(
    (
      await db
        .select({ to: mailLogs.to, n: sql<number>`count(*)::int` })
        .from(mailLogs)
        .where(and(eq(mailLogs.kind, "restock"), eq(mailLogs.status, "failed"), gte(mailLogs.createdAt, new Date(Date.now() - FAIL_WINDOW_DAYS * 86_400_000)), inArray(mailLogs.to, [...new Set(due.map((d) => d.contact))])))
        .groupBy(mailLogs.to)
    ).map((r) => [r.to, r.n]),
  );
  const rules = await getBenefitRules();
  const now = Date.now();
  let streak = 0;

  for (const a of due) {
    if (streak >= STOP_AFTER_FAILS) break;
    // 이 알림을 내가 잡는다 (다른 실행이 먼저 잡았으면 건너뛴다)
    const claimed = await db
      .update(restockAlerts)
      .set({ notifiedAt: new Date() })
      .where(and(eq(restockAlerts.id, a.id), isNull(restockAlerts.notifiedAt)))
      .returning({ id: restockAlerts.id });
    if (!claimed.length) continue;
    if ((fails.get(a.contact) ?? 0) >= MAX_FAILS) {
      out.gaveUp++;
      continue;
    }
    let status = "failed";
    try {
      const p = a.product;
      const m = await buildRestockMail({
        productId: p.id,
        productName: p.name,
        optionName: p.optionSubjects.length ? a.optionName : "",
        price: variantUnitPrice("option", p.price, sellingPrice(p, rules, now).price, a.priceDelta),
        imageUrl: p.imageUrl,
      });
      status = await sendMail({ kind: "restock", to: a.contact, ...m });
    } catch (e) {
      console.error("[restock] 알림 메일 만들기 실패", e);
    }
    if (status === "sent") {
      out.sent++;
      streak = 0;
      continue;
    }
    // 못 보냈으면 다시 대기로
    out.failed++;
    streak++;
    await db
      .update(restockAlerts)
      .set({ notifiedAt: null })
      .where(eq(restockAlerts.id, a.id))
      .catch((e) => console.error("[restock] 알림 되돌리기 실패", e));
  }
  return out;
}

/** 관리자가 재고·상품을 고친 뒤: 응답을 보낸 다음 알림을 보낸다 (실패해도 저장에는 영향이 없다) */
export function queueRestockAlerts() {
  queueMail(() => sendRestockAlerts());
}

/** 비회원 신청 정리: 알린 지 GUEST_KEEP_DAYS 일이 지난 것, 그리고 GUEST_PENDING_DAYS 일 넘게 알리지 못한 것을 지운다 */
export async function pruneRestockAlerts(now = Date.now()) {
  const gone = await db
    .delete(restockAlerts)
    .where(
      and(
        isNull(restockAlerts.customerId),
        or(
          and(isNotNull(restockAlerts.notifiedAt), lt(restockAlerts.notifiedAt, new Date(now - GUEST_KEEP_DAYS * 86_400_000))),
          and(isNull(restockAlerts.notifiedAt), lt(restockAlerts.createdAt, new Date(now - GUEST_PENDING_DAYS * 86_400_000))),
        ),
      ),
    )
    .returning({ id: restockAlerts.id });
  return gone.length;
}
