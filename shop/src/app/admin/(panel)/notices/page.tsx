import type { Metadata } from "next";
import { Suspense } from "react";
import { NoticeManager } from "@/components/admin/NoticeManager";
import { PageHeader, TableSkeleton } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/server/admin/auth";
import { listAdminNotices } from "@/lib/server/content";

export const metadata: Metadata = { title: "공지사항 관리" };

export default function NoticesPage() {
  return (
    <>
      <PageHeader title="공지사항 관리" desc="쇼핑몰 공지사항(/notice)에 보이는 글. '상단 고정'을 켠 글이 맨 위에, 나머지는 최신순으로 나옵니다." />
      <Suspense fallback={<TableSkeleton />}>
        <Notices />
      </Suspense>
    </>
  );
}

async function Notices() {
  await requireAdmin("content");
  const rows = await listAdminNotices();
  return (
    <NoticeManager
      rows={rows.map((r) => ({ id: r.id, title: r.title, content: r.content, pinned: r.pinned, active: r.active, createdAt: r.createdAt.toISOString() }))}
    />
  );
}
