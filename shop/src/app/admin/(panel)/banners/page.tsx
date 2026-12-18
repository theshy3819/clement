import type { Metadata } from "next";
import { Suspense } from "react";
import { BannerList } from "@/components/admin/BannerList";
import { PageHeader, TableSkeleton } from "@/components/admin/ui";

export const metadata: Metadata = { title: "메인 슬라이드" };

export default function BannersPage() {
  return (
    <>
      <PageHeader title="메인 슬라이드" desc="메인 화면 맨 위 슬라이드입니다. 노출 기간을 정하면 그 시간에 맞춰 바뀝니다(몇 분 안에 반영). 띠 배너·푸터 위 배너·갤러리 카드는 [배너 관리]에 있습니다." />
      <Suspense fallback={<TableSkeleton />}>
        <BannerList only={["hero"]} />
      </Suspense>
    </>
  );
}
