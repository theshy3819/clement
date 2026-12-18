import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { KeywordImport } from "@/components/admin/KeywordImport";
import { PageHeader, TableSkeleton } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/server/admin/auth";

export const metadata: Metadata = { title: "상품 검색어 일괄 설정" };

export default function ProductKeywordsPage() {
  return (
    <>
      <Link href="/admin/products" className="mb-4 inline-block text-[13px] text-sub hover:text-ink">
        ← 상품 목록
      </Link>
      <PageHeader
        title="상품 검색어 일괄 설정"
        desc="CSV 파일을 올리면 상품코드가 같은 상품에 검색어를 넣습니다. 검색어는 쇼핑몰 화면에 보이지 않고, 고객이 검색할 때만 쓰입니다."
      />
      <Suspense fallback={<TableSkeleton rows={4} />}>
        <Gate />
      </Suspense>
    </>
  );
}

async function Gate() {
  await requireAdmin("products", "write");
  return <KeywordImport />;
}
