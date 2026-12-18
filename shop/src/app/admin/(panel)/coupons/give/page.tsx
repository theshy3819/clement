import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CouponGiveForm } from "@/components/admin/CouponGiveForm";
import { adminBtn, PageHeader, TableSkeleton } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/server/admin/auth";
import { listGivableCoupons } from "@/lib/server/coupons";

export const metadata: Metadata = { title: "쿠폰 지급" };

export default function CouponGivePage() {
  return (
    <>
      <PageHeader
        title="쿠폰 지급"
        desc="[쿠폰 만들기]로 미리 만들어 둔 쿠폰을 필요할 때 회원에게 지급합니다. 같은 회원에게 여러 번 줄 수 있고, 안 쓴 쿠폰은 회원 상세에서 회수할 수 있습니다. 대표 관리자만 할 수 있습니다."
        action={
          <div className="flex gap-2">
            <Link href="/admin/coupons/new" className={adminBtn.outline}>
              새 쿠폰 만들기
            </Link>
            <Link href="/admin/coupons" className={adminBtn.outline}>
              쿠폰 목록
            </Link>
          </div>
        }
      />
      <Suspense fallback={<TableSkeleton rows={4} />}>
        <Body />
      </Suspense>
    </>
  );
}

async function Body() {
  await requireAdmin("owner");
  return <CouponGiveForm coupons={await listGivableCoupons()} />;
}