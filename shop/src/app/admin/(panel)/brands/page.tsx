import type { Metadata } from "next";
import { Suspense } from "react";
import { BrandManager } from "@/components/admin/BrandManager";
import { PageHeader, TableSkeleton } from "@/components/admin/ui";
import { can } from "@/lib/admin-permissions";
import { requireAdmin } from "@/lib/server/admin/auth";
import { listCategoryOptions } from "@/lib/server/admin/products";
import { adminListBrands } from "@/lib/server/brands";

export const metadata: Metadata = { title: "브랜드 노출관리" };

export default function BrandsPage() {
  return (
    <>
      <PageHeader
        title="브랜드 노출관리"
        desc="상품 수정 화면의 '브랜드'에 적은 이름들입니다. [정보 수정]에서 로고·소개·이름을, [상품 등록]에서 이 브랜드 상품을 고를 수 있습니다. 노출을 끄면 브랜드 모아보기(/brand)에서만 빠지고, 상품 판매·진열에는 영향이 없습니다."
      />
      <Suspense fallback={<TableSkeleton />}>
        <Body />
      </Suspense>
    </>
  );
}

async function Body() {
  const admin = await requireAdmin("display");
  const [brands, categories] = await Promise.all([adminListBrands(), listCategoryOptions()]);
  // 노출 설정을 저장하면 서버 값으로 다시 맞춘다 (이름·로고만 바뀌면 열어 둔 칸을 유지)
  const key = brands
    .filter((b) => !b.visible)
    .map((b) => b.name)
    .join("|");
  return <BrandManager key={key} brands={brands} categories={categories} editable={can(admin, "display", "write")} />;
}
