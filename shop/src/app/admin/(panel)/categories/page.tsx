import type { Metadata } from "next";
import { Suspense } from "react";
import { CategoryManager } from "@/components/admin/CategoryManager";
import { PageHeader, TableSkeleton } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/server/admin/auth";
import { listAdminCategories } from "@/lib/server/admin/categories";
import { getSettings } from "@/lib/server/settings";

export const metadata: Metadata = { title: "분류 관리" };

export default function CategoriesPage() {
  return (
    <>
      <PageHeader title="분류 관리" desc="쇼핑몰 메뉴에 보이는 분류입니다. 대분류 > 소분류 2단계까지 만들 수 있고, 대분류 화면에는 소분류 상품도 함께 보입니다. 자동 규칙을 걸면 조건에 맞는 상품이 저절로 모입니다 (예: 할인 상품, 새로 등록한 상품)." />
      <Suspense fallback={<TableSkeleton rows={6} />}>
        <Body />
      </Suspense>
    </>
  );
}

async function Body() {
  await requireAdmin("products");
  const [tree, settings] = await Promise.all([listAdminCategories(), getSettings()]);
  return <CategoryManager tree={tree} badges={settings.badges.map((b) => ({ id: b.id, label: b.label }))} />;
}
