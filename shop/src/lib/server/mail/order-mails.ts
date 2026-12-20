// 주문 안내 메일 (주문자 이메일이 있을 때만).
// 문자·알림톡이 아직 없어 접수(무통장 입금 안내 / 카드 결제 완료)와 배송 시작을 메일로 보낸다.
// 상품이 따로 나가는 주문(부분 출고)은 출고할 때마다 그때 나간 상품과 운송장만 안내한다.
// 보낼 때 주문을 다시 읽어 상태를 확인하므로, 취소된 트랜잭션 때문에 잘못 나가지 않는다.
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { shipmentsOf } from "../shipments";
import { button, esc, kst, layout, plain, rows, won } from "./layout";
import { queueMail, sendMail, siteUrl } from "./send";

const { orders, orderItems } = schema;
type Order = typeof orders.$inferSelect;

export type OrderMailKind = "bank_pending" | "order_received" | "shipped";

/** 이 메일을 지금 보내도 되는 주문 상태인가 */
const stillTrue: Record<OrderMailKind, (o: Order) => boolean> = {
  bank_pending: (o) => o.paymentMethod === "bank" && o.status === "pending_payment",
  order_received: (o) => o.paidAt != null && o.status !== "cancelled",
  shipped: (o) => o.status === "shipped" || o.status === "delivered",
};

/** 회원 주문은 마이페이지, 비회원은 주문조회 화면 */
const orderLink = (o: Order) => (o.customerId ? `${siteUrl()}/mypage/orders/${encodeURIComponent(o.orderNo)}` : `${siteUrl()}/orders/lookup`);

/**
 * 메일 내용. 보낼 수 없으면(이메일 없음, 그 사이 상태가 바뀜) null.
 * shippedIds: 배송 시작 메일에서 이번에 나간 상품 (상품이 따로 나가는 주문). 없으면 주문 전체
 */
