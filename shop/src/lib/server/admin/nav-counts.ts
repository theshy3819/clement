// 왼쪽 메뉴의 주문 메뉴 옆에 붙는 처리 대기 건수. 화면마다 불리므로 쿼리 한 번으로 센다.
// 기준은 주문 목록 탭(admin/orders.ts tabWhere)과 같다: 입금 전 = pending_payment, 배송 준비중 = paid·preparing.
import { sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

const { orders } = schema;

export type NavCounts = { wait: number; ready: number; issue: number; /** 처리 대기 중인 고객 취소·반품·교환 신청 */ claims?: number };

export async function navOrderCounts(): Promise<NavCounts> {
  const [row] = await db
    .select({
      wait: sql<number>`count(*) filter (where ${orders.status} = 'pending_payment')::int`,
      ready: sql<number>`count(*) filter (where ${orders.status} in ('paid', 'preparing'))::int`,
      // 환불 필요(재고 없음)·결제 확인 필요: 사람이 처리해야 끝나는 주문
      issue: sql<number>`count(*) filter (where ${orders.refundNeeded} or ${orders.payIssue} is not null)::int`,
      claims: sql<number>`(select count(*)::int from claims where claims.status = 'requested')`,
    })
    .from(orders);
  return { wait: row?.wait ?? 0, ready: row?.ready ?? 0, issue: row?.issue ?? 0, claims: row?.claims ?? 0 };
}

/** 메뉴 주소 → 건수 (0 은 넣지 않는다) */
export function navBadges(c: NavCounts): Record<string, number> {
  const out: Record<string, number> = {};
  if (c.wait > 0) out["/admin/orders/wait"] = c.wait;
  if (c.ready > 0) out["/admin/orders/ready"] = c.ready;
  if (c.issue > 0) out["/admin/orders/cancel"] = c.issue;
  if ((c.claims ?? 0) > 0) out["/admin/claims"] = c.claims!;
  return out;
}
