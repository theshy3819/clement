import { after, NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { LARGE_UPLOAD_MAX_BYTES } from "@/lib/image";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { badRequest, handle } from "@/lib/server/errors";
import { adminEncodeOptions } from "@/lib/server/media";
import { cleanupTmpUploads, finishLargeUpload, startLargeUpload } from "@/lib/server/uploads";

// 4MB 가 넘는 사진(대개 GIF) 올리기. Vercel 이 요청 하나를 4.5MB 까지만 받으므로 파일은 브라우저가 저장소로 바로 올린다.
//   POST { size }  → { path, uploadUrl }  한 번만 쓸 수 있는 업로드 주소. 저장소를 쓰지 않는 개발 환경이면 { uploadUrl: null }
//   PUT  { path }  → { url }              올라온 파일을 보통 업로드와 똑같이 변환·저장 (src/lib/server/uploads.ts)
// 올리다 만 임시 파일(tmp/)은 다음 큰 업로드 때 응답을 보낸 뒤 치운다 (1시간 넘은 것만).

/** 큰 GIF 는 받아서 변환하는 데 시간이 걸린다 */
export const maxDuration = 120;

const PERMISSIONS = ["products", "content", "display"] as const;

export async function POST(req: NextRequest) {
  return handle(async () => {
    await requireAdminApi(req, [...PERMISSIONS]);
    const { size } = z.object({ size: z.number().int().positive() }).parse(await req.json().catch(() => null));
    if (size > LARGE_UPLOAD_MAX_BYTES) throw badRequest(`이미지는 ${LARGE_UPLOAD_MAX_BYTES / 1024 / 1024}MB 이하만 올릴 수 있습니다.`);
    const started = await startLargeUpload();
    if (started) after(() => cleanupTmpUploads().then(() => undefined));
    return NextResponse.json(started ?? { path: null, uploadUrl: null });
  });
}

export async function PUT(req: NextRequest) {
  return handle(async () => {
    const admin = await requireAdminApi(req, [...PERMISSIONS]);
    const { path } = z.object({ path: z.string().max(100) }).parse(await req.json().catch(() => null));
    const { url, size } = await finishLargeUpload(path, await adminEncodeOptions());
    await audit(admin.id, "upload.image", url, { size, large: true });
    return NextResponse.json({ url }, { status: 201 });
  });
}
