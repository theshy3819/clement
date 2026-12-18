// 출고 묶음: 주문상품을 운송장별로 묶는다.
// 상품이 따로 나간 주문은 묶음이 여러 개다. 관리자·고객 주문 상세와 배송 메일이 같이 쓴다.
import type { ItemStatus } from "@/lib/shop-types";
import { trackUrlFor } from "./settings";

type ItemLike = {
  id: number;
  productName: string;
  optionName: string;
  quantity: number;
  status: string;
  carrier: string | null;
  trackingNo: string | null;
  shippedAt: Date | null;
};
type OrderLike = { carrier: string | null; trackingNo: string | null; shippedAt: Date | null };

export type ShipmentGroup = {
  carrier: string;
  trackingNo: string;
  trackUrl: string | null;
  shippedAt: Date | null;
  /** 이 묶음의 상품이 모두 배송완료인가 */
  delivered: boolean;
  /** "상품명 (옵션) 2개" */
  items: string[];
  itemIds: number[];
};

const SENT: ItemStatus[] = ["shipped", "delivered"];
const WAIT: ItemStatus[] = ["paid", "preparing"];

export const itemLabel = (i: { productName: string; optionName: string; quantity: number }) =>
  `${i.productName}${i.optionName && i.optionName !== i.productName ? ` (${i.optionName})` : ""} ${i.quantity}개`;

/**
 * 운송장별 출고 묶음 (먼저 나간 순서)과, 아직 안 나간 상품이 남았는지.
 * 상품에 운송장이 없는 예전 주문은 주문의 운송장 하나로 보여 준다.
 */
export function shipmentsOf(order: OrderLike, items: ItemLike[]) {
  const groups = new Map<string, ShipmentGroup>();
  const sent = items.filter((i) => i.trackingNo && SENT.includes(i.status as ItemStatus));
  sent.sort((a, b) => (a.shippedAt?.getTime() ?? 0) - (b.shippedAt?.getTime() ?? 0) || a.id - b.id);
  for (const i of sent) {
    const key = `${i.carrier ?? ""}|${i.trackingNo}`;
    let g = groups.get(key);
    if (!g) {
      g = { carrier: i.carrier ?? "", trackingNo: i.trackingNo!, trackUrl: trackUrlFor(i.carrier, i.trackingNo), shippedAt: i.shippedAt, delivered: true, items: [], itemIds: [] };
      groups.set(key, g);
    }
    if (i.status !== "delivered") g.delivered = false;
    g.items.push(itemLabel(i));
    g.itemIds.push(i.id);
  }
  let shipments: ShipmentGroup[] = [...groups.values()];
  if (!shipments.length && order.carrier && order.trackingNo) {
    shipments = [
      { carrier: order.carrier, trackingNo: order.trackingNo, trackUrl: trackUrlFor(order.carrier, order.trackingNo), shippedAt: order.shippedAt, delivered: false, items: [], itemIds: [] },
    ];
  }
  const anySent = items.some((i) => SENT.includes(i.status as ItemStatus));
  const anyWait = items.some((i) => WAIT.includes(i.status as ItemStatus));
  /** 일부만 나간 주문 */
  const partial = anySent && anyWait;
  return { shipments, partial };
}
