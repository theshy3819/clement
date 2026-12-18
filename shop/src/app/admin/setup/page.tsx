import type { Metadata } from "next";
import { and, count, eq, isNull } from "drizzle-orm";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { SetupWizard } from "@/components/admin/setup/SetupWizard";
import { isSetupStep, type SetupStep } from "@/lib/setup-steps";
import { db, schema } from "@/lib/db";
import { getAdmin } from "@/lib/server/admin/auth";
import { hasAnyAdmin, setupTokenMode } from "@/lib/server/admin/setup";
import { PASSWORD_MIN_LENGTH } from "@/lib/server/password";
import { CARRIERS, DEFAULT_SETTINGS, getSettingsState } from "@/lib/server/settings";

export const metadata: Metadata = { title: "쇼핑몰 시작하기" };

/**
 * 첫 실행 설치 마법사.
 * - 관리자 계정이 하나도 없으면: 대표 계정 만들기 (SETUP_TOKEN 으로 보호)
 * - 계정이 있으면: 대표로 로그인한 사람만 나머지 단계(쇼핑몰·사업자·배송·결제·첫 상품)를 이어서 한다.
 *   로그인하지 않았으면 로그인 화면으로, 직원이면 관리자 홈으로 보낸다.
 */
export default function SetupPage(props: PageProps<"/admin/setup">) {
  return (
    <Suspense fallback={<Loading />}>
      <Setup {...props} />
    </Suspense>
  );
}

function Loading() {
  return (
    <div role="status" aria-label="불러오는 중" className="mx-auto w-full max-w-[680px] space-y-3 px-4 pt-10">
      <div className="h-4 w-28 animate-pulse rounded bg-[#e9e9ec]" />
      <div className="h-1 animate-pulse rounded-full bg-[#e9e9ec]" />
      <div className="h-[420px] animate-pulse rounded-2xl bg-white" />
    </div>
  );
}

async function Setup({ searchParams }: PageProps<"/admin/setup">) {
  await connection();
  if (!(await hasAnyAdmin())) return <SetupWizard key="account" mode="account" tokenMode={setupTokenMode()} minPassword={PASSWORD_MIN_LENGTH} />;

  const admin = await getAdmin();
  if (!admin) redirect("/admin/login");
  if (admin.role !== "owner") redirect("/admin?denied=owner");

  const raw = (await searchParams).step;
  const step = typeof raw === "string" && isSetupStep(raw) ? raw : "shop";
  const { categories, products } = schema;
  const [{ settings }, cats, [prods]] = await Promise.all([
    getSettingsState(),
    db.select({ id: categories.id, name: categories.name }).from(categories).where(isNull(categories.parentId)).orderBy(categories.sort, categories.name),
    db
      .select({ n: count() })
      .from(products)
      .where(and(eq(products.status, "active"), isNull(products.deletedAt))),
  ]);
  return (
    <SetupWizard
      key="shop"
      mode="shop"
      adminName={admin.name}
      initial={settings}
      defaultShopName={DEFAULT_SETTINGS.shopName}
      carriers={CARRIERS.map((c) => c.name)}
      categories={cats}
      productCount={prods.n}
      initialStep={step as SetupStep}
    />
  );
}
