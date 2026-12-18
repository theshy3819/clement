import { NextResponse, type NextRequest } from "next/server";
import { requireAdminApi } from "@/lib/server/admin/auth";
import { commitImport, IMPORT_MAX_BYTES, importTemplate, previewImport } from "@/lib/server/admin/product-import";
import { badRequest, handle } from "@/lib/server/errors";

/** 엑셀 양식 내려받기 (현재 분류 목록 포함) */
export async function GET(req: NextRequest) {
  return handle(async () => {
    await requireAdminApi(req, "products");
    const body = await importTemplate();
    return new NextResponse(new Uint8Array(body), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="products-template.xlsx"; filename*=UTF-8''${encodeURIComponent("상품_일괄등록_양식.xlsx")}`,
        "Cache-Control": "no-store",
      },
    });
  });
}

/**
 * multipart/form-data
 * - file: 엑셀(.xlsx) 또는 CSV(UTF-8·CP949)
 * - mode: preview(검사만) | commit(등록)
 * - images: commit 때 {"파일이름": "올린 사진 주소"} JSON
 * - skipImages: "1"이면 사진 칸을 무시하고 등록
 */
export async function POST(req: NextRequest) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "products");
    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) throw badRequest("엑셀 파일을 선택하세요.");
    if (file.size > IMPORT_MAX_BYTES) throw badRequest("엑셀 파일은 4MB 이하만 올릴 수 있습니다.");
    const buf = Buffer.from(await file.arrayBuffer());
    if (form?.get("mode") !== "commit") return NextResponse.json(await previewImport(buf));

    let images: Record<string, string> = {};
    try {
      const raw = JSON.parse(String(form.get("images") ?? "{}"));
      if (raw && typeof raw === "object" && !Array.isArray(raw)) images = Object.fromEntries(Object.entries(raw).filter(([, v]) => typeof v === "string")) as Record<string, string>;
    } catch {
      throw badRequest("사진 목록을 읽지 못했습니다.");
    }
    return NextResponse.json(await commitImport(admin, buf, images, { skipImages: form.get("skipImages") === "1" }), { status: 201 });
  });
}
