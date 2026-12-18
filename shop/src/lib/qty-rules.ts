// 상품의 한 번 주문 수량 제한 (서버·화면 공용, 부수효과 없음).
// 제한은 상품 단위다: 같은 상품의 선택옵션 수량을 모두 더해 따진다 (추가옵션 수량은 세지 않는다).
// 서버는 장바구니 담기·수량 변경·주문 생성에서 다시 확인한다 (lib/server/cart.ts, orders.ts).

export type QtyLimit = { minQty: number; maxQty: number };

/** 최대 수량. 0 = 제한 없음 */
export const maxQtyOf = (p: Pick<QtyLimit, "maxQty">) => (p.maxQty > 0 ? p.maxQty : 0);

/** 수량 합계가 제한을 벗어난 이유 (고객에게 보이는 문구). 맞으면 null */
export function qtyLimitIssue(p: QtyLimit, total: number): string | null {
  if (total < p.minQty) return `${p.minQty}개부터 살 수 있습니다.`;
  if (p.maxQty > 0 && total > p.maxQty) return `한 번에 최대 ${p.maxQty}개까지 살 수 있습니다.`;
  return null;
}

/** 상품 화면의 수량 안내 한 줄 (예: "최소 2개부터 · 한 번에 최대 5개"). 제한이 없으면 null */
export function qtyHint(p: QtyLimit): string | null {
  const parts = [p.minQty > 1 ? `최소 ${p.minQty}개부터` : "", p.maxQty > 0 ? `한 번에 최대 ${p.maxQty}개` : ""].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}
