// 방문자 측정 동의 (설정 integrations.consentFirst 를 켠 상점만 쓴다).
// 루트 레이아웃이 <html data-track-consent="ask"> 를 달아 두면, 방문자가 동의하기 전에는 픽셀·애널리틱스를 싣지도 보내지도 않는다.
// 고른 값은 localStorage 에 남기고, 서버(주문 API 의 구매 전환)도 알 수 있게 같은 값을 쿠키에도 적는다.
import { STORAGE, TRACK_CONSENT_COOKIE } from "@/lib/app-keys";

export type TrackChoice = "yes" | "no" | null;

const EVENT = "track-consent-change";
/** 저장소를 못 쓰는 브라우저(사생활 보호 모드 등)에서는 이 화면을 보는 동안만 기억한다 */
let memory: TrackChoice = null;

export function readTrackChoice(): TrackChoice {
  try {
    const v = localStorage.getItem(STORAGE.trackConsent);
    return v === "yes" || v === "no" ? v : memory;
  } catch {
    return memory;
  }
}

export function saveTrackChoice(choice: "yes" | "no") {
  memory = choice;
  try {
    localStorage.setItem(STORAGE.trackConsent, choice);
  } catch {
    // 위와 같음
  }
  // 1년. 값은 동의 여부뿐이라 스크립트가 읽어도 된다
  document.cookie = `${TRACK_CONSENT_COOKIE}=${choice === "yes" ? "1" : "0"}; Path=/; Max-Age=31536000; SameSite=Lax`;
  window.dispatchEvent(new Event(EVENT));
}

export function subscribeTrackChoice(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** 동의를 먼저 받는 상점인지 */
export const consentRequired = () => typeof document !== "undefined" && document.documentElement.dataset.trackConsent === "ask";

/** 지금은 측정하면 안 되는지: 동의를 먼저 받는 상점인데 방문자가 아직 동의하지 않았다 (거절 포함) */
export const trackingBlocked = () => consentRequired() && readTrackChoice() !== "yes";
