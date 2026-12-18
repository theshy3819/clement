// 메타 픽셀(브라우저)과 전환 API(서버)가 같이 쓰는 값.
// 두 쪽이 같은 이벤트 이름 + 같은 event_id 로 보내야 메타가 한 번으로 센다 (48시간 안).

import { ADMIN_MARK_COOKIE } from "@/lib/app-keys";

export type MetaItem = { id: string | number; quantity: number; item_price?: number };

/** 브라우저가 서버로 넘겨 전환 API 로도 보내는 이벤트. Purchase 는 서버가 결제 확정 때 직접 보낸다 */
export const RELAY_EVENTS = ["PageView", "ViewContent", "AddToCart", "InitiateCheckout"] as const;
export type RelayEvent = (typeof RELAY_EVENTS)[number];

/** 구매 이벤트 ID. 주문 완료 화면의 픽셀과 서버가 같은 값을 쓴다 */
/**
 * 관리자로 로그인한 브라우저 표시 쿠키 (값은 의미 없고, 있는지만 본다. 스크립트가 읽을 수 있다).
 * 이 쿠키가 있으면 픽셀을 켜지 않는다. 운영자의 조회·테스트 주문이 광고 학습에 섞이지 않게. 이름은 lib/app-keys.ts
 */
export { ADMIN_MARK_COOKIE };

/**
 * 주소에 비밀값이 실리는 화면 (비밀번호 재설정 링크의 토큰). 픽셀은 화면 주소를 통째로 메타에 보내므로
 * 여기서는 픽셀을 켜지도, 이벤트를 서버로 넘기지도 않는다.
 */
const PIXEL_OFF_PATHS = ["/login/reset"];
export const pixelOffPath = (pathname: string) => PIXEL_OFF_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));

export const purchaseEventId = (orderNo: string) => `purchase-${orderNo}`;

/** 상품 묶음을 메타 형식으로. content_ids 는 상품 번호 (카탈로그를 붙일 때 같은 번호를 쓴다) */
export function metaContents(items: MetaItem[], value: number) {
  const byId = new Map<string, MetaItem>();
  for (const it of items) {
    const id = String(it.id);
    const prev = byId.get(id);
    byId.set(id, prev ? { ...prev, quantity: prev.quantity + it.quantity } : { ...it, id });
  }
  const contents = [...byId.values()];
  return {
    content_type: "product",
    content_ids: contents.map((c) => c.id),
    contents,
    num_items: contents.reduce((s, c) => s + c.quantity, 0),
    value,
    currency: "KRW",
  };
}
