import type { Metadata } from "next";
import { Suspense } from "react";
import { PageEditor } from "@/components/admin/PageEditor";
import { PageHeader, TableSkeleton } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/server/admin/auth";
import { listAdminPages, PAGE_KEYS, type PageKey } from "@/lib/server/content";

export const metadata: Metadata = { title: "약관·안내문" };

export default function PagesPage() {
  return (
    <>
      <PageHeader
        title="약관·안내문"
        desc="이용약관·개인정보처리방침과 상품 상세의 배송·교환 안내. 약관은 공정거래위원회 '전자상거래 표준약관', 개인정보처리방침은 개인정보보호위원회 작성지침을 바탕으로 쓰는 것이 일반적입니다."
      />
      <Suspense fallback={<TableSkeleton />}>
        <Pages />
      </Suspense>
    </>
  );
}

async function Pages() {
  await requireAdmin("content");
  const rows = new Map((await listAdminPages()).map((r) => [r.key, r]));
  return (
    <PageEditor
      pages={(Object.keys(PAGE_KEYS) as PageKey[]).map((key) => {
        const r = rows.get(key);
        return {
          key,
          title: PAGE_KEYS[key].title,
          path: PAGE_KEYS[key].path,
          legal: PAGE_KEYS[key].legal,
          content: r?.content ?? "",
          effectiveDate: r?.effectiveDate ?? null,
          updatedAt: r?.updatedAt.toISOString() ?? null,
        };
      })}
    />
  );
}
