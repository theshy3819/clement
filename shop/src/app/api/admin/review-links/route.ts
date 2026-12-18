import { NextResponse, type NextRequest } from "next/server";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { handle } from "@/lib/server/errors";
import { readJson } from "@/lib/server/http";
import { saveLinkGroup } from "@/lib/server/reviews";
import { linkInput } from "./input";

/** 후기 연결 그룹 만들기 */
export async function POST(req: NextRequest) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "reviews", "write");
    const input = linkInput.parse(await readJson(req));
    const id = await saveLinkGroup(null, input);
    await audit(admin.id, "review-link.create", `review-link:${id}`, input);
    return NextResponse.json({ id }, { status: 201 });
  });
}
