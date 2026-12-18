// 구매(Purchase) 전환을 서버에서 보낸다. 돈이 들어온 주문만 센다 (입금 전에 취소·만료된 주문은 세지 않는다).
// - 카드: 결제가 확인돼 입금 처리될 때 (고객이 결제창에서 돌아올 때, cron, 관리자 입금 처리). 주문 완료 화면의 픽셀도 같은 event_id 로 보낸다
// - 무통장: 관리자가 입금 처리할 때 서버만 보낸다 (픽셀은 보내지 않는다. 입금 확인이 며칠 뒤면 48시간 중복 제거 창을 벗어나 두 번 세어진다)
// 메타는 이미 받은 전환을 되돌릴 수 없어, 결제된 뒤 취소(환불)된 주문은 빠지지 않는다.
// 보낼 때 주문을 다시 읽어 상태를 확인하므로, 취소된 트랜잭션 때문에 잘못 나가지 않는다.
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { metaContents, purchaseEventId } from "@/lib/meta-events";
import { siteUrl } from "./mail/send";
import { buildEvent, queueCapi, sendEvents, trackingOf, type MetaServerEvent } from "./meta-capi";

const { orders, orderItems } = schema;
type Order = typeof orders.$inferSelect;
type Item = Pick<typeof orderItems.$inferSelect, "productId" | "quantity" | "unitPrice">;

/** 구매로 세는 주문: 입금(결제)이 끝났고 취소되지 않은 주문 */
export const purchased = (o: Pick<Order, "status">) => o.status !== "pending_payment" && o.status !== "cancelled" && o.status !== "expired";

/** 주문 → Purchase 이벤트 본문. 금액·상품은 주문 완료 화면의 픽셀과 같은 값 */
export function purchaseEvent(o: Order, items: Item[], time = new Date()): MetaServerEvent {
  const tracking = trackingOf(o.tracking);
  if (!tracking.url) {
    try {
      tracking.url = `${siteUrl()}/order/complete`;
    } catch {
      // 사이트 주소를 모르면 뺀다
    }
  }
  return buildEvent({
    name: "Purchase",
    eventId: purchaseEventId(o.orderNo),
    time,
    tracking,
    person: { email: o.ordererEmail, phone: o.ordererPhone, externalId: o.customerId },
    custom: {
      ...metaContents(
        items.map((i) => ({ id: i.productId, quantity: i.quantity, item_price: i.unitPrice })),
        o.total,
      ),
      order_id: o.orderNo,
    },
  });
}

/** 응답 뒤에 구매 전환을 보낸다 (트랜잭션 안에서 불러도 된다). 토큰이 없으면 아무 일도 하지 않는다 */
export function queuePurchaseEvent(orderId: number) {
  queueCapi(async () => {
    const [o] = await db.select().from(orders).where(eq(orders.id, orderId));
    // 관리자 브라우저에서 만든 주문(테스트 주문)은 세지 않는다
    if (!o || !purchased(o) || trackingOf(o.tracking).skip) return;
    const items = await db.select().from(orderItems).where(eq(orderItems.orderId, o.id)).orderBy(orderItems.id);
    await sendEvents([purchaseEvent(o, items)]);
  });
}
