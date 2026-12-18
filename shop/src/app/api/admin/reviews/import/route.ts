import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireAdminApi } from "@/lib/server/admin/auth";
import {
  commitReviewImport,
  isReviewImportBatchId,
  previewReviewImport,
  REVIEW_IMPORT_MAX_BYTES,
  reviewImportTemplate,
  undoReviewImportBatch,
} from "@/lib/server/admin/review-import";
import { badRequest, handle } from "@/lib/server/errors";

// 한 번에 후기 여러 건의 사진을 받아 변환한다
export const maxDuration = 60;

/** 후기 가져오기 빈 양식 내려받기 */
export async function GET(req: NextRequest) {
  return handle(async () => {
    await requireAdminApi(req, "reviews", "read");
    return new NextResponse(new Uint8Array(reviewImportTemplate()), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="review-import-template.xlsx"; filename*=UTF-8''${encodeURIComponent("후기_가져오기_양식.xlsx")}`,
        "Cache-Control": "no-store",
      },
    });
  });
}

const commitInput = z.object({
  offset: z.coerce.number().int("이어서 가져올 위치가 올바르지 않습니다.").min(0, "이어서 가져올 위치가 올바르지 않습니다."),
  status: z.enum(["visible", "hidden"]),
  skipPhotos: z.boolean(),
  /** "실제 고객이 쓴 후기를 옮기는 것" 확인. 없으면 가져오지 않는다 */
  confirm: z.literal("1", "실제 구매 고객이 쓴 후기를 옮기는 것인지 확인해 주세요."),
  batchId: z.string().refine(isReviewImportBatchId, "가져오기 묶음 번호가 올바르지 않습니다.").nullable(),
});

/**
 * multipart/form-data
 * - file: 엑셀(.xlsx) 또는 CSV(UTF-8·CP949)
 * - mode: preview(검사만) | commit(가져오기)
 * - commit 일 때
 *   - confirm: "1" (실제 고객 후기를 옮기는 것임을 확인)
 *   - offset: 이어서 가져올 위치 (응답의 next 를 그대로 보낸다)
 *   - batchId: 첫 요청은 비우고, 다음부터 응답의 batchId 를 그대로 보낸다
 *   - status: hidden(기본) | visible
 *   - skipPhotos: "1"이면 사진 없이 글만 가져온다
 */
export async function POST(req: NextRequest) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "reviews", "write");
    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) throw badRequest("후기 파일을 선택하세요.");
    if (file.size > REVIEW_IMPORT_MAX_BYTES) throw badRequest("파일은 4MB 이하만 올릴 수 있습니다. 나눠서 올려 주세요.");
    const buf = Buffer.from(await file.arrayBuffer());
    if (form?.get("mode") !== "commit") return NextResponse.json(await previewReviewImport(buf));

    const batch = form.get("batchId");
    const input = commitInput.parse({
      offset: form.get("offset") ?? 0,
      // 따로 고르지 않으면 숨김으로 가져온다
      status: form.get("status") === "visible" ? "visible" : "hidden",
      skipPhotos: form.get("skipPhotos") === "1",
      confirm: form.get("confirm"),
      batchId: typeof batch === "string" && batch ? batch : null,
    });
    return NextResponse.json(await commitReviewImport(admin, buf, input.offset, { visible: input.status === "visible", skipPhotos: input.skipPhotos, batchId: input.batchId }));
  });
}

/** 가져오기 한 묶음 되돌리기 (?batch=묶음 번호): 그 묶음으로 들어온 후기만 지운다 */
export async function DELETE(req: NextRequest) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "reviews", "write");
    const { batch } = z
      .object({ batch: z.string().refine(isReviewImportBatchId, "가져오기 묶음 번호가 올바르지 않습니다.") })
      .parse({ batch: req.nextUrl.searchParams.get("batch") ?? "" });
    return NextResponse.json({ ok: true, deleted: await undoReviewImportBatch(admin, batch) });
  });
}
