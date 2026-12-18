import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireCustomerApi } from "@/lib/server/customer/auth";
import { handle } from "@/lib/server/errors";
import { assertSameOrigin, readJson } from "@/lib/server/http";
import { markInquiryAnswersSeen } from "@/lib/server/inquiries";
import { markQuestionAnswersSeen } from "@/lib/server/questions";

const input = z.object({
  kind: z.enum(["inquiries", "questions"]),
  ids: z.array(z.number().int().positive()).min(1).max(100),
});

/** 답변을 읽었다고 남긴다 (마이페이지 문의 목록에 답변이 보였을 때 화면이 부른다). 본인 문의만 바뀐다 */
export async function POST(req: NextRequest) {
  return handle(async () => {
    assertSameOrigin(req);
    const me = await requireCustomerApi();
    const { kind, ids } = input.parse(await readJson(req));
    const seen = kind === "inquiries" ? await markInquiryAnswersSeen(me.id, ids) : await markQuestionAnswersSeen(me.id, ids);
    return NextResponse.json({ ok: true, seen });
  });
}
