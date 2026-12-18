import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ReviewCardView } from "@/components/review/ReviewCardView";
import { Container, PageTitle, Skeleton } from "@/components/shop/ui";
import { listAllReviews } from "@/lib/server/reviews";

export const metadata: Metadata = { title: "후기", description: "고객님이 직접 남긴 후기를 모아 봅니다." };

export default function ReviewsPage(props: PageProps<"/reviews">) {
  return (
    <Container>
      <PageTitle>후기</PageTitle>
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Content {...props} />
      </Suspense>
    </Container>
  );
}

const href = (page: number, photo: boolean) => {
  const q = new URLSearchParams();
  if (photo) q.set("photo", "1");
  if (page > 1) q.set("page", String(page));
  const s = q.toString();
  return s ? `/reviews?${s}` : "/reviews";
};

const tab = (on: boolean) => `inline-flex h-9 items-center rounded-full border px-4 text-[13px] font-semibold ${on ? "border-ink bg-ink text-white" : "border-line text-sub hover:border-ink"}`;
const pageLink = "grid h-9 min-w-9 place-items-center rounded-md px-2";

async function Content({ searchParams }: PageProps<"/reviews">) {
  const sp = await searchParams;
  const photo = sp.photo === "1";
  const n = Number(typeof sp.page === "string" ? sp.page : 1);
  const { page, pages, total, reviews } = await listAllReviews({ page: Number.isInteger(n) && n > 0 && n < 1_000_000 ? n : 1, photo });

  // 지금 쪽 앞뒤로 2쪽씩
  const from = Math.max(1, Math.min(page - 2, pages - 4));
  const nums = Array.from({ length: Math.min(5, pages) }, (_, i) => from + i);

  return (
    <div className="pb-16">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="후기 종류" className="flex gap-1.5">
          <Link href={href(1, false)} aria-current={!photo ? "page" : undefined} className={tab(!photo)}>
            전체
          </Link>
          <Link href={href(1, true)} aria-current={photo ? "page" : undefined} className={tab(photo)}>
            포토 후기
          </Link>
        </nav>
        <p className="text-[13px] text-sub">
          총 <b className="text-ink">{total.toLocaleString()}</b>개
        </p>
      </div>

      {reviews.length === 0 ? (
        <p className="py-16 text-center text-[14px] text-sub">
          {photo ? "사진이 있는 후기가 아직 없습니다." : "아직 작성된 후기가 없습니다."}
          {photo && (
            <Link href={href(1, false)} className="ml-2 underline underline-offset-2 hover:text-ink">
              전체 후기 보기
            </Link>
          )}
        </p>
      ) : (
        <ul className="grid grid-cols-2 gap-x-4 gap-y-10 lg:grid-cols-4 lg:gap-x-6">
          {reviews.map((r) => (
            <li key={r.id} className="min-w-0">
              <ReviewCardView review={r} />
            </li>
          ))}
        </ul>
      )}

      {pages > 1 && (
        <nav aria-label="쪽 이동" className="mt-12 flex items-center justify-center gap-1 text-[13px]">
          {page > 1 && (
            <Link href={href(page - 1, photo)} rel="prev" className={`${pageLink} text-sub hover:text-ink`}>
              이전
            </Link>
          )}
          {nums.map((p) => (
            <Link key={p} href={href(p, photo)} aria-label={`${p}쪽`} aria-current={p === page ? "page" : undefined} className={`${pageLink} ${p === page ? "bg-ink font-bold text-white" : "text-sub hover:text-ink"}`}>
              {p}
            </Link>
          ))}
          {page < pages && (
            <Link href={href(page + 1, photo)} rel="next" className={`${pageLink} text-sub hover:text-ink`}>
              다음
            </Link>
          )}
        </nav>
      )}
    </div>
  );
}
