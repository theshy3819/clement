import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ProductForm } from "@/components/admin/ProductForm";
import { PageHeader, TableSkeleton } from "@/components/admin/ui";
import { productListHref, productListQuery } from "@/lib/admin-product-list";
import { requireAdmin } from "@/lib/server/admin/auth";
import { getAdminProduct, listCategoryOptions } from "@/lib/server/admin/products";
import { getDetailBlocks } from "@/lib/server/content";
import { getSettings } from "@/lib/server/settings";
import type { Badge } from "@/lib/badges";
import type { SaleType } from "@/lib/price-rules";
import type { ShippingType } from "@/lib/shipping-calc";

export const metadata: Metadata = { title: "상품 수정" };

export default function EditProductPage(props: PageProps<"/admin/products/[id]">) {
  return (
    <>
      <Suspense fallback={<BackLink href="/admin/products" />}>
        <BackToList {...props} />
      </Suspense>
      <Suspense fallback={<TableSkeleton rows={6} />}>
        <EditProduct {...props} />
      </Suspense>
    </>
  );
}

const BackLink = ({ href }: { href: string }) => (
  <Link href={href} className="mb-4 inline-block text-[13px] text-sub hover:text-ink">
    ← 상품 목록
  </Link>
);

/** 목록에서 들고 온 검색 조건(?list=)으로 돌아갈 주소. 목록이 읽는 조건만 남긴다 */
async function listHref(searchParams: PageProps<"/admin/products/[id]">["searchParams"]) {
  const list = (await searchParams).list;
  return productListHref(productListQuery((Array.isArray(list) ? list[0] : list) ?? ""));
}

async function BackToList({ searchParams }: PageProps<"/admin/products/[id]">) {
  return <BackLink href={await listHref(searchParams)} />;
}

async function EditProduct({ params, searchParams }: PageProps<"/admin/products/[id]">) {
  await requireAdmin("products");
  const id = Number((await params).id);
  const product = Number.isInteger(id) && id > 0 ? await getAdminProduct(id) : null;
  if (!product) notFound();
  const [categories, detailBlocks, settings] = await Promise.all([
    listCategoryOptions(),
    // 분류별 공통 이미지가 있으면 이 상품의 (저장된) 기본 분류 것을 보여 준다
    getDetailBlocks(product.categoryId),
    getSettings(),
  ]);

  return (
    <>
      <PageHeader title={product.name} desc={`상품번호 #${product.id}`} />
      <ProductForm
        // 저장 후 다시 열면 최신 값으로 새로 그리도록
        key={product.updatedAt.toISOString()}
        listHref={await listHref(searchParams)}
        categories={categories}
        detailBlocks={detailBlocks}
        phrases={settings.productPhrases}
        kinds={settings.productKinds}
        badgeOptions={settings.badges.map((b) => ({ id: b.id, label: b.label }))}
        initial={{
          id: product.id,
          name: product.name,
          code: product.code,
          brand: product.brand,
          brandKeywords: product.brandKeywords,
          keywords: product.keywords,
          related: product.related,
          videoUrl: product.videoUrl,
          kind: product.kind,
          categoryId: product.categoryId,
          price: product.price,
          salePrice: product.salePrice,
          description: product.description,
          // 대표사진이 사진 목록에 없으면(예전 데이터) 맨 앞에 넣는다. 안 그러면 저장할 때 대표사진이 사라진다
          images: product.imageUrl && !product.images.includes(product.imageUrl) ? [product.imageUrl, ...product.images] : product.images,
          thumbSlides: product.thumbSlides,
          detailImages: product.detailImages,
          detailLayout: product.detailLayout ?? [],
          showDetailTop: product.showDetailTop,
          showDetailBottom: product.showDetailBottom,
          tone: product.tone,
          badges: product.badges as Badge[],
          notice: product.notice ?? {},
          status: product.status,
          sort: product.sort,
          extraCategoryIds: product.extraCategoryIds,
          saleType: product.saleType as SaleType,
          saleValue: product.saleValue,
          saleStart: product.saleStart?.toISOString() ?? null,
          saleEnd: product.saleEnd?.toISOString() ?? null,
          benefitExcluded: product.benefitExcluded,
          minQty: product.minQty,
          maxQty: product.maxQty,
          couponExcluded: product.couponExcluded,
          priceInquiry: product.priceInquiry,
          shippingType: product.shippingType as ShippingType,
          shippingExtra: product.shippingExtra,
          optionSubjects: product.optionSubjects,
          removedOptions: product.removedOptions,
          removedSupplies: product.removedSupplies,
          variants: product.variants
            .filter((v) => v.kind === "option")
            .map((v) => ({ values: v.optionValues, priceDelta: v.priceDelta, stock: v.stock, available: v.trackStock ? v.available : undefined, notifyQty: v.notifyQty, trackStock: v.trackStock, active: v.active, sku: v.sku })),
          supplies: product.variants
            .filter((v) => v.kind === "supply" && v.optionValues.length === 2)
            .map((v) => ({
              subject: v.optionValues[0],
              item: v.optionValues[1],
              price: v.priceDelta,
              stock: v.stock,
              available: v.trackStock ? v.available : undefined,
              notifyQty: v.notifyQty,
              trackStock: v.trackStock,
              active: v.active,
              sku: v.sku,
            })),
        }}
      />
    </>
  );
}
