import { NextResponse, type NextRequest } from "next/server";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { createDetailSticker, detailStickerInput, listDetailStickers } from "@/lib/server/admin/detail-stickers";
import { handle } from "@/lib/server/errors";
import { readJson } from "@/lib/server/http";
import { getSettings } from "@/lib/server/settings";

/** 올려 둔 워터마크 스티커 목록과, 기본 스티커(상점 이름·로고)를 그릴 상점 정보 (빌더의 워터마크 창) */
export async function GET(req: NextRequest) {
  return handle(async () => {
    await requireAdminApi(req, "products");
    const [stickers, s] = await Promise.all([listDetailStickers(), getSettings()]);
    const brand = { name: s.branding.logoText || s.shopName, logoUrl: s.branding.logoUrl, logoFont: s.branding.logoFont, color: s.theme.brand };
    return NextResponse.json({ stickers, brand });
  });
}

/** 업로드한 PNG 를 스티커로 저장 */
export async function POST(req: NextRequest) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "products");
    const input = detailStickerInput.parse(await readJson(req));
    const sticker = await createDetailSticker(admin.id, input);
    await audit(admin.id, "detail_sticker.create", `detail_sticker:${sticker.id}`, { name: sticker.name });
    return NextResponse.json({ sticker }, { status: 201 });
  });
}
