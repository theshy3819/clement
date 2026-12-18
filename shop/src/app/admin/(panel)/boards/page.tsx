import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { adminBtn, PageHeader, TableSkeleton } from "@/components/admin/ui";
import { can } from "@/lib/admin-permissions";
import { requireAdmin } from "@/lib/server/admin/auth";

export const metadata: Metadata = { title: "게시판관리" };

const BOARDS = [
  { name: "공지사항", desc: "쇼핑몰 NOTICE 에 올리는 글", href: "/admin/notices", menu: "content" },
  { name: "QnA (1:1 문의)", desc: "회원이 남긴 1:1 문의와 답변", href: "/admin/inquiries", menu: "reviews" },
  { name: "review (사용후기)", desc: "상품 후기 승인·숨김·답글", href: "/admin/reviews", menu: "reviews" },
] as const;

export default function BoardsPage() {
  return (
    <>
      <PageHeader title="게시판관리" desc="쇼핑몰의 게시판입니다. 게시판을 눌러 글을 관리합니다." />
      <Suspense fallback={<TableSkeleton rows={3} />}>
        <Body />
      </Suspense>
    </>
  );
}

async function Body() {
  const admin = await requireAdmin();
  return (
    <div className="overflow-x-auto rounded-xl border border-line bg-white">
      <table className="w-full min-w-[560px] text-[13px]">
        <thead className="border-b border-line bg-[#fafafa] text-left text-[12px] text-sub">
          <tr>
            <th className="px-4 py-3 font-semibold">게시판</th>
            <th className="px-4 py-3 font-semibold">설명</th>
            <th className="px-4 py-3 text-right font-semibold">관리</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {BOARDS.map((b) => (
            <tr key={b.href}>
              <td className="px-4 py-3 font-semibold text-ink">{b.name}</td>
              <td className="px-4 py-3 text-sub">{b.desc}</td>
              <td className="px-4 py-3 text-right">
                {can(admin, b.menu) ? (
                  <Link href={b.href} className={adminBtn.small}>
                    글 관리
                  </Link>
                ) : (
                  <span className="text-[12px] text-sub">권한 없음</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}