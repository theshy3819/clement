import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { BenefitForm } from "@/components/admin/BenefitForm";
import { newBenefitDraft } from "@/lib/benefit-draft";
import { PageHeader, TableSkeleton } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/server/admin/auth";
import { listCategoryOptions } from "@/lib/server/admin/products";

export const metadata: Metadata = { title: "혜택 만들기" };

export default function NewBenefitPage() {
  return (
    <>
      <Link href="/admin/benefits" className="mb-4 inline-block text-[13px] text-sub hover:text-ink">
        ← 고객 혜택
      </Link>
      <PageHeader title="혜택 만들기" />
      <Suspense fallback={<TableSkeleton rows={5} />}>
        <Body />
      </Suspense>
    </>
  );
}

async function Body() {
  await requireAdmin("products", "write");
  return <BenefitForm initial={newBenefitDraft()} categories={await listCategoryOptions()} />;
}
