import { NextResponse, type NextRequest } from "next/server";
import { audit, currentSessionHash, requireAdminApi } from "@/lib/server/admin/auth";
import { accountInput, updateMyAccount } from "@/lib/server/admin/staff";
import { handle } from "@/lib/server/errors";
import { readJson } from "@/lib/server/http";

/** 내 이름·비밀번호 바꾸기 (모든 관리자) */
export async function PATCH(req: NextRequest) {
  return handle(async () => {
    const admin = await requireAdminApi(req, null);
    const input = accountInput.parse(await readJson(req));
    await updateMyAccount(admin, await currentSessionHash(), input);
    await audit(admin.id, "account.update", `admin:${admin.id}`, { name: input.name, passwordChanged: !!input.newPassword });
    return NextResponse.json({ ok: true });
  });
}
