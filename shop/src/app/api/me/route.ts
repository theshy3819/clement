import { NextResponse, type NextRequest } from "next/server";
import { getCustomer, requireCustomerApi, updateProfile, withdraw } from "@/lib/server/customer/auth";
import { profileSchema, withdrawSchema } from "@/lib/server/customer/validation";
import { handle } from "@/lib/server/errors";
import { displayGradeOf } from "@/lib/server/grades";
import { assertSameOrigin, readJson } from "@/lib/server/http";
import { unseenInquiryAnswerCount } from "@/lib/server/inquiries";
import { unseenQuestionAnswerCount } from "@/lib/server/questions";

/** 로그인 상태 확인 (헤더·주문서 자동 입력용). 로그인하지 않았으면 { customer: null }. newAnswers = 아직 읽지 않은 문의 답변 수 */
export async function GET() {
  return handle(async () => {
    const c = await getCustomer();
    const newAnswers = c ? (await unseenInquiryAnswerCount(c.id)) + (await unseenQuestionAnswerCount(c.id)) : 0;
    // grade: 할인율이 있는 등급만 (상품 화면·목록의 등급가 표시용 — lib/client/my-grade.ts). 없으면 null
    const grade = await displayGradeOf(c?.id);
    return NextResponse.json(
      { customer: c ? { name: c.name, email: c.email, phone: c.phone, marketingAgreed: c.marketingAgreed, newAnswers, grade } : null },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  });
}

/** 내 정보 수정 */
export async function PATCH(req: NextRequest) {
  return handle(async () => {
    assertSameOrigin(req);
    const c = await requireCustomerApi();
    await updateProfile(c.id, profileSchema.parse(await readJson(req)));
    return NextResponse.json({ ok: true });
  });
}

/** 회원 탈퇴 (비밀번호 확인) */
export async function DELETE(req: NextRequest) {
  return handle(async () => {
    assertSameOrigin(req);
    const c = await requireCustomerApi();
    await withdraw(c.id, withdrawSchema.parse(await readJson(req)).password);
    return NextResponse.json({ ok: true });
  });
}
