import type { Metadata } from "next";
import { ForgotPasswordForm } from "@/components/account/AuthForms";
import { Container, PageTitle } from "@/components/shop/ui";

export const metadata: Metadata = { title: "비밀번호 찾기" };

export default function ForgotPasswordPage() {
  return (
    <Container size="narrow">
      <div className="mx-auto max-w-[420px] pb-16">
        <PageTitle sub="가입한 이메일로 비밀번호 재설정 링크를 보내 드려요.">비밀번호 찾기</PageTitle>
        <ForgotPasswordForm />
      </div>
    </Container>
  );
}
