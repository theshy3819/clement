import { NextResponse, type NextRequest } from "next/server";
import { requireAdminApi } from "@/lib/server/admin/auth";
import { createProduct, listAdminProducts } from "@/lib/server/admin/products";
import { productInput } from "@/lib/server/admin/validation";
import { handle } from "@/lib/server/errors";
import { parseProductFilter } from "@/lib/admin-product-filter";
import { parseProductSort } from "@/lib/admin-product-sort";
import { readJson } from "@/lib/server/http";

export async function GET(req: NextRequest) {
  return handle(async () => {
    await requireAdminApi(req, "products");
    const sp = req.nextUrl.searchParams;
    // 한 쪽씩 준다 (?page=, ?sort= 는 관리자 상품 목록 화면과 같은 값)
    const { rows, total, page, pages } = await listAdminProducts(parseProductFilter(sp), { sort: parseProductSort(sp.get("sort")), page: Number(sp.get("page")) || 1 });
    return NextResponse.json({ products: rows, total, page, pages });
  });
}

export async function POST(req: NextRequest) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "products");
    const input = productInput.parse(await readJson(req));
    const id = await createProduct(admin, input);
    return NextResponse.json({ id }, { status: 201 });
  });
}
