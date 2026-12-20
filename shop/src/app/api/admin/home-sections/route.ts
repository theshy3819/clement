import { NextResponse, type NextRequest } from "next/server";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { createHomeSection, homeSectionInput, listAdminHomeSections } from "@/lib/server/admin/home-sections";
import { handle } from "@/lib/server/errors";
import { readJson } from "@/lib/server/http";

export async function GET(req: NextRequest) {
  return handle(async () => {
    await requireAdminApi(req, "display");
    return NextResponse.json({ sections: await listAdminHomeSections() });
  });
}

export async function POST(req: NextRequest) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "display");
    const section = await createHomeSection(homeSectionInput.parse(await readJson(req)));
    await audit(admin.id, "home_section.create", `home_section:${section.id}`, section);
    return NextResponse.json({ section }, { status: 201 });
  });
}
