import type { Metadata } from "next";
import { Suspense } from "react";
import { BannerList } from "@/components/admin/BannerList";
import { PageHeader, TableSkeleton } from "@/components/admin/ui";

export const metadata: Metadata = { title: "배너 관리" };

export default function FixedBannersPage() {
  return (
    <>
      <PageHeader title="배너 관리" desc="메인 화면의 띠 배너, 모든 화면 아래의 푸터 위 배너, 메인 갤러리 카드입니다. 노출 기간을 정하면 그 시간에 맞춰 바뀝니다(몇 분 안에 반영). 맨 위 슬라이드는 [메인 슬라이드]에 있습니다." />
      <Suspense fallback={<TableSkeleton />}>
        <BannerList only={["strip", "footer", "lookbook"]} />
      </Suspense>
    </>
  );
}
