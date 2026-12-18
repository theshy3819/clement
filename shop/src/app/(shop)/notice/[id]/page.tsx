import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { RichText } from "@/components/content/RichText";
import { Container, PageTitle, Skeleton, btn } from "@/components/shop/ui";
import { kstDate } from "@/lib/format";
import { getPublicNotice } from "@/lib/server/content";

export const metadata: Metadata = { title: "공지사항" };

export default function NoticeDetailPage(props: PageProps<"/notice/[id]">) {
  return (
    <Container size="narrow">
      <PageTitle>공지사항</PageTitle>
      <Suspense fallback={<Skeleton className="h-64" />}>
        <Content {...props} />
      </Suspense>
    </Container>
  );
}

async function Content({ params }: PageProps<"/notice/[id]">) {
  const id = Number((await params).id);
  const notice = Number.isInteger(id) && id > 0 ? await getPublicNotice(id) : null;
  if (!notice) notFound();
  return (
    <article className="pb-16">
      <header className="border-t border-b border-t-ink border-b-line py-5">
        <h2 className="text-[17px] font-bold leading-snug text-ink lg:text-[19px]">{notice.title}</h2>
        <time className="mt-1.5 block text-[12px] text-sub tabular-nums">{kstDate(notice.createdAt)}</time>
      </header>
      <div className="min-h-[200px] border-b border-line py-7">
        <RichText text={notice.content} links />
      </div>
      <div className="mt-8 text-center">
        <Link href="/notice" className={`${btn.outline} h-11 px-8 text-[14px]`}>
          목록
        </Link>
      </div>
    </article>
  );
}
