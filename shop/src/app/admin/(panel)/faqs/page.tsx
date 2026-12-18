import type { Metadata } from "next";
import { Suspense } from "react";
import { FaqManager } from "@/components/admin/FaqManager";
import { PageHeader, TableSkeleton } from "@/components/admin/ui";
import { can } from "@/lib/admin-permissions";
import { requireAdmin } from "@/lib/server/admin/auth";
import { listAdminFaqs } from "@/lib/server/content";

export const metadata: Metadata = { title: "자주 묻는 질문" };

export default function FaqsPage() {
  return (
    <>
      <PageHeader title="자주 묻는 질문" desc="쇼핑몰 자주 묻는 질문(/faq)에 보이는 글입니다. 분류별로 묶여 정한 순서대로 나옵니다. '메인 화면에도 보이기'를 켠 글은 메인 화면의 FAQ 구역에도 나옵니다." />
      <Suspense fallback={<TableSkeleton />}>
        <Body />
      </Suspense>
    </>
  );
}

async function Body() {
  const admin = await requireAdmin("content");
  const rows = await listAdminFaqs();
  return (
    <FaqManager
      editable={can(admin, "content", "write")}
      rows={rows.map((r) => ({ id: r.id, category: r.category, question: r.question, answer: r.answer, featured: r.featured, sortOrder: r.sortOrder, active: r.active }))}
    />
  );
}