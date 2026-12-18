import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { handle } from "@/lib/server/errors";
import { buildEvent, checkCapi, trackingFrom } from "@/lib/server/meta-capi";

/**
 * 메타 전환 API 연결 확인 (대표만). 관리자로 로그인한 브라우저에서 이 주소를 열면
 * PageView 한 건을 메타로 보내고, 서버 설정 상태와 메타의 응답(받은 건수 또는 오류 코드)을 그대로 보여 준다.
 * 테스트 코드(META_CAPI_TEST_EVENT_CODE)가 있으면 이벤트 관리자의 테스트 화면에, 없으면 실제 집계에 들어간다.
 */
export async function GET(req: NextRequest) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "owner");
    const jar = await cookies();
    const tracking = trackingFrom(req.headers, (n) => jar.get(n)?.value, req.nextUrl.origin + "/");
    const eventId = `check-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    const result = await checkCapi(buildEvent({ name: "PageView", eventId, tracking }));
    await audit(admin.id, "meta.check", "meta", { eventId, sent: result.sent });
    return NextResponse.json({ eventId, ...result }, { headers: { "Cache-Control": "no-store" } });
  });
}
