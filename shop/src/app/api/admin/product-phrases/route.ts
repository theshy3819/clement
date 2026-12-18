import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { handle } from "@/lib/server/errors";
import { readJson } from "@/lib/server/http";
import { addProductPhrase, removeProductPhrase } from "@/lib/server/product-phrases";

const body = z.object({ text: z.string().max(5000) });

/** 상품 문구 목록에 하나 추가 */
export async function POST(req: NextRequest) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "products", "write");
    const { text } = body.parse(await readJson(req));
    const phrases = await addProductPhrase(admin.id, text);
    await audit(admin.id, "product_phrase.add", "settings", { text });
    return NextResponse.json({ phrases }, { status: 201 });
  });
}

/** 상품 문구 목록에서 하나 삭제 (이미 그 글을 쓰는 상품은 그대로 둔다) */
export async function DELETE(req: NextRequest) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "products", "write");
    const { text } = body.parse(await readJson(req));
    const phrases = await removeProductPhrase(admin.id, text);
    await audit(admin.id, "product_phrase.remove", "settings", { text });
    return NextResponse.json({ phrases });
  });
}
