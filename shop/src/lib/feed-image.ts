// 상품 피드(메타 카탈로그)에 넣는 사진 주소 만들기. 의존성 없음 (app/feed/meta.csv, 테스트가 쓴다).
import { imageVariant, isAnimatedImage, isOptimizedImage } from "./image";

/**
 * 메타가 확실히 받는 형식은 JPEG·PNG 라, WebP 로 저장된 업로드 사진은 /api/meta/image 가 JPEG 로 바꿔 내려준다.
 * 움직이는 사진은 첫 장면 정지 사진(가로 800)을 쓴다. 우리 규칙이 아닌 주소(외부 주소·예전 업로드)와 이미 JPG 인 사진은 그대로 둔다.
 */
export function feedImage(url: string, origin: string): string {
  const abs = (u: string) => (/^https?:\/\//.test(u) ? u : `${origin}${u.startsWith("/") ? "" : "/"}${u}`);
  if (!isOptimizedImage(url)) return abs(url);
  const src = isAnimatedImage(url) ? imageVariant(url, 800) : url;
  const file = src.slice(src.lastIndexOf("/") + 1);
  return file.endsWith(".webp") ? `${origin}/api/meta/image/${file}.jpg` : abs(src);
}
