// 취소·반품·교환 신청 처리 안내 메일 (주문자 이메일이 있을 때만): 승인 · 거절 · 완료.
// 보낼 때 신청을 다시 읽어 상태를 확인하므로, 취소된 트랜잭션 때문에 잘못 나가지 않는다.
import { eq } from "drizzle-orm";
import { claimReasonText, claimTypeLabel, type ClaimType } from "@/lib/claims";
import { db, schema } from "@/lib/db";
import { button, esc, layout, plain, rows, won } from "./layout";
import { queueMail, sendMail, siteUrl } from "./send";

const { claims, claimItems, orders, orderItems } = schema;

export type ClaimMailKind = "claim_approved" | "claim_rejected" | "claim_completed";

/** 이 메일이 알리는 신청 상태 */
const STATUS_OF: Record<ClaimMailKind, string> = { claim_approved: "approved", claim_rejected: "rejected", claim_completed: "completed" };

/** 메일 내용. 보낼 수 없으면(이메일 없음, 그 사이 상태가 바뀜) null */
export async function buildClaimMail(kind: ClaimMailKind, claimId: number) {
  const [row] = await db.select({ c: claims, o: orders }).from(claims).innerJoin(orders, eq(orders.id, claims.orderId)).where(eq(claims.id, claimId));
  if (!row || row.c.status !== STATUS_OF[kind]) return null;
  const { c, o } = row;
  if (!o.ordererEmail || o.ordererEmail.endsWith("@invalid")) return null;
  const items = await db
    .select({ productName: orderItems.productName, optionName: orderItems.optionName, quantity: claimItems.quantity })
    .from(claimItems)
    .innerJoin(orderItems, eq(orderItems.id, claimItems.orderItemId))
    .where(eq(claimItems.claimId, c.id))
    .orderBy(claimItems.orderItemId);
  const type = c.type as ClaimType;
  const what = `${claimTypeLabel[type]} 신청`;
  const content = {
    claim_approved: {
      tag: `${claimTypeLabel[type]} 승인`,
      title: `${what}이 승인되었습니다`,
      intro:
        type === "cancel"
          ? "신청하신 상품을 취소했습니다. 결제하신 금액은 확인 후 환불해 드립니다."
          : type === "return"
            ? "반품 신청을 승인했습니다. 상품을 회수해 확인한 뒤 환불해 드립니다."
            : "교환 신청을 승인했습니다. 상품을 회수해 확인한 뒤 교환 상품을 보내 드립니다.",
    },
    claim_rejected: {
      tag: `${claimTypeLabel[type]} 신청 안내`,
      title: `${what}을 처리해 드리지 못했습니다`,
      intro: "신청하신 내용을 확인했지만 아래 사유로 처리해 드리지 못했습니다. 궁금한 점은 고객센터로 문의해 주세요.",
    },
    claim_completed: {
      tag: `${claimTypeLabel[type]} 완료`,
      title: `${claimTypeLabel[type]} 처리가 완료되었습니다`,
      intro: type === "exchange" ? "신청하신 교환 처리를 마쳤습니다." : `신청하신 ${claimTypeLabel[type]} 처리를 마쳤습니다. 환불은 결제수단에 따라 며칠 걸릴 수 있습니다.`,
    },
  }[kind];
  const info: [string, string][] = [
    ["주문번호", o.orderNo],
    ["신청 사유", claimReasonText(c.reasonCode)],
    ...(c.refundAmount > 0 ? ([["환불 금액", won(c.refundAmount)]] as [string, string][]) : []),
    ...(c.returnFee > 0 ? ([[type === "exchange" ? "교환 배송비" : "반품 배송비", won(c.returnFee)]] as [string, string][]) : []),
  ];
  const itemText = items.map((i) => `- ${i.productName}${i.optionName ? ` (${i.optionName})` : ""} ${i.quantity}개`);
  const itemHtml = `<ul style="margin:16px 0;padding:0 0 0 18px;font-size:14px">${items.map((i) => `<li style="margin:2px 0">${esc(i.productName)}${i.optionName ? ` <span style="color:#888">(${esc(i.optionName)})</span>` : ""} · ${i.quantity}개</li>`).join("")}</ul>`;
  const answerHtml = c.answer ? `<div style="margin:0 0 20px;padding:14px 16px;background:#f7f7f8;border-radius:8px;white-space:pre-line">${esc(c.answer)}</div>` : "";
  // 회원 주문은 마이페이지, 비회원은 주문조회 화면
  const link = o.customerId ? `${siteUrl()}/mypage/orders/${encodeURIComponent(o.orderNo)}` : `${siteUrl()}/orders/lookup`;
  const linkLabel = o.customerId ? "주문 상세 보기" : "비회원 주문조회";
  const html = await layout(content.title, `<p style="margin:0 0 16px">${esc(o.ordererName)}님, ${content.intro}</p>${rows(info)}${itemHtml}${answerHtml}<p style="margin:24px 0 0">${button(link, linkLabel)}</p>`);
  const text = plain([`${o.ordererName}님, ${content.intro}`, "", ...info.map(([k, v]) => `${k}: ${v}`), "", ...itemText, c.answer ? "" : null, c.answer || null, "", `${linkLabel}: ${link}`]);
  return { to: o.ordererEmail, subject: `[${content.tag}] 주문번호 ${o.orderNo}`, html, text, orderId: o.id };
}

/** 응답 뒤에 신청 처리 메일을 보낸다 */
export function queueClaimMail(kind: ClaimMailKind, claimId: number) {
  queueMail(async () => {
    const m = await buildClaimMail(kind, claimId);
    if (m) await sendMail({ kind, ...m });
  });
}
