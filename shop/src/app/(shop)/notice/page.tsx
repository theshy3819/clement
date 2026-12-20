import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Container, PageTitle, Skeleton } from "@/components/shop/ui";
import { kstDate } from "@/lib/format";
import { getPublicNotices } from "@/lib/server/content";

export const metadata: Metadata = { title: "공지사항" };

/** 글은 관리자 > 공지사항 관리에서 쓴다 */
export default function NoticePage() {
  return (
    <Container size="narrow">
      <PageTitle>공지사항</PageTitle>
      <Suspense fallback={<Skeleton className="h-64" />}>
        <List />
      </Suspense>
    </Container>
  );
}

async function List() {
  const rows = await getPublicNotices();
  if (!rows.length) return <p className="py-20 text-center text-[14px] text-sub">등록된 공지사항이 없습니다.</p>;
  return (
    <ul className="mb-16 border-t border-ink">
      {rows.map((n) => (
        <li key={n.id} className="border-b border-line">
          <Link href={`/notice/${n.id}`} className="flex items-center gap-3 py-4 transition-colors hover:bg-[#fafafa] lg:px-2">
            {n.pinned && <span className="shrink-0 rounded bg-ink px-1.5 py-0.5 text-[11px] font-bold text-white">공지</span>}
            <span className={`min-w-0 flex-1 truncate text-[14px] text-ink lg:text-[15px] ${n.pinned ? "font-bold" : ""}`}>{n.title}</span>
            <time className="shrink-0 text-[12px] text-sub tabular-nums">{kstDate(n.createdAt)}</time>
          </Link>
        </li>
      ))}
    </ul>
  );
}
