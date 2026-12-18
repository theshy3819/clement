import type { Metadata } from "next";
import { Suspense } from "react";
import { GradeManager } from "@/components/admin/GradeManager";
import { PageHeader, TableSkeleton } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/server/admin/auth";
import { listAdminGrades } from "@/lib/server/grades";

export const metadata: Metadata = { title: "회원 등급" };

export default function GradesPage() {
  return (
    <>
      <PageHeader title="회원 등급" desc="구매 실적에 따라 회원 등급을 나누고, 등급마다 할인율과 구매 적립률을 정합니다." />
      <Suspense fallback={<TableSkeleton rows={4} />}>
        <Grades />
      </Suspense>
    </>
  );
}

async function Grades() {
  const admin = await requireAdmin("members");
  const rows = await listAdminGrades();
  // 등급에는 할인·적립이 걸려 있어 만들고 고치는 일은 대표 관리자만 한다 (쿠폰·적립금과 같다)
  return <GradeManager rows={rows} editable={admin.role === "owner"} />;
}
