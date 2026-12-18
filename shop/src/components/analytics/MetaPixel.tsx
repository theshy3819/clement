import { ADMIN_MARK_COOKIE } from "@/lib/meta-events";
import { metaPixelIdOf } from "@/lib/server/integrations";
import { getSettings } from "@/lib/server/settings";
import { MetaPixelClient, SiteTags } from "./MetaPixelClient";
import { TrackingConsent } from "./TrackingConsent";

export { PixelEvent } from "./MetaPixelClient";

/**
 * 쇼핑몰 화면에 싣는 측정 도구: 메타 픽셀, 구글 애널리틱스, 네이버 애널리틱스.
 * ID 는 관리자 > 외부 서비스 연결(settings.integrations)에서 읽는다. 다시 배포하지 않아도 바꿀 수 있다.
 * 픽셀 ID 만은 예전 방식(환경변수)도 받아 준다.
 * '방문자 동의 뒤에만 추적 스크립트 실행'(integrations.consentFirst)을 켠 상점은 동의 띠를 먼저 보여 주고, 동의한 방문자에게만 싣는다.
 */
export async function MetaPixel() {
  const { integrations } = await getSettings();
  const gaId = /^[A-Za-z0-9-]{4,20}$/.test(integrations.gaId) ? integrations.gaId : "";
  const naverId = /^[A-Za-z0-9_-]{4,40}$/.test(integrations.naverAnalyticsId) ? integrations.naverAnalyticsId : "";
  const pixelId = metaPixelIdOf(integrations);
  const tags = (
    <>
      <MetaPixelClient pixelId={pixelId} />
      {(gaId || naverId) && <SiteTags gaId={gaId} naverId={naverId} adminCookie={ADMIN_MARK_COOKIE} />}
    </>
  );
  if (!integrations.consentFirst) return tags;
  // 연결한 측정 도구가 없으면 물어볼 것도 없다
  if (!pixelId && !gaId && !naverId) return null;
  return <TrackingConsent>{tags}</TrackingConsent>;
}
