// 외부 서비스 연결 값 읽기. 관리자 화면(settings.integrations)에 넣은 값이 먼저고, 없으면 환경변수를 본다.
import type { ShopSettings } from "@/lib/server/settings";

/** 메타 픽셀 ID. 숫자가 아니면 빈 문자열 */
export function metaPixelIdOf(integrations: ShopSettings["integrations"], env: Record<string, string | undefined> = process.env): string {
  const fromSettings = integrations.metaPixelId.trim();
  if (/^\d{5,20}$/.test(fromSettings)) return fromSettings;
  const fromEnv = env.NEXT_PUBLIC_META_PIXEL_ID?.trim() ?? "";
  return /^\d+$/.test(fromEnv) ? fromEnv : "";
}
