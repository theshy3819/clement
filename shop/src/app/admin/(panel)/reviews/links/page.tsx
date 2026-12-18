import type { Metadata } from "next";
import { Suspense } from "react";
import { can } from "@/lib/admin-permissions";
import { ReviewLinkManager } from "@/components/admin/ReviewLinkManager";
import { PageHeader, TableSkeleton } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/server/admin/auth";
import { listCategoryOptions } from "@/lib/server/admin/products";
import { listLinkGroups } from "@/lib/server/reviews";

export const metadata: Metadata = { title: "후기 연결" };

export default function ReviewLinksPage() {
  return (
    <>
      <PageHeader
        title="후기 연결"
        desc="묶은 상품끼리 후기를 함께 보여 줍니다 (색상만 다른 같은 상품 등). 후기는 원래 상품에 그대로 있고, 상품 상세의 후기 목록·사진 후기·후기 수·별점이 묶인 상품 전체 기준이 됩니다. 한 상품이 여러 연결에 들어 있으면 모두 합칩니다."
      />
      <Suspense fallback={<TableSkeleton rows={4} />}>
        <Body />
      </Suspense>
    </>
  );
}

async function Body() {
  const admin = await requireAdmin("reviews");
  const [groups, categories] = await Promise.all([listLinkGroups(), listCategoryOptions()]);
  return <ReviewLinkManager groups={groups} categories={categories} editable={can(admin, "reviews", "write")} />;
}
