import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ReviewImport } from "@/components/admin/ReviewImport";
import { PageHeader, TableSkeleton } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/server/admin/auth";
import { listReviewImportBatches } from "@/lib/server/admin/review-import";

export const metadata: Metadata = { title: "이전 후기 가져오기" };

export default function ReviewImportPage() {
  return (
    <>
      <Link href="/admin/reviews" className="mb-4 inline-block text-[13px] text-sub hover:text-ink">
        ← 후기 목록
      </Link>
      <PageHeader
        title="이전 후기 가져오기"
        desc="다른 쇼핑몰에서 운영하던 때 고객이 남긴 후기를 파일로 옮겨 옵니다. 상품코드가 같은 상품에 후기를 넣고 사진도 함께 옮기며, 틀린 줄은 건너뛰고 나머지를 가져옵니다."
      />
      <Suspense fallback={<TableSkeleton rows={4} />}>
        <Gate />
      </Suspense>
    </>
  );
}

async function Gate() {
  await requireAdmin("reviews", "write");
  return <ReviewImport batches={await listReviewImportBatches()} />;
}
