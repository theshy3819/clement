import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { SignupForm } from "@/components/account/AuthForms";
import { Container, PageTitle } from "@/components/shop/ui";
import { kakaoEnabled } from "@/lib/server/customer/kakao";

export const metadata: Metadata = { title: "회원가입" };

// 카카오 키는 요청 때 읽는다. 빌드 때 고정하면 빌드 환경에 키가 없을 때(Vercel Sensitive 변수) 버튼이 빠진 채로 굳는다
async function Form() {
  await connection();
  return <SignupForm kakao={kakaoEnabled()} />;
}

export default function JoinPage() {
  return (
    <Container size="narrow">
      <div className="mx-auto max-w-[420px] pb-16">
        <PageTitle>회원가입</PageTitle>
        <Suspense fallback={null}>
          <Form />
        </Suspense>
      </div>
    </Container>
  );
}
