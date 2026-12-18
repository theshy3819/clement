import { revalidateTag } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { audit, login } from "@/lib/server/admin/auth";
import { CONTENT_TAG } from "@/lib/server/content";
import { seedDefaults } from "@/lib/server/default-data";
import { createFirstOwner, firstOwnerInput, WRONG_SETUP_TOKEN } from "@/lib/server/admin/setup";
import { AppError, handle } from "@/lib/server/errors";
import { assertSameOrigin, readJson } from "@/lib/server/http";
import { clientIp, limitFailures } from "@/lib/server/rate-limit";

/**
 * 첫 대표 계정 만들기. 관리자 계정이 하나도 없을 때만 되고(그 뒤에는 409), SETUP_TOKEN 으로 보호한다.
 * 로그인 전에 부르는 유일한 관리자 API 라서 권한 검사 대신 이 두 조건과 같은 출처 확인·시도 횟수 제한을 건다.
 */
export async function POST(req: NextRequest) {
  return handle(async () => {
    assertSameOrigin(req);
    const ip = clientIp(req.headers);
    const input = firstOwnerInput.parse(await readJson(req));
    const id = await limitFailures(
      `admin-setup:ip:${ip}`,
      10,
      15 * 60_000,
      "시도가 너무 많습니다. 15분 뒤에 다시 시도해 주세요.",
      (e) => e instanceof AppError && e.code === WRONG_SETUP_TOKEN,
      () => createFirstOwner(input),
    );
    await audit(id, "setup.owner_created", `admin:${id}`, { ip });
    // 서버 명령 없이 브라우저만으로 설치한 쇼핑몰도 약관 틀·기본 메인 진열·도서산간 배송비를 갖게 한다.
    // 이미 있는 값은 건드리지 않는다. 실패해도 계정은 만들어졌으므로 설치를 막지 않는다 (오픈 전 점검이 빠진 항목을 알려 준다)
    try {
      await seedDefaults();
      // 약관·메인 진열은 캐시해 읽으므로 넣은 뒤 캐시를 비운다
      revalidateTag(CONTENT_TAG, { expire: 0 });
    } catch (e) {
      console.error("[setup] 기본 데이터 넣기 실패", e);
    }
    // 만든 계정으로 바로 로그인시켜 다음 단계(쇼핑몰 정보)로 넘어가게 한다
    const admin = await login(input.email, input.password, ip);
    return NextResponse.json({ admin: { name: admin.name, email: admin.email, role: admin.role } }, { status: 201 });
  });
}
