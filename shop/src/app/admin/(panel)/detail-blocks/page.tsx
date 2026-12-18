import type { Metadata } from "next";
import { Suspense } from "react";
import { asc } from "drizzle-orm";
import { DetailBlockEditor } from "@/components/admin/DetailBlockEditor";
import { PageHeader, TableSkeleton } from "@/components/admin/ui";
import { db, schema } from "@/lib/db";
import { categoryChain } from "@/lib/detail-common";
import { requireAdmin } from "@/lib/server/admin/auth";
import { DETAIL_POSITIONS, listDetailBlockRows, type DetailPosition } from "@/lib/server/content";

export const metadata: Metadata = { title: "상세 안내 이미지" };

export default function DetailBlocksPage(props: PageProps<"/admin/detail-blocks">) {
  return (
    <>
      <PageHeader
        title="상세 안내 이미지"
        desc="상품 상세페이지의 처음과 끝에 기본으로 들어가는 이미지입니다(배송·교환 안내 등). 여기서 바꾸면 바로 반영되고, 상품마다 상품 수정 화면에서 뺄 수 있습니다."
      />
      <Suspense fallback={<TableSkeleton />}>
        <Blocks {...props} />
      </Suspense>
    </>
  );
}

async function Blocks({ searchParams }: PageProps<"/admin/detail-blocks">) {
  await requireAdmin("content");
  const picked = (await searchParams).category;
  const [rows, cats] = await Promise.all([
    listDetailBlockRows(),
    db
      .select({ id: schema.categories.id, name: schema.categories.name, parentId: schema.categories.parentId, autoRule: schema.categories.autoRule })
      .from(schema.categories)
      .orderBy(asc(schema.categories.sort), asc(schema.categories.name)),
  ]);
  const name = new Map(cats.map((c) => [c.id, c.name]));
  // 상품이 직접 들어가는 분류만 (규칙으로 채우는 자동 분류는 상품의 분류가 아니다). 이름은 '상위 > 하위' 로
  const options = cats
    .filter((c) => !c.autoRule)
    .map((c) => ({
      id: c.id,
      label: categoryChain(cats, c.id)
        .reverse()
        .map((id) => name.get(id) ?? id)
        .join(" > "),
      custom: rows.some((r) => r.categoryId === c.id && r.images.length > 0),
    }))
    .sort((a, b) => a.label.localeCompare(b.label, "ko"));
  const categoryId = typeof picked === "string" && options.some((o) => o.id === picked) ? picked : "";
  // 이 분류가 지금 물려받는 이미지 (위 분류 것 또는 전체 공통): 분류별 이미지를 비워 두면 무엇이 나가는지 보여 준다
  const chain = categoryId ? categoryChain(cats, categoryId).slice(1) : [];
  const inherited = (position: DetailPosition) => {
    for (const id of [...chain, ""]) {
      const r = rows.find((x) => x.position === position && x.categoryId === id);
      if (r?.images.length) return { from: id ? (options.find((o) => o.id === id)?.label ?? id) : "전체 공통", count: r.images.length };
    }
    return null;
  };

  return (
    <DetailBlockEditor
      key={categoryId}
      categoryId={categoryId}
      categories={options}
      blocks={(Object.keys(DETAIL_POSITIONS) as DetailPosition[]).map((position) => {
        const r = rows.find((x) => x.position === position && x.categoryId === categoryId);
        return {
          position,
          ...DETAIL_POSITIONS[position],
          images: r?.images ?? [],
          updatedAt: r?.updatedAt.toISOString() ?? null,
          inherited: categoryId ? inherited(position) : null,
        };
      })}
    />
  );
}
