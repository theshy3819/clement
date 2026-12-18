// 메타(페이스북·인스타그램) 픽셀. 픽셀 ID(관리자 > 외부 서비스 연결, 없으면 NEXT_PUBLIC_META_PIXEL_ID)가 없으면 아무 일도 하지 않는다.
// 스크립트는 components/analytics/MetaPixel.tsx 가 쇼핑몰 화면에만 싣는다 (관리자 화면에는 없음).
// 같은 이벤트를 서버(/api/meta/events → 전환 API)로도 넘긴다. 양쪽에 같은 event_id 를 써서 메타가 한 번으로 센다.
import { ADMIN_MARK_COOKIE, RELAY_EVENTS, metaContents, pixelOffPath, type MetaItem, type RelayEvent } from "@/lib/meta-events";
import { trackingBlocked } from "./track-consent";

// 픽셀 ID 는 서버가 설정에서 읽어 MetaPixel 에 내려 주고, MetaPixel 이 화면에 붙을 때 여기에 알려 준다.
// 그보다 먼저 뜬 화면(상품 상세·주문 완료)의 이벤트는 whenPixelReady 로 기다렸다가 보낸다.
let pixelId = process.env.NEXT_PUBLIC_META_PIXEL_ID?.trim() ?? "";
let known = pixelId !== "";
const waiting: (() => void)[] = [];

export const metaPixelId = () => pixelId;

/** 픽셀 ID 를 알려 준다 (빈 값이면 픽셀을 쓰지 않는 쇼핑몰). 기다리던 이벤트가 있으면 이때 보낸다 */
export function setMetaPixelId(id: string) {
  if (/^\d{5,20}$/.test(id)) pixelId = id;
  known = true;
  for (const fn of waiting.splice(0)) fn();
}

/** 픽셀 ID 를 알게 된 뒤에 실행한다. 픽셀이 없는 쇼핑몰이면 실행하지 않는다 */
export function whenPixelReady(fn: () => void) {
  const run = () => {
    if (pixelId) fn();
  };
  if (known) run();
  else waiting.push(run);
}

type Fbq = ((...args: unknown[]) => void) & { callMethod?: (...args: unknown[]) => void; queue: unknown[]; push: Fbq; loaded: boolean; version: string; disablePushState: boolean };
type PixelWindow = { fbq?: Fbq; _fbq?: Fbq };

/**
 * 메타 기본 코드의 앞부분(대기열)과 같다. fbevents.js 가 아직 안 내려왔어도 이벤트를 쌓아 두었다가 로드되면 보낸다.
 * 처음 부를 때 init 과 첫 PageView 를 넣는다.
 */
/** 관리자로 로그인한 브라우저인지 (표시 쿠키로 본다) */
const isAdminBrowser = () => new RegExp(`(?:^|;\\s*)${ADMIN_MARK_COOKIE}=`).test(document.cookie);

function fbq(): Fbq | null {
  if (!pixelId || typeof window === "undefined") return null;
  // 관리자 브라우저에서는 픽셀을 켜지 않는다 (서버로도 넘기지 않는다)
  if (isAdminBrowser()) return null;
  // 주소에 비밀값이 있는 화면(비밀번호 재설정)에서는 켜지도 보내지도 않는다
  if (pixelOffPath(location.pathname)) return null;
  // 동의를 먼저 받는 상점: 방문자가 동의하기 전에는 켜지도 보내지도 않는다
  if (trackingBlocked()) return null;
  const w = window as unknown as PixelWindow;
  if (w.fbq) return w.fbq;
  const n = function (...args: unknown[]) {
    if (n.callMethod) n.callMethod(...args);
    else n.queue.push(args);
  } as Fbq;
  n.push = n;
  n.loaded = true;
  n.version = "2.0";
  n.queue = [];
  // 화면 이동 때의 PageView 는 MetaPixel 이 직접 보낸다 (픽셀의 자동 감지와 겹치면 두 번 세어진다)
  n.disablePushState = true;
  w.fbq = n;
  w._fbq ??= n;
  n("init", pixelId);
  send(n, "PageView");
  return n;
}

const newEventId = () => {
  try {
    return crypto.randomUUID();
  } catch {
    // 오래된 브라우저·http 환경
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}${Math.random().toString(36).slice(2, 12)}`;
  }
};

const hasFbp = () => /(?:^|;\s*)_fbp=/.test(document.cookie);

/**
 * 서버로 넘겨 전환 API 로도 보낸다. _fbp 쿠키는 fbevents.js 가 내려온 뒤에 생기므로 잠깐(최대 2초) 기다렸다 보낸다.
 * 실패해도 화면에는 영향이 없다 (서버에 토큰이 없으면 서버가 그냥 무시한다).
 */
function relay(event: RelayEvent, eventId: string, custom: Record<string, unknown> | undefined) {
  const body = JSON.stringify({ event, eventId, url: location.href, custom });
  let tries = 0;
  const go = () => {
    if (!hasFbp() && tries++ < 4) return void setTimeout(go, 500);
    fetch("/api/meta/events", { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true, cache: "no-store" }).catch(() => {});
  };
  go();
}

function send(f: Fbq, event: string, params?: Record<string, unknown>, eventId?: string) {
  const id = eventId ?? newEventId();
  f("track", event, params ?? {}, { eventID: id });
  // 구매는 결제가 확정될 때 서버가 직접 보낸다 (lib/server/meta-purchase.ts)
  if ((RELAY_EVENTS as readonly string[]).includes(event)) relay(event as RelayEvent, id, params && Object.keys(params).length ? params : undefined);
}

/**
 * 화면이 뜨거나 바뀔 때마다 부른다. 아직 안 켰으면 켜고(init + 첫 PageView), 켜져 있으면 PageView 만 보낸다.
 * 픽셀을 끄는 화면에서 시작해 다른 화면으로 넘어가면 그때 켜진다.
 */
export function pixelPageView() {
  if (typeof window === "undefined") return;
  const started = !!(window as unknown as PixelWindow).fbq;
  const f = fbq();
  if (f && started) send(f, "PageView");
}

/** 표준 이벤트 전송. eventId 를 주지 않으면 새로 만든다. 같은 ID 로 전환 API 에도 보내 메타가 한 번으로 센다 */
export function pixelTrack(event: string, params?: Record<string, unknown>, eventId?: string) {
  const f = fbq();
  if (f) send(f, event, params, eventId);
}

/** 상품 묶음을 메타 형식으로 (서버와 같은 함수) */
export const pixelContents = (items: MetaItem[], value: number) => metaContents(items, value);
