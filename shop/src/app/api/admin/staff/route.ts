import { NextResponse, type NextRequest } from "next/server";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { createStaff, listAdmins, staffCreateInput } from "@/lib/server/admin/staff";
import { handle } from "@/lib/server/errors";
import { readJson } from "@/lib/server/http";

/** 관리자 계정 목록 (대표만) */
export async function GET(req: NextRequest) {
  return handle(async () => {
    await requireAdminApi(req, "owner");
    return NextResponse.json({ admins: await listAdmins() });
  });
}

/** 직원 계정 만들기 (대표만) */
export async function POST(req: NextRequest) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "owner");
    const input = staffCreateInput.parse(await readJson(req));
    const id = await createStaff(input);
    await audit(admin.id, "staff.create", `admin:${id}`, { email: input.email, name: input.name, permissions: input.permissions });
    return NextResponse.json({ id }, { status: 201 });
  });
}
