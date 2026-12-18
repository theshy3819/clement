import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { CouponForm, type CouponFormValue } from "@/components/admin/CouponForm";
import { PageHeader, TableSkeleton } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/server/admin/auth";
import { listCategoryOptions } from "@/lib/server/admin/products";
import { getAdminCoupon } from "@/lib/server/coupons";
import { toKstInput } from "@/lib/kst-input";

export const metadata: Metadata = { title: "쿠폰 수정" };

export default function EditCouponPage(props: PageProps<"/admin/coupons/[id]">) {
  return (
    <>
      <Link href="/admin/coupons" className="mb-4 inline-block text-[13px] text-sub hover:text-ink">
        ← 쿠폰 목록
      </Link>
      <Suspense fallback={<TableSkeleton rows={6} />}>
        <Body {...props} />
      </Suspense>
    </>
  );
}

async function Body({ params }: PageProps<"/admin/coupons/[id]">) {
  const admin = await requireAdmin("coupons");
  if (admin.role !== "owner") redirect("/admin/coupons");
  const id = Number((await params).id);
  const data = Number.isInteger(id) && id > 0 ? await getAdminCoupon(id) : null;
  if (!data) notFound();
  const { c } = data;
  const s = (n: number) => String(n);
  const initial: CouponFormValue = {
    name: c.name,
    description: c.description,
    active: c.active,
    kind: c.kind,
    value: s(c.value),
    maxDiscount: c.maxDiscount ? s(c.maxDiscount) : "",
    truncUnit: s(c.truncUnit),
    issueType: c.issueType as CouponFormValue["issueType"],
    targetMode: c.targetMode as CouponFormValue["targetMode"],
    targets: data.targets,
    cond: (c.cond ?? "join") as CouponFormValue["cond"],
    condQty: s(c.condQty),
    downMode: c.downMode as CouponFormValue["downMode"],
    inactiveDays: s(c.inactiveDays),
    reissue: c.reissue,
    regMonths: s(c.regMonths),
    regDay: s(c.regDay),
    regHour: s(c.regHour),
    regMinute: s(c.regMinute),
    regQty: s(c.regQty),
    showAt: toKstInput(c.showAt),
    code: c.code ?? "",
    issueLimit: c.issueLimit !== null ? s(c.issueLimit) : "",
    issueUntil: toKstInput(c.issueUntil).slice(0, 10),
    periodMode: c.periodMode as CouponFormValue["periodMode"],
    startsAt: toKstInput(c.startsAt),
    endsAt: toKstInput(c.endsAt),
    validDays: s(c.validDays),
    scope: c.scope as CouponFormValue["scope"],
    productMode: c.productMode as CouponFormValue["productMode"],
    products: data.products,
    categoryMode: c.categoryMode as CouponFormValue["categoryMode"],
    categoryIds: c.categoryIds,
    minMode: c.minMode as CouponFormValue["minMode"],
    minOrder: c.minOrder ? s(c.minOrder) : "",
    calcBase: c.calcBase as CouponFormValue["calcBase"],
    sameLimit: s(c.sameLimit),
    payMethods: c.payMethods,
  };
  return (
    <>
      <PageHeader title={c.name} desc={`쿠폰 #${c.id}`} />
      <CouponForm key={c.id} id={c.id} initial={initial} categories={await listCategoryOptions()} targetDone={!!c.targetIssuedAt} />
    </>
  );
}