export async function buildOrderMail(kind: OrderMailKind, orderId: number, shippedIds?: number[]) {
  const [o] = await db.select().from(orders).where(eq(orders.id, orderId));
  if (!o?.ordererEmail || o.ordererEmail.endsWith("@invalid")) return null;
  const alive = (await db.select().from(orderItems).where(eq(orderItems.orderId, o.id)).orderBy(orderItems.id)).filter((i) => !["cancelled", "soldout"].includes(i.status) && i.exchangeRole !== "old");
  // 이번에 나간 상품만 (지금도 배송·완료 상태인 것)
  const now = kind === "shipped" && shippedIds?.length ? alive.filter((i) => shippedIds.includes(i.id) && ["shipped", "delivered"].includes(i.status)) : null;
  if (now ? !now.length : !stillTrue[kind](o)) return null;
  /** 주문의 일부만 안내하는 메일인가 */
  const part = now != null && now.length < alive.length;
  const items = part ? now! : alive;
  /** 이번 출고 뒤에도 아직 안 나간 상품이 있는가 */
  const left = part && alive.some((i) => ["paid", "preparing"].includes(i.status));
  const sent = kind === "shipped" ? shipmentsOf(o, items).shipments : [];
  const itemRows = items
    .map(
      (i) =>
        `<tr><td style="padding:6px 0;border-bottom:1px solid #eee">${esc(i.productName)}${i.optionName ? `<br><span style="color:#888;font-size:13px">${esc(i.optionName)} · ${i.quantity}개</span>` : ` <span style="color:#888;font-size:13px">· ${i.quantity}개</span>`}</td><td align="right" style="padding:6px 0;border-bottom:1px solid #eee;white-space:nowrap">${won(i.lineTotal)}</td></tr>`,
    )
    .join("");
  // 일부 상품만 안내할 때는 주문 전체 결제 금액을 붙이지 않는다
  const totalRow = part ? "" : `<tr><td style="padding:10px 0 0;font-weight:700">결제 금액</td><td align="right" style="padding:10px 0 0;font-weight:700">${won(o.total)}</td></tr>`;
  const itemTable = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;margin:16px 0">${itemRows}${totalRow}</table>`;
  const itemText = items.map((i) => `- ${i.productName}${i.optionName ? ` (${i.optionName})` : ""} ${i.quantity}개 ${won(i.lineTotal)}`);
  const link = orderLink(o);
  const linkLabel = o.customerId ? "주문 상세 보기" : "비회원 주문조회";
  const hello = `${esc(o.ordererName)}님, `;
  const account = ((o.bankAccount ?? {}) as { account?: string }).account ?? "";

  const content = {
    bank_pending: () => ({
      subject: `[입금 안내] 주문번호 ${o.orderNo}`,
      title: "주문이 접수되었습니다. 입금해 주세요",
      intro: `${hello}아래 계좌로 입금해 주시면 확인 후 배송을 준비합니다. 기한까지 입금이 없으면 주문은 자동 취소됩니다.`,
      textIntro: `${o.ordererName}님, 주문이 접수되었습니다. 아래 계좌로 입금해 주세요.`,
      info: [
        ["주문번호", o.orderNo],
        ["입금 계좌", account],
        ["입금 금액", won(o.misu > 0 ? o.misu : o.total)],
        ["입금자명", o.depositorName || o.ordererName],
        ["입금 기한", kst(o.expiresAt)],
      ] as [string, string][],
    }),
    order_received: () => ({
      subject: `[주문 완료] 주문번호 ${o.orderNo}`,
      title: "주문이 완료되었습니다",
      intro: `${hello}주문해 주셔서 감사합니다. 상품을 준비해 출고되면 다시 알려 드릴게요.`,
      textIntro: `${o.ordererName}님, 주문이 완료되었습니다.`,
      info: [
        ["주문번호", o.orderNo],
        ["주문일시", kst(o.createdAt)],
        ["결제 완료", o.paidAt ? kst(o.paidAt) : "-"],
      ] as [string, string][],
    }),
    shipped: () => ({
      subject: `[배송 시작] 주문번호 ${o.orderNo}`,
      title: left ? "상품 일부가 먼저 출고되었습니다" : part ? "남은 상품이 출고되었습니다" : "상품이 출고되었습니다",
      intro: left
        ? `${hello}주문하신 상품 중 아래 상품이 먼저 출고되었습니다. 남은 상품은 출고되면 다시 알려 드릴게요.`
        : part
          ? `${hello}주문하신 상품 중 남은 상품이 출고되었습니다.`
          : `${hello}주문하신 상품이 출고되었습니다.`,
      textIntro: left ? `${o.ordererName}님, 상품 일부가 먼저 출고되었습니다.` : part ? `${o.ordererName}님, 남은 상품이 출고되었습니다.` : `${o.ordererName}님, 상품이 출고되었습니다.`,
      info: [
        ["주문번호", o.orderNo],
        ...(sent.length === 1
          ? ([
              ["택배사", sent[0].carrier],
              ["송장번호", sent[0].trackingNo],
            ] as [string, string][])
          : sent.map((g, n) => [`송장 ${n + 1}`, `${g.carrier} ${g.trackingNo} — ${g.items.join(", ")}`] as [string, string])),
        ["받는 분", `${o.recipientName} · ${o.address1} ${o.address2}`.trim()],
      ] as [string, string][],
    }),
  }[kind]();

  const html = await layout(content.title, `<p style="margin:0 0 16px">${content.intro}</p>${rows(content.info)}${itemTable}<p style="margin:24px 0 0">${button(link, linkLabel)}</p>`);
  const text = plain([content.textIntro, "", ...content.info.map(([k, v]) => `${k}: ${v}`), "", ...itemText, ...(part ? [] : [`결제 금액: ${won(o.total)}`]), "", `${linkLabel}: ${link}`]);
  return { to: o.ordererEmail, subject: content.subject, html, text, orderId: o.id };
}

/** 응답 뒤에 주문 메일을 보낸다 (트랜잭션 안에서 불러도 된다: 보낼 때 상태를 다시 본다) */
export function queueOrderMail(kind: OrderMailKind, orderId: number, shippedIds?: number[]) {
  queueMail(async () => {
    const m = await buildOrderMail(kind, orderId, shippedIds);
    if (m) await sendMail({ kind, ...m });
  });
}
