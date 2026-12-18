import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { AuthCard } from "@/components/admin/AdminBrand";
import { AdminForgotForm } from "@/components/admin/LoginForm";
import { mailConfigured } from "@/lib/server/mail/send";

export const metadata: Metadata = { title: "비밀번호 찾기" };

export default function AdminForgotPage() {
  return (
    <AuthCard title="비밀번호 찾기" desc="관리자 계정 이메일로 비밀번호를 다시 정할 수 있는 링크를 보내 드립니다.">
      <Suspense fallback={null}>
        <MailNotice />
      </Suspense>
      <AdminForgotForm />
    </AuthCard>
  );
}

/** 메일 발송이 설정돼 있지 않으면 링크가 가지 않는다. 계정과 무관한 서버 상태라 그대로 알려 준다 */
async function MailNotice() {
  await connection();
  if (mailConfigured() || process.env.NODE_ENV !== "production") return null;
  return (
    <p role="status" className="mb-4 rounded-lg bg-[#fff9e9] px-3 py-2.5 text-[12px] leading-5 text-[#8a5a00]">
      이 쇼핑몰은 아직 메일 발송이 설정되지 않아 링크를 보낼 수 없습니다. 서버 환경변수에 메일 발송 키와 보내는 주소를 넣은 뒤 다시 시도하거나, 다른 대표 관리자에게 비밀번호 재설정을 요청해 주세요.
    </p>
  );
}
