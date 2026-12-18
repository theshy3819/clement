import { NextResponse, type NextRequest } from "next/server";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { badRequest, handle } from "@/lib/server/errors";
import { LARGE_UPLOAD_MAX_BYTES, UPLOAD_MAX_BYTES } from "@/lib/image";
import { adminEncodeOptions } from "@/lib/server/media";
import { saveImage, usesLocalStore } from "@/lib/server/uploads";

/** 상품·배너·팝업·메인 진열 띠 배너·브랜드 로고 이미지 업로드 (multipart/form-data, 필드명 file) */
export async function POST(req: NextRequest) {
  return handle(async () => {
    const admin = await requireAdminApi(req, ["products", "content", "display"]);
    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) throw badRequest("이미지 파일을 선택하세요.");
    // 로컬 폴더에 저장하는 개발 환경은 요청 크기 한도가 없으므로 큰 파일도 여기서 받는다 (운영은 /api/admin/uploads/large)
    const url = await saveImage(file, usesLocalStore() ? LARGE_UPLOAD_MAX_BYTES : UPLOAD_MAX_BYTES, await adminEncodeOptions());
    await audit(admin.id, "upload.image", url, { size: file.size });
    return NextResponse.json({ url }, { status: 201 });
  });
}
