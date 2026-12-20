import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { CouponForm, EMPTY_COUPON } from "@/components/admin/CouponForm";
import { PageHeader, TableSkeleton } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/server/admin/auth";
import { listCategoryOptions } from "@/lib/server/admin/products";

export const metadata: Metadata = { title: "새 쿠폰" };

export default function NewCouponPage() {
  return (
    <>
      <Link href="/admin/coupons" className="mb-4 inline-block text-[13px] text-sub hover:text-ink">
        ← 쿠폰 목록
      </Link>
      <PageHeader title="새 쿠폰" />
      <Suspense fallback={<TableSkeleton rows={6} />}>
        <Body />
      </Suspense>
    </>
  );
}

async function Body() {
  const admin = await requireAdmin("coupons");
  if (admin.role !== "owner") redirect("/admin/coupons");
  return <CouponForm initial={EMPTY_COUPON} categories={await listCategoryOptions()} />;
}
