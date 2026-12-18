import type { Metadata } from "next";
import { Suspense } from "react";
import { RichText } from "@/components/content/RichText";
import { Container, PageTitle, Skeleton } from "@/components/shop/ui";
import { getContentPage } from "@/lib/server/content";

export const metadata: Metadata = { title: "개인정보처리방침" };

/** 내용은 관리자 > 약관·안내문에서 고친다 */
export default function Page() {
  return (
    <Container size="narrow">
      <PageTitle>개인정보처리방침</PageTitle>
      <Suspense fallback={<Skeleton className="h-64" />}>
        <Content />
      </Suspense>
    </Container>
  );
}

async function Content() {
  const page = await getContentPage("privacy");
  if (!page.content.trim()) {
    return (
      <p className="mb-16 rounded-lg bg-[#fff4e5] px-4 py-3 text-[13px] text-[#b25e00]">
        개인정보처리방침 내용을 준비 중입니다. 정식 오픈 전에 실제 내용으로
        바뀝니다.
      </p>
    );
  }
  return (
    <div className="pb-16">
      {page.effectiveDate && (
        <p className="mb-6 text-[13px] text-sub">시행일 {page.effectiveDate}</p>
      )}
      <RichText text={page.content} />
    </div>
  );
}
