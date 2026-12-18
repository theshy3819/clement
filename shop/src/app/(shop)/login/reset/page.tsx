import type { Metadata } from "next";
import { Suspense } from "react";
import { ResetPasswordForm } from "@/components/account/AuthForms";
import { Container, PageTitle } from "@/components/shop/ui";

export const metadata: Metadata = { title: "비밀번호 재설정", referrer: "no-referrer", robots: { index: false } };

export default function ResetPasswordPage() {
  return (
    <Container size="narrow">
      <div className="mx-auto max-w-[420px] pb-16">
        <PageTitle sub="새로 쓸 비밀번호를 정해 주세요.">비밀번호 재설정</PageTitle>
        <Suspense fallback={null}>
          <ResetPasswordForm />
        </Suspense>
      </div>
    </Container>
  );
}
