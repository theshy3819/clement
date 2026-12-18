import sharp from "sharp";
import { LIMIT_INPUT_PIXELS } from "@/lib/server/image-encode";
import { readImage, storagePublicBase } from "@/lib/server/uploads";

/** <업로드 파일 이름>.jpg — 우리 업로드 규칙의 WebP 파일(큰 사진 또는 가로 800)만 받는다. 다른 주소는 바꿔 주지 않는다 */
const NAME_RE = /^([a-z0-9]+-[a-f0-9]{16}[sa](?:-w800)?\.webp)\.jpg$/;

async function readSource(file: string): Promise<Buffer | null> {
  const base = storagePublicBase();
  if (!base) return (await readImage(file))?.body ?? null;
  const res = await fetch(base + file, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
  return res?.ok ? Buffer.from(await res.arrayBuffer()) : null;
}

/**
 * 메타(페이스북·인스타그램) 카탈로그용 상품 사진: WebP 로 저장된 업로드 사진을 JPEG 로 바꿔 내려준다
 * (피드 /feed/meta.csv 의 image_link. 메타가 확실히 받는 형식은 JPEG·PNG 다).
 * 파일 이름에 무작위 값이 있어 내용이 바뀌지 않으므로 CDN 이 오래 캐시한다 — 사진 한 장당 변환은 사실상 한 번.
 */
export async function GET(_req: Request, ctx: RouteContext<"/api/meta/image/[name]">) {
  const m = NAME_RE.exec((await ctx.params).name);
  const src = m ? await readSource(m[1]) : null;
  if (!src) return new Response("Not Found", { status: 404 });
  try {
    // 투명 배경은 흰색으로. 움직이는 사진이 와도 첫 장면만 쓴다
    const jpg = await sharp(src, { limitInputPixels: LIMIT_INPUT_PIXELS }).flatten({ background: "#ffffff" }).jpeg({ quality: 88, mozjpeg: true }).toBuffer();
    return new Response(new Uint8Array(jpg), {
      headers: { "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=31536000, s-maxage=31536000, immutable", "X-Content-Type-Options": "nosniff" },
    });
  } catch (e) {
    console.error("[meta/image] 변환 실패:", m?.[1], e);
    return new Response("Not Found", { status: 404 });
  }
}
