import type { Metadata } from "next";
import { Suspense } from "react";
import { SettingsBody } from "@/components/admin/SettingsScreen";
import { SettingsTabs } from "@/components/admin/SettingsTabs";
import { PageHeader, TableSkeleton } from "@/components/admin/ui";

export const metadata: Metadata = { title: "쇼핑몰 설정" };

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="쇼핑몰 설정" desc="결제수단, 배송비, 주문서, 회원가입 적립금, 후기 승인제, 이미지 변환을 관리합니다. 쇼핑몰 이름과 사업자 정보는 [기본 설정]에 있습니다." />
      <SettingsTabs active="/admin/settings" />
      <Suspense fallback={<TableSkeleton rows={6} />}>
        <SettingsBody only={["pay", "shipping", "checkout", "signupPoints", "reviews", "media"]} />
      </Suspense>
    </>
  );
}
