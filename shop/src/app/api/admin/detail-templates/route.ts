import { NextResponse, type NextRequest } from "next/server";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { createDetailTemplate, detailTemplateInput, listDetailTemplates } from "@/lib/server/admin/detail-templates";
import { handle } from "@/lib/server/errors";
import { readJson } from "@/lib/server/http";

/** 저장해 둔 상세페이지 템플릿 목록 (빌더의 템플릿 탭) */
export async function GET(req: NextRequest) {
  return handle(async () => {
    await requireAdminApi(req, "products");
    return NextResponse.json({ templates: await listDetailTemplates() });
  });
}

/** 지금 빌더 내용을 템플릿으로 저장 */
export async function POST(req: NextRequest) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "products", "write");
    const input = detailTemplateInput.parse(await readJson(req));
    const template = await createDetailTemplate(admin.id, input);
    await audit(admin.id, "detail_template.create", `detail_template:${template.id}`, { name: template.name, blocks: template.blocks.length });
    return NextResponse.json({ template }, { status: 201 });
  });
}
