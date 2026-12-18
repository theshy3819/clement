import type { Metadata } from "next";
import { Suspense } from "react";
import { AccountForm } from "@/components/admin/AccountForm";
import { PageHeader, TableSkeleton } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/server/admin/auth";

export const metadata: Metadata = { title: "내 계정" };

export default function AccountPage() {
  return (
    <>
      <PageHeader title="내 계정" desc="이름과 비밀번호를 바꿉니다." />
      <Suspense fallback={<TableSkeleton rows={3} />}>
        <Account />
      </Suspense>
    </>
  );
}

async function Account() {
  const admin = await requireAdmin();
  return <AccountForm name={admin.name} email={admin.email} />;
}
