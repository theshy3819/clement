import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { FaqList } from "@/components/home/Faq";
import { Container, PageTitle, Skeleton } from "@/components/shop/ui";
import { FAQ_CATEGORIES } from "@/lib/faq";
import { links } from "@/lib/links";
import { getPublicFaqs } from "@/lib/server/content";
import { getSettings } from "@/lib/server/settings";

export const metadata: Metadata = { title: "자주 묻는 질문" };

/** 글은 관리자 > FAQ 관리에서 쓴다. 분류 칩(?c=)으로 걸러 본다 */
export default function FaqPage(props: PageProps<"/faq">) {
  return (
    <Container size="narrow">
      <PageTitle>자주 묻는 질문</PageTitle>
      <Suspense fallback={<Skeleton className="h-64" />}>
        <Content {...props} />
      </Suspense>
    </Container>
  );
}

async function Content({ searchParams }: PageProps<"/faq">) {
  const raw = (await searchParams).c;
  const [all, { company }] = await Promise.all([getPublicFaqs(), getSettings()]);
  // 글이 있는 분류만 칩으로 보여 준다. 주소의 분류가 그 안에 없으면 전체
  const used = FAQ_CATEGORIES.filter((c) => all.some((f) => f.category === c));
  const cat = typeof raw === "string" && (used as readonly string[]).includes(raw) ? raw : "";
  const items = cat ? all.filter((f) => f.category === cat) : all;
  const chip = (on: boolean) =>
    `inline-flex h-10 shrink-0 items-center border px-4 text-[13px] font-semibold transition-colors ${on ? "border-ink bg-ink text-white" : "border-line text-sub hover:border-ink hover:text-ink"}`;

  return (
    <div className="space-y-6 pb-16">
      {used.length > 1 && (
        <nav aria-label="질문 분류" className="no-scrollbar -mx-4 flex gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0">
          {["", ...used].map((c) => (
            <Link key={c || "all"} href={c ? `/faq?c=${encodeURIComponent(c)}` : "/faq"} aria-current={c === cat ? "page" : undefined} className={chip(c === cat)}>
              {c || "전체"}
            </Link>
          ))}
        </nav>
      )}
      {items.length ? <FaqList items={items} /> : <p className="py-16 text-center text-[14px] text-sub">등록된 질문이 없습니다.</p>}
      <div className="bg-[#f8f8fa] px-5 py-5 text-[13px] leading-6 text-sub">
        <p className="font-bold text-ink">찾는 답이 없나요?</p>
        <p className="mt-1">
          <Link href={links.inquiries} className="font-semibold text-ink underline underline-offset-2">
            1:1 문의
          </Link>
          에 남겨 주시면 확인하고 답변드립니다.
          {company.tel && (
            <>
              {" "}
              전화 문의는 고객센터 <a href={`tel:${company.tel.replace(/[^\d+]/g, "")}`} className="font-semibold text-ink">{company.tel}</a>
              {company.hours && <span className="whitespace-pre-line"> ({company.hours})</span>}
            </>
          )}
        </p>
      </div>
    </div>
  );
}
