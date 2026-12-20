import { readImage } from "@/lib/server/uploads";

/** 업로드한 상품 이미지 제공. 파일명에 무작위 값이 들어 있어 내용이 바뀌지 않으므로 오래 캐시한다. */
export async function GET(_req: Request, ctx: RouteContext<"/uploads/[name]">) {
  const img = await readImage((await ctx.params).name);
  if (!img) return new Response("Not Found", { status: 404 });
  return new Response(new Uint8Array(img.body), {
    headers: {
      "Content-Type": img.type,
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
    },
  });
}
