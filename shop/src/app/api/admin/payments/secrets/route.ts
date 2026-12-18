import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { handle } from "@/lib/server/errors";
import { readJson } from "@/lib/server/http";
import { canStoreSecrets, SECRET_KEYS, secretStatuses, setSecret, type SecretKey } from "@/lib/server/payments/secrets";

/** 결제 비밀 키의 상태 (있는지·어디서 왔는지·끝 4글자). 값은 어디로도 내려보내지 않는다 */
export async function GET(req: NextRequest) {
  return handle(async () => {
    await requireAdminApi(req, "owner");
    return NextResponse.json({ secrets: await secretStatuses(), canStore: canStoreSecrets() });
  });
}

const input = z.object({
  key: z.enum(SECRET_KEYS as [SecretKey, ...SecretKey[]]),
  // 빈 값 = 저장한 키 지우기. 키는 눈에 보이는 ASCII 글자만 (붙여 넣다 섞인 줄바꿈·공백을 막는다)
  value: z
    .string()
    .trim()
    .max(300)
    .regex(/^[\x21-\x7e]*$/, "키에 쓸 수 없는 글자가 들어 있습니다. 공백·줄바꿈 없이 붙여 넣어 주세요."),
});

/** 결제 비밀 키 저장·삭제 (대표만). APP_SECRET 으로 암호화해 저장한다 */
export async function PUT(req: NextRequest) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "owner");
    const { key, value } = input.parse(await readJson(req));
    await setSecret(key, value, admin.id);
    // 기록에는 어느 키를 넣었는지·지웠는지만 남긴다 (값은 남기지 않는다)
    await audit(admin.id, value ? "payments.secret.set" : "payments.secret.clear", key);
    return NextResponse.json({ secrets: await secretStatuses(), canStore: canStoreSecrets() });
  });
}
