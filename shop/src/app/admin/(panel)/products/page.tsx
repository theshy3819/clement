import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ProductSearch } from "@/components/admin/ProductSearch";
import { ProductTable } from "@/components/admin/ProductTable";
import { can } from "@/lib/admin-permissions";
import { categoryNodes } from "@/lib/admin-category-nodes";
import { parseProductFilter } from "@/lib/admin-product-filter";
import { productFilterQuery, productListQuery } from "@/lib/admin-product-list";
import { parseProductSort } from "@/lib/admin-product-sort";
import { adminBtn, PageHeader, Pagination, TableSkeleton } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/server/admin/auth";
import { listAdminCategories } from "@/lib/server/admin/categories";
import { countTrashedProducts, listAdminProducts, listCategoryOptions } from "@/lib/server/admin/products";
import { getSettings } from "@/lib/server/settings";

export const metadata: Metadata = { title: "상품 관리" };

export default function AdminProductsPage(props: PageProps<"/admin/products">) {
  return (
    <>
      <PageHeader
        title="상품 관리"
        desc="숨김 상품은 쇼핑몰에 보이지 않습니다. 재고가 0이면 자동으로 품절로 보입니다. 삭제한 상품은 휴지통에서 복구할 수 있습니다."
        action={
          <div className="flex flex-wrap gap-2">
            <Suspense fallback={null}>
              <TrashLink />
            </Suspense>
            <Link href="/admin/products/stock" className={adminBtn.outline}>
              재고 관리
            </Link>
            <Link href="/admin/products/keywords" className={adminBtn.outline}>
              검색어 일괄 설정
            </Link>
            <Link href="/admin/products/import" className={adminBtn.outline}>
              엑셀 일괄 등록
            </Link>
            <Link href="/admin/products/new" className={adminBtn.brand}>
              + 상품 등록
            </Link>
          </div>
        }
      />
      <Suspense fallback={<TableSkeleton />}>
        <Products {...props} />
      </Suspense>
    </>
  );
}

/** 머리의 "휴지통 (N)". 비어 있으면 숫자 없이 */
async function TrashLink() {
  await requireAdmin("products");
  const n = await countTrashedProducts();
  return (
    <Link href="/admin/trash" className={adminBtn.outline}>
      휴지통{n > 0 ? ` (${n.toLocaleString()})` : ""}
    </Link>
  );
}

async function Products({ searchParams }: PageProps<"/admin/products">) {
  const admin = await requireAdmin("products");
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const sort = parseProductSort(one(sp.sort));

  const settings = await getSettings();
  const filter = parseProductFilter(sp, { kinds: settings.productKinds.map((k) => k.id), badges: settings.badges.map((b) => b.id) });
  const [{ rows, total, page, pages }, categories, tree] = await Promise.all([
    listAdminProducts(filter, { sort, page: Number(one(sp.page)) }),
    listCategoryOptions(),
    listAdminCategories(),
  ]);
  const badges = settings.badges.map((b) => ({ id: b.id, label: b.label }));
  // 검색 조건만 (정렬·쪽 빼고). 열 제목 정렬 링크와 쪽 링크가 여기에 붙인다
  const query = productFilterQuery(sp);
  const href = (p: number) => {
    const qs = new URLSearchParams(query);
    if (sort) qs.set("sort", sort);
    if (p > 1) qs.set("page", String(p));
    const s = qs.toString();
    return s ? `/admin/products?${s}` : "/admin/products";
  };
  // 수정 화면에 들고 갈 지금 목록 (범위를 넘은 쪽 번호는 맞춘 값으로)
  const listQs = new URLSearchParams(query);
  if (sort) listQs.set("sort", sort);
  if (page > 1) listQs.set("page", String(page));
  const listQuery = productListQuery(listQs);

  return (
    <div className="space-y-4">
      <ProductSearch value={filter} sort={sort} categoryTree={categoryNodes(tree)} kinds={settings.productKinds.map((k) => ({ id: k.id, label: k.label }))} badges={badges} />
      <p className="text-[13px] text-ink">
        {query && (
          <Link href={sort ? `/admin/products?sort=${encodeURIComponent(sort)}` : "/admin/products"} className={`${adminBtn.small} mr-2`}>
            전체 목록
          </Link>
        )}
        {query ? "찾은 상품" : "등록된 상품"} <b>{total.toLocaleString()}개</b>
        {pages > 1 && (
          <span className="text-sub">
            {" "}
            · {page} / {pages}쪽
          </span>
        )}
      </p>

      <ProductTable key={`${query}|${sort}|${page}`} rows={rows} categories={categories} badges={badges} editable={can(admin, "products", "write")} owner={admin.role === "owner"} sort={sort} query={query} listQuery={listQuery} />
      <Pagination page={page} pages={pages} href={href} />
    </div>
  );
}
