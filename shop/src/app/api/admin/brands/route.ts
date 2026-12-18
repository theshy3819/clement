import { NextResponse, type NextRequest } from "next/server";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { brandCreateInput, brandDeleteInput, brandHiddenInput, brandUpdateInput } from "@/lib/server/admin/brand-input";
import { createBrand, deleteBrand, saveHiddenBrands, updateBrand } from "@/lib/server/brands";
import { handle } from "@/lib/server/errors";
import { readJson } from "@/lib/server/http";

/** 브랜드 모아보기에서 숨길 브랜드 저장 (상품 판매·노출에는 영향 없음) */
export async function PUT(req: NextRequest) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "display", "write");
    const { hidden } = brandHiddenInput.parse(await readJson(req));
    const n = await saveHiddenBrands(hidden);
    await audit(admin.id, "brand.hidden", "brands", { hidden: n });
    return NextResponse.json({ ok: true, hidden: n });
  });
}

/** 상품이 아직 없는 브랜드 만들기 */
export async function POST(req: NextRequest) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "display", "write");
    const { name } = brandCreateInput.parse(await readJson(req));
    await createBrand(name);
    await audit(admin.id, "brand.create", `brand:${name}`);
    return NextResponse.json({ ok: true, name }, { status: 201 });
  });
}

/** 브랜드 이름·로고·소개 수정 (이름을 바꾸면 그 브랜드 상품도 함께 바뀐다) */
export async function PATCH(req: NextRequest) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "display", "write");
    const input = brandUpdateInput.parse(await readJson(req));
    const r = await updateBrand(input.name, input);
    await audit(admin.id, "brand.update", `brand:${input.newName}`, { from: r.renamed ? input.name : undefined, moved: r.moved, logo: !!input.logoUrl });
    return NextResponse.json({ ok: true, name: input.newName, ...r });
  });
}

/** 상품이 없는 브랜드 지우기 */
export async function DELETE(req: NextRequest) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "display", "write");
    const { name } = brandDeleteInput.parse(await readJson(req));
    await deleteBrand(name);
    await audit(admin.id, "brand.delete", `brand:${name}`);
    return NextResponse.json({ ok: true });
  });
}
