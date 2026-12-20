import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { requireOwner } from "@/lib/server/admin/members";
import { AppError, handle } from "@/lib/server/errors";
import { readJson } from "@/lib/server/http";
import { sendMail } from "@/lib/server/mail/send";
import { getSettings } from "@/lib/server/settings";

/** 테스트 메일 보내기 (메일 발송 설정). owner 만 */
export async function POST(req: NextRequest) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "settings");
    requireOwner(admin, "테스트 메일 보내기");
    const { to } = z.object({ to: z.email("받을 이메일 주소를 확인하세요.").max(200) }).parse(await readJson(req));
    const { shopName } = await getSettings();
    const text = `${shopName} 메일 발송 설정이 정상입니다. 이 메일은 관리자 화면의 [테스트 메일 보내기]로 보낸 것입니다.`;
    const status = await sendMail({ kind: "test", to, subject: `[${shopName}] 테스트 메일`, html: `<p>${text}</p>`, text });
    await audit(admin.id, "mail.test", "mail", { to, status });
    if (status === "failed") throw new AppError(502, "MAIL_FAILED", "메일을 보내지 못했습니다. 아래 발송 기록의 오류 내용을 확인하세요.");
    if (status === "skipped") throw new AppError(409, "MAIL_NOT_CONFIGURED", "메일 발송 설정이 되어 있지 않아 보내지 않았습니다.");
    return NextResponse.json({ ok: true });
  });
}