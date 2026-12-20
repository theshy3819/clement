import type { Metadata } from "next";
import { Suspense } from "react";
import { TrashBoard } from "@/components/admin/TrashBoard";
import { PageHeader, TableSkeleton } from "@/components/admin/ui";
import { can } from "@/lib/admin-permissions";
import { requireAdmin } from "@/lib/server/admin/auth";
import { listTrashedProducts } from "@/lib/server/admin/products";
import { listTrashedReviews } from "@/lib/server/reviews";

export const metadata: Metadata = { title: "휴지통" };

export default function TrashPage() {
  return (
    <>
      <PageHeader
        title="휴지통"
        desc="삭제한 상품과 후기가 여기에 모입니다. 복구하면 '숨김' 상태로 돌아오니, 확인한 뒤 판매중·노출로 바꿔 주세요. 여기서 완전히 삭제하면 되돌릴 수 없습니다 (대표만)."
      />
      <Suspense fallback={<TableSkeleton />}>
        <Trash />
      </Suspense>
    </>
  );
}

async function Trash() {
  const admin = await requireAdmin();
  const seeProducts = can(admin, "products");
  const seeReviews = can(admin, "reviews");
  const [products, reviews] = await Promise.all([seeProducts ? listTrashedProducts() : [], seeReviews ? listTrashedReviews() : []]);

  if (!seeProducts && !seeReviews) return <p className="rounded-xl border border-line bg-white px-5 py-10 text-center text-[13px] text-sub">볼 수 있는 항목이 없습니다. (상품 또는 후기 권한이 필요합니다)</p>;

  return (
    <div className="space-y-8">
      {seeProducts && (
        <TrashBoard
          kind="product"
          title="상품"
          canRestore={can(admin, "products", "write")}
          canPurge={admin.role === "owner"}
          rows={products.map((p) => ({
            id: p.id,
            title: p.name,
            sub: `상품번호 #${p.id}${p.code ? ` · 코드 ${p.code}` : ""} · ${p.price.toLocaleString("ko-KR")}원`,
            image: p.imageUrl,
            deletedAt: p.deletedAt!.toISOString(),
          }))}
        />
      )}
      {seeReviews && (
        <TrashBoard
          kind="review"
          title="후기"
          canRestore={can(admin, "reviews", "write")}
          canPurge={admin.role === "owner"}
          rows={reviews.map((r) => ({
            id: r.id,
            title: `${"★".repeat(r.rating)} ${r.content.replace(/\s+/g, " ").slice(0, 80)}`,
            sub: `${r.productName} · ${r.authorName}`,
            image: r.images[0] ?? null,
            deletedAt: r.deletedAt!.toISOString(),
          }))}
        />
      )}
    </div>
  );
}
