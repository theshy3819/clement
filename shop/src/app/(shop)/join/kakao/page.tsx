import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { KakaoSignupForm } from "@/components/account/AuthForms";
import { Container, PageTitle, Skeleton } from "@/components/shop/ui";
import { getCustomer } from "@/lib/server/customer/auth";
import { pendingKakaoSignup } from "@/lib/server/customer/kakao";

export const metadata: Metadata = { title: "카카오로 가입하기", robots: { index: false } };

export default function KakaoJoinPage() {
  return (
    <Container size="narrow">
      <div className="mx-auto max-w-[420px] pb-16">
        <PageTitle sub="카카오 계정 확인이 끝났어요. 아래 정보만 확인하면 가입이 완료됩니다.">카카오로 가입하기</PageTitle>
        <Suspense fallback={<Skeleton className="h-96" />}>
          <Body />
        </Suspense>
      </div>
    </Container>
  );
}

async function Body() {
  if (await getCustomer()) redirect("/mypage");
  const pending = await pendingKakaoSignup();
  if (!pending) redirect("/login?error=kakao");
  return <KakaoSignupForm initial={pending} />;
}
