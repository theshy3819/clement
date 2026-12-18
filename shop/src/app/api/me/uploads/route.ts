import { NextResponse, type NextRequest } from "next/server";
import { requireCustomerApi } from "@/lib/server/customer/auth";
import { badRequest, handle } from "@/lib/server/errors";
import { assertSameOrigin } from "@/lib/server/http";
import { limit } from "@/lib/server/rate-limit";
import { saveImage } from "@/lib/server/uploads";

/** 회원 리뷰 사진 업로드 (multipart/form-data, 필드명 file) */
export async function POST(req: NextRequest) {
  return handle(async () => {
    assertSameOrigin(req);
    const me = await requireCustomerApi();
    // 사진 변환은 무겁고 저장 공간을 쓴다. 후기·문의 한 건에 5장이므로 한 시간 60장이면 넉넉하다
    await limit(`upload:${me.id}`, 60, 3_600_000, "사진을 너무 많이 올리셨습니다. 잠시 후 다시 시도해 주세요.");
    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) throw badRequest("사진을 선택하세요.");
    return NextResponse.json({ url: await saveImage(file) }, { status: 201 });
  });
}
