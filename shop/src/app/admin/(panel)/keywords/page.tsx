import type { Metadata } from "next";
import { Suspense } from "react";
import { KeywordManager } from "@/components/admin/KeywordManager";
import { Card, PageHeader, TableSkeleton } from "@/components/admin/ui";
import { can } from "@/lib/admin-permissions";
import { requireAdmin } from "@/lib/server/admin/auth";
import { listKeywords, topSearches } from "@/lib/server/search";

export const metadata: Metadata = { title: "추천 검색어" };

export default function KeywordsPage() {
  return (
    <>
      <PageHeader
        title="추천 검색어"
        desc="검색 화면에 보여 줄 검색어를 직접 고릅니다. 표시로 둔 검색어가 하나라도 있으면 그것만 '추천 검색어'로 순서대로 최대 10개 보이고, 없으면 최근 2주 검색 기록에서 많이 찾은 순으로 '인기검색어'가 자동으로 보입니다."
      />
      <Suspense fallback={<TableSkeleton />}>
        <Body />
      </Suspense>
    </>
  );
}

async function Body() {
  const admin = await requireAdmin("display");
  const [rows, top] = await Promise.all([listKeywords(), topSearches(20)]);
  return (
    <div className="space-y-4">
      <KeywordManager key={rows.map((r) => `${r.id}${r.word}${r.visible}${r.sort}`).join("|")} initial={rows} editable={can(admin, "display", "write")} />
      <Card title="참고: 최근 2주 많이 찾은 검색어" className="max-w-[520px]">
        <ol className="space-y-1.5 text-[13px]">
          {top.map((t, i) => (
            <li key={t.word} className="flex justify-between gap-2">
              <span className="text-ink">
                <b className="mr-2 text-sub">{i + 1}</b>
                {t.word}
              </span>
              <span className="text-sub">{t.n}명</span>
            </li>
          ))}
          {top.length === 0 && <li className="text-sub">아직 검색 기록이 없습니다.</li>}
        </ol>
        <p className="mt-3 text-[12px] text-sub">같은 사람이 같은 날 같은 단어를 여러 번 찾아도 한 번으로 셉니다.</p>
      </Card>
    </div>
  );
}
