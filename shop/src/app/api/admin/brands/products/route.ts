import { NextResponse, type NextRequest } from "next/server";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { brandProductsInput } from "@/lib/server/admin/brand-input";
import { adminBrandProducts, setBrandProducts } from "@/lib/server/brands";
import { badRequest, handle } from "@/lib/server/errors";
import { readJson } from "@/lib/server/http";

/** 이 브랜드로 등록된 상품 (?name=브랜드) */
export async function GET(req: NextRequest) {
  return handle(async () => {
    await requireAdminApi(req, "display");
    const name = req.nextUrl.searchParams.get("name") ?? "";
    if (!name || name.length > 60) throw badRequest("브랜드를 고르세요.");
    return NextResponse.json({ results: await adminBrandProducts(name) });
  });
}

/** 고른 상품을 이 브랜드로 지정(add)하거나 이 브랜드에서 빼기(remove) */
export async function POST(req: NextRequest) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "display", "write");
    const input = brandProductsInput.parse(await readJson(req));
    const changed = await setBrandProducts(input.name, input.action, input.productIds);
    await audit(admin.id, `brand.products.${input.action}`, `brand:${input.name}`, { ids: input.productIds.slice(0, 200), changed });
    return NextResponse.json({ ok: true, changed });
  });
}
