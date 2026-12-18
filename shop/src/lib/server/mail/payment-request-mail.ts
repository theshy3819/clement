// 추가 결제 요청 안내 메일 (주문자 이메일이 있을 때만).
// 보낼 때 요청을 다시 읽어 아직 열려 있는지 확인하므로, 취소된 트랜잭션이나 바로 취소한 요청 때문에 잘못 나가지 않는다.
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { button, esc, layout, plain, rows, won } from "./layout";
import { queueMail, sendMail, siteUrl } from "./send";

const { paymentRequests, orders } = schema;

/** 메일 내용. 보낼 수 없으면(이메일 없음, 그 사이 닫힘) null */
export async function buildPaymentRequestMail(requestId: number) {
  const [row] = await db
    .select({ r: paymentRequests, o: orders })
    .from(paymentRequests)
    .innerJoin(orders, eq(orders.id, paymentRequests.orderId))
    .where(eq(paymentRequests.id, requestId));
  if (!row || row.r.status !== "open") return null;
  const { r, o } = row;
  if (!o.ordererEmail || o.ordererEmail.endsWith("@invalid")) return null;
  const link = `${siteUrl()}/order/extra/${r.token}`;
  const intro = "주문하신 상품에 추가로 결제하실 금액이 있어 안내드립니다. 아래 버튼을 눌러 결제해 주세요.";
  const info: [string, string][] = [
    ["주문번호", o.orderNo],
    ["추가 결제 금액", won(r.amount)],
  ];
  const messageHtml = r.message ? `<div style="margin:16px 0 0;padding:14px 16px;background:#f7f7f8;border-radius:8px;white-space:pre-line">${esc(r.message)}</div>` : "";
  const html = await layout(
    "추가 결제 안내",
    `<p style="margin:0 0 16px">${esc(o.ordererName)}님, ${intro}</p>${rows(info)}${messageHtml}<p style="margin:24px 0 0">${button(link, "추가 결제하기")}</p><p style="margin:20px 0 0;font-size:12px;color:#888">이 링크는 받으신 분만 쓰는 결제 주소입니다. 다른 사람에게 전달하지 마세요.</p>`,
  );
  const text = plain([`${o.ordererName}님, ${intro}`, "", ...info.map(([k, v]) => `${k}: ${v}`), r.message ? "" : null, r.message || null, "", `추가 결제하기: ${link}`]);
  return { to: o.ordererEmail, subject: `[추가 결제 안내] 주문번호 ${o.orderNo}`, html, text, orderId: o.id };
}

/** 응답 뒤에 추가 결제 요청 메일을 보낸다 */
export function queuePaymentRequestMail(requestId: number) {
  queueMail(async () => {
    const m = await buildPaymentRequestMail(requestId);
    if (m) await sendMail({ kind: "payment_request", ...m });
  });
}
