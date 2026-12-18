import type { Metadata } from "next";
import { Suspense } from "react";
import { StaffManager } from "@/components/admin/StaffManager";
import { PageHeader, TableSkeleton } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/server/admin/auth";
import { listAdmins } from "@/lib/server/admin/staff";

export const metadata: Metadata = { title: "직원 관리" };

export default function StaffPage() {
  return (
    <>
      <PageHeader
        title="직원 관리"
        desc="직원 계정과 메뉴별 권한(없음·보기·관리)을 정합니다. 환불 금액 확정, 적립금·쿠폰 지급, 쇼핑몰 설정 저장은 권한과 상관없이 대표만 할 수 있습니다."
      />
      <Suspense fallback={<TableSkeleton />}>
        <Staff />
      </Suspense>
    </>
  );
}

async function Staff() {
  await requireAdmin("owner");
  const rows = await listAdmins();
  // 잠김 여부는 화면을 그리는 시점 기준
  const now = new Date();
  return (
    <StaffManager
      rows={rows.map((r) => ({
        id: r.id,
        email: r.email,
        name: r.name,
        role: r.role,
        permissions: r.permissions,
        active: r.active,
        locked: !!r.lockedUntil && r.lockedUntil > now,
        lastLoginAt: r.lastLoginAt?.toISOString() ?? null,
      }))}
    />
  );
}
