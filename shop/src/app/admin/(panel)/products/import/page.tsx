import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ProductImport } from "@/components/admin/ProductImport";
import { PageHeader, TableSkeleton } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/server/admin/auth";

export const metadata: Metadata = { title: "상품 엑셀 일괄 등록" };

export default function ProductImportPage() {
  return (
    <>
      <Link href="/admin/products" className="mb-4 inline-block text-[13px] text-sub hover:text-ink">
        ← 상품 목록
      </Link>
      <PageHeader title="상품 엑셀 일괄 등록" desc="엑셀 양식에 상품을 적고 사진과 함께 올리면 한 번에 등록합니다. 하나라도 틀리면 아무것도 등록하지 않습니다." />
      <Suspense fallback={<TableSkeleton rows={4} />}>
        <Gate />
      </Suspense>
    </>
  );
}

async function Gate() {
  await requireAdmin("products", "write");
  return <ProductImport />;
}
