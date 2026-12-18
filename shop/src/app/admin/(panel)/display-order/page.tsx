import type { Metadata } from "next";
import Form from "next/form";
import { Suspense } from "react";
import { CategoryCascade } from "@/components/admin/CategoryCascade";
import { DisplayOrderEditor } from "@/components/admin/DisplayOrderEditor";
import { adminBtn, PageHeader, TableSkeleton } from "@/components/admin/ui";
import { categoryNodes } from "@/lib/admin-category-nodes";
import { can } from "@/lib/admin-permissions";
import { describeAutoRule } from "@/lib/category-auto-rule";
import { requireAdmin } from "@/lib/server/admin/auth";
import { listAdminCategories } from "@/lib/server/admin/categories";
import { listCategoryDisplay } from "@/lib/server/admin/category-pins";
import { getSettings } from "@/lib/server/settings";

export const metadata: Metadata = { title: "분류 진열 순서" };

export default function DisplayOrderPage(props: PageProps<"/admin/display-order">) {
  return (
    <>
      <PageHeader
        title="분류 진열 순서"
        desc="분류 목록(추천순)에서 맨 앞에 올 상품과 순서를 고정합니다. 고정 안 한 상품은 그 뒤에 기본 순서대로 옵니다. 품절 상품은 고정했더라도 쇼핑몰에서는 맨 뒤에 나옵니다(품절끼리는 이 순서대로). 고객이 가격순 등으로 정렬을 바꾸면 고정 순서는 쓰지 않습니다. 상위 분류와 하위 분류의 순서는 따로 정합니다. 상품을 수정·저장해도 고정 순서는 그대로 남습니다."
      />
      <Suspense fallback={<TableSkeleton />}>
        <Body {...props} />
      </Suspense>
    </>
  );
}

async function Body({ searchParams }: PageProps<"/admin/display-order">) {
  const admin = await requireAdmin("display");
  const sp = await searchParams;
  const [categories, settings] = await Promise.all([listAdminCategories(), getSettings()]);
  const tree = categoryNodes(categories);
  const category = (Array.isArray(sp.category) ? sp.category[0] : sp.category) || tree[0]?.id || "";
  const rows = category ? await listCategoryDisplay(category) : null;
  const autoRule = categories.flatMap((c) => [c, ...c.children]).find((c) => c.id === category)?.autoRule ?? null;
  return (
    <div className="space-y-4">
      <Form key={category} action="/admin/display-order" className="flex flex-wrap gap-2">
        <CategoryCascade tree={tree} name="category" defaultValue={category} required />
        <button className={adminBtn.primary}>불러오기</button>
      </Form>
      {autoRule && (
        <div className="rounded-xl border border-line bg-white px-5 py-4 text-[13px] leading-6 text-sub">
          <p className="font-bold text-ink">자동 규칙 분류입니다: {describeAutoRule(autoRule, (id) => settings.badges.find((b) => b.id === id)?.label ?? id)}</p>
          <p className="mt-1">
            이 분류에 직접 넣은 상품이 먼저 나오고, 규칙에 맞는 상품이 그 뒤에 이어집니다. 순서를 바꾸고 싶은 상품을 위·아래나 N번으로 옮긴 뒤 <b className="text-ink">순서 저장</b>을 누르면 그 자리까지 <b className="text-ink">고정</b>되어 맨 앞에
            나옵니다. 규칙은 <a href="/admin/categories" className="font-semibold text-ink underline">분류 관리</a>에서 바꿉니다.
          </p>
        </div>
      )}
      {rows ? (
        <DisplayOrderEditor
          // 분류 고르기 폼(key=category)과 겹치지 않게 앞에 editor: 를 붙인다 (상품이 0개면 같은 key 가 된다)
          key={`editor:${category}:${rows.map((r) => `${r.id}:${r.pin ?? ""}`).join(",")}`}
          categoryId={category}
          editable={can(admin, "display", "write")}
          initial={rows.map((r) => ({ id: r.id, name: r.name, price: r.price, salePrice: r.salePrice, status: r.status, imageUrl: r.imageUrl, tone: r.tone, pinned: r.pin !== null, soldOut: r.soldOut }))}
        />
      ) : (
        <p className="text-[13px] text-sub">분류를 고르세요.</p>
      )}
    </div>
  );
}
