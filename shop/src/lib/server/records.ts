import { db, schema, type Tx } from "@/lib/db";
import type { OrderStatus } from "@/lib/shop-types";

const { orderStatusHistory } = schema;

export type Actor = { type: "customer" | "system" } | { type: "admin"; adminId: number };

/** 주문 상태 이력 한 줄. 상태를 바꾸는 트랜잭션 안에서 호출한다. */
export async function recordStatus(
  tx: Tx | typeof db,
  rows: { orderId: number; from: OrderStatus | null }[],
  to: OrderStatus,
  actor: Actor,
  note?: string,
) {
  if (!rows.length) return;
  await tx.insert(orderStatusHistory).values(
    rows.map((r) => ({
      orderId: r.orderId,
      fromStatus: r.from,
      toStatus: to,
      actor: actor.type,
      adminId: actor.type === "admin" ? actor.adminId : null,
      note: note ?? null,
    })),
  );
}
