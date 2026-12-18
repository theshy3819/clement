import type { EncodeOptions } from "./image-encode";
import { getSettings } from "./settings";

/**
 * 관리자 업로드에 쓰는 변환 옵션 (설정 > media). 회원 업로드(후기 사진)는 이 값을 쓰지 않고 늘 기본값으로 다시 변환한다.
 * 설정을 못 읽어도 업로드는 되도록 기본값으로 넘어간다.
 */
export async function adminEncodeOptions(): Promise<EncodeOptions> {
  try {
    const { media } = await getSettings();
    return { animated: media.animatedMode, stillQuality: media.stillQuality };
  } catch (e) {
    console.error("[media] 설정을 읽지 못해 기본 변환 옵션을 씁니다:", e);
    return {};
  }
}
