import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireAdminApi } from "@/lib/server/admin/auth";
import { commitKeywordImport, KEYWORD_IMPORT_MAX_BYTES, keywordImportTemplate, previewKeywordImport } from "@/lib/server/admin/keyword-import";
import { badRequest, handle } from "@/lib/server/errors";

/** 검색어 일괄 설정 양식 내려받기 */
export async function GET(req: NextRequest) {
  return handle(async () => {
    await requireAdminApi(req, "products", "read");
    return new NextResponse(keywordImportTemplate(), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="product-keywords.csv"; filename*=UTF-8''${encodeURIComponent("상품_검색어_양식.csv")}`,
        "Cache-Control": "no-store",
      },
    });
  });
}

const fields = z.object({
  mode: z.enum(["preview", "commit"], { error: "요청이 올바르지 않습니다." }).default("preview"),
  clearBlank: z
    .enum(["0", "1"])
    .default("0")
    .transform((v) => v === "1"),
});

/**
 * multipart/form-data
 * - file: CSV(UTF-8·CP949) 또는 엑셀(.xlsx). 머리줄: 상품코드, 상품명, 브랜드 검색어, 검색어설정
 * - mode: preview(검사만) | commit(반영)
 * - clearBlank: "1"이면 빈 칸의 검색어를 지운다 (기본은 그대로 둠)
 */
export async function POST(req: NextRequest) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "products", "write");
    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) throw badRequest("검색어 파일을 선택하세요.");
    if (file.size > KEYWORD_IMPORT_MAX_BYTES) throw badRequest("파일은 4MB 이하만 올릴 수 있습니다. 나눠서 올려 주세요.");
    const buf = Buffer.from(await file.arrayBuffer());
    const { mode, clearBlank } = fields.parse({ mode: form?.get("mode") ?? undefined, clearBlank: form?.get("clearBlank") ?? undefined });
    return NextResponse.json(mode === "commit" ? await commitKeywordImport(admin, buf, clearBlank) : await previewKeywordImport(buf, clearBlank));
  });
}
