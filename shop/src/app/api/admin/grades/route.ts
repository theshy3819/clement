import { NextResponse, type NextRequest } from "next/server";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { requireOwner } from "@/lib/server/admin/members";
import { handle } from "@/lib/server/errors";
import { createGrade, listAdminGrades } from "@/lib/server/grades";
import { readJson } from "@/lib/server/http";
import { gradeInput } from "./input";

export async function GET(req: NextRequest) {
  return handle(async () => {
    await requireAdminApi(req, "members");
    return NextResponse.json({ grades: await listAdminGrades() });
  });
}

/** 등급 만들기. 할인·적립은 돈과 같은 혜택이라 owner 만 */
export async function POST(req: NextRequest) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "members");
    requireOwner(admin, "회원 등급 만들기");
    const grade = await createGrade(gradeInput.parse(await readJson(req)));
    await audit(admin.id, "grade.create", `grade:${grade.id}`, grade);
    return NextResponse.json({ grade }, { status: 201 });
  });
}
