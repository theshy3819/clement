import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { LoginForm } from "@/components/account/AuthForms";
import { Container, PageTitle } from "@/components/shop/ui";
import { kakaoEnabled } from "@/lib/server/customer/kakao";
import { getSettings } from "@/lib/server/settings";

export const metadata: Metadata = { title: "로그인" };

// 카카오 키는 요청 때 읽는다. 빌드 때 고정하면 빌드 환경에 키가 없을 때(Vercel Sensitive 변수) 버튼이 빠진 채로 굳는다
async function Form() {
  await connection();
  const { checkout } = await getSettings();
  return <LoginForm kakao={kakaoEnabled()} guestOrder={checkout.guestOrder} />;
}

export default function LoginPage() {
  return (
    <Container size="narrow">
      <div className="mx-auto max-w-[420px] pb-16">
        <PageTitle sub="회원이 되면 주문 내역을 한곳에서 확인할 수 있어요.">로그인</PageTitle>
        <Suspense fallback={null}>
          <Form />
        </Suspense>
      </div>
    </Container>
  );
}
