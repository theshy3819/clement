import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { AppError, handle } from "@/lib/server/errors";
import { readJson } from "@/lib/server/http";
import { getSettingsState, parseSettingsPatch, saveSettingsPatch, SETTINGS_SECTIONS, type SettingsRevs } from "@/lib/server/settings";

/** 지금 저장된 설정 (캐시 없이). 깨진 구역 이름과 구역별 저장 시각을 같이 준다 */
export async function GET(req: NextRequest) {
  return handle(async () => {
    await requireAdminApi(req, "settings", "read");
    return NextResponse.json(await getSettingsState());
  });
}

const patchInput = z.object({
  /** 바꿀 구역만 (구역 이름 → 값) */
  sections: z.record(z.string(), z.unknown()),
  /** 화면이 읽은 구역별 저장 시각. 그 사이 다른 창이 같은 구역을 저장했으면 409 */
  base: z.record(z.string(), z.string().max(40)).optional(),
  /** 겹쳐도 내 값으로 덮어쓴다 */
  force: z.boolean().optional(),
});

/**
 * 쇼핑몰 설정 저장 (대표만). 보낸 구역만 바꾸므로 다른 화면이 저장한 구역을 덮어쓰지 않는다.
 * 바뀐 배송비는 이후 주문부터 적용된다.
 */
export async function PATCH(req: NextRequest) {
  return handle(async () => {
    // 설정 메뉴는 직원에게 '보기'까지만 줄 수 있다. 바꾸는 것은 대표만
    const admin = await requireAdminApi(req, "owner");
    const input = patchInput.parse(await readJson(req));
    const unknown = Object.keys(input.sections).filter((k) => !(SETTINGS_SECTIONS as string[]).includes(k));
    if (unknown.length) throw new AppError(400, "INVALID_INPUT", "알 수 없는 설정 구역입니다.", { sections: unknown });
    // 상품 문구 목록은 상품 등록·수정 화면에서만 고친다 (열어 둔 설정 화면의 옛 목록으로 덮어쓰지 않게)
    if ("productPhrases" in input.sections) throw new AppError(400, "INVALID_INPUT", "상품 문구 목록은 상품 등록 화면에서 고칩니다.");
    const patch = parseSettingsPatch(input.sections);
    const before = (await getSettingsState()).settings;
    const saved = await saveSettingsPatch(admin.id, patch, { base: (input.base ?? {}) as SettingsRevs, force: input.force });
    if (saved.changed.length) {
      const pick = (from: Record<string, unknown>) => Object.fromEntries(saved.changed.map((k) => [k, from[k]]));
      await audit(admin.id, "settings.update", "settings", { sections: saved.changed, forced: !!input.force, before: pick(before), after: pick(saved.settings) });
    }
    return NextResponse.json({ settings: saved.settings, revs: saved.revs, changed: saved.changed });
  });
}
