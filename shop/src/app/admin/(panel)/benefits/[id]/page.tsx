import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { BenefitForm } from "@/components/admin/BenefitForm";
import { draftFrom } from "@/lib/benefit-draft";
import { PageHeader, TableSkeleton } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/server/admin/auth";
import { listCategoryOptions } from "@/lib/server/admin/products";
import { getAdminBenefit } from "@/lib/server/benefits";

export const metadata: Metadata = { title: "혜택 수정" };

export default function EditBenefitPage(props: PageProps<"/admin/benefits/[id]">) {
  return (
    <>
      <Link href="/admin/benefits" className="mb-4 inline-block text-[13px] text-sub hover:text-ink">
        ← 고객 혜택
      </Link>
      <PageHeader title="혜택 수정" />
      <Suspense fallback={<TableSkeleton rows={5} />}>
        <Body {...props} />
      </Suspense>
    </>
  );
}

async function Body({ params }: PageProps<"/admin/benefits/[id]">) {
  await requireAdmin("products", "write");
  const id = Number((await params).id);
  const b = Number.isInteger(id) && id > 0 ? await getAdminBenefit(id) : null;
  if (!b) notFound();
  return (
    <BenefitForm
      categories={await listCategoryOptions()}
      initial={draftFrom({
        id: b.id,
        name: b.name,
        active: b.active,
        startsAt: b.startsAt.toISOString(),
        endsAt: b.endsAt?.toISOString() ?? null,
        type: b.type === "amount" ? "amount" : "percent",
        value: b.value,
        unit: b.unit,
        rounding: b.rounding === "floor" ? "floor" : b.rounding === "ceil" ? "ceil" : "round",
        scope: (["all", "items", "exclude", "category"] as const).find((s) => s === b.scope) ?? "items",
        categoryIds: b.categoryIds,
        products: b.products,
      })}
    />
  );
}
