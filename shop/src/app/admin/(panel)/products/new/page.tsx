import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ProductForm } from "@/components/admin/ProductForm";
import { PageHeader, TableSkeleton } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/server/admin/auth";
import { listCategoryOptions } from "@/lib/server/admin/products";
import { getDetailBlocks } from "@/lib/server/content";
import { getSettings } from "@/lib/server/settings";

export const metadata: Metadata = { title: "상품 등록" };

export default function NewProductPage() {
  return (
    <>
      <Link href="/admin/products" className="mb-4 inline-block text-[13px] text-sub hover:text-ink">
        ← 상품 목록
      </Link>
      <PageHeader title="상품 등록" />
      <Suspense fallback={<TableSkeleton rows={6} />}>
        <NewProduct />
      </Suspense>
    </>
  );
}

async function NewProduct() {
  await requireAdmin("products", "write");
  const [categories, detailBlocks, settings] = await Promise.all([listCategoryOptions(), getDetailBlocks(), getSettings()]);
  return <ProductForm categories={categories} detailBlocks={detailBlocks} phrases={settings.productPhrases} kinds={settings.productKinds} badgeOptions={settings.badges.map((b) => ({ id: b.id, label: b.label }))} />;
}
