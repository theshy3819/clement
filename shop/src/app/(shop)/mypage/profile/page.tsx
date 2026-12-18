import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { PasswordForm, ProfileForm, WithdrawForm } from "@/components/account/ProfileForms";
import { Container, PageTitle, Skeleton } from "@/components/shop/ui";
import { kstDate } from "@/lib/format";
import { getCustomer } from "@/lib/server/customer/auth";

export const metadata: Metadata = { title: "내 정보 수정" };

export default function ProfilePage() {
  return (
    <Container size="narrow">
      <Link href="/mypage" className="mt-6 inline-block text-[13px] text-sub hover:text-ink">
        ← 마이페이지
      </Link>
      <PageTitle>내 정보 수정</PageTitle>
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Profile />
      </Suspense>
    </Container>
  );
}

async function Profile() {
  const me = await getCustomer();
  if (!me) redirect("/login?next=/mypage/profile");
  return (
    <div className="space-y-5 pb-16">
      <ProfileForm initial={{ email: me.email, name: me.name, phone: me.phone, nickname: me.nickname, marketing: { email: me.marketing.email ? kstDate(me.marketing.email) : null, sms: me.marketing.sms ? kstDate(me.marketing.sms) : null } }} />
      {/* 이메일 없이 카카오로 가입한 계정은 이메일 로그인을 할 수 없으므로 비밀번호도 만들지 않는다 */}
      {(me.hasPassword || me.email) && <PasswordForm hasPassword={me.hasPassword} />}
      <div className="text-right">
        <WithdrawForm hasPassword={me.hasPassword} />
      </div>
    </div>
  );
}
