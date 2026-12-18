import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Suspense } from "react";
import { can } from "@/lib/admin-permissions";
import { ReviewCards } from "@/components/admin/ReviewCards";
import { adminBtn, adminInput, PageHeader, Pagination, TableSkeleton } from "@/components/admin/ui";
import { DEFAULT_REVIEW_FILTER, hasReviewFilter, parseReviewFilter, REVIEW_FIELDS, REVIEW_SORTS, REVIEW_TABS, reviewFilterHref } from "@/lib/review-filter";
import { requireAdmin } from "@/lib/server/admin/auth";
import { listCategoryOptions } from "@/lib/server/admin/products";
import { listAdminReviews } from "@/lib/server/reviews";

export const metadata: Metadata = { title: "구매 후기" };

export default function ReviewsAdminPage(props: PageProps<"/admin/reviews">) {
  return (
    <>
      <PageHeader
        title="구매 후기"
        desc="승인(노출)한 후기만 상품 상세·메인에 보입니다. 노출하면 회원에게 후기 적립금을 주고(같은 상품은 한 번), 숨기거나 지우면 회수합니다. 답글은 고객에게 공개됩니다. 별점과 내용은 고객이 남긴 그대로 두며, 불리한 후기라는 이유로 숨기면 안 됩니다."
        action={
          <div className="flex flex-wrap gap-2">
            <Link href="/admin/reviews/links" className={adminBtn.outline}>
              후기 연결 설정
            </Link>
            <Link href="/admin/reviews/import" className={adminBtn.outline}>
              이전 후기 가져오기
            </Link>
          </div>
        }
      />
      <Suspense fallback={<TableSkeleton />}>
        <Reviews {...props} />
      </Suspense>
    </>
  );
}

const select = `${adminInput} w-auto min-w-[110px]`;

async function Reviews({ searchParams }: PageProps<"/admin/reviews">) {
  const admin = await requireAdmin("reviews");
  const editable = can(admin, "reviews", "write");
  // 회원 이메일·회원 화면 링크는 회원 메뉴를, 상품 수정 링크는 상품 메뉴를 볼 수 있는 관리자에게만
  const links = { member: can(admin, "members"), product: can(admin, "products") };
  const parsed = parseReviewFilter(await searchParams);
  // 회원 메뉴를 볼 수 없으면 회원 이메일·닉네임 검색은 쓰지 않는다
  const f = !links.member && parsed.field === "member" ? { ...parsed, field: "all" as const } : parsed;
  const [{ cards, counts, total, pending, pages }, categories] = await Promise.all([listAdminReviews(f, { member: links.member }), listCategoryOptions()]);
  const here = reviewFilterHref(f, { page: f.page });
  const writer = f.customer ? cards.find((c) => c.customerId === f.customer) : null;

  return (
    <div className="space-y-4">
      <nav aria-label="후기 종류" className="flex gap-1 overflow-x-auto border-b border-line">
        {REVIEW_TABS.map((t) => {
          const on = f.tab === t.key;
          return (
            <Link
              key={t.key}
              href={reviewFilterHref(f, { tab: t.key })}
              aria-current={on ? "page" : undefined}
              className={`-mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-4 py-2.5 text-[14px] ${on ? "border-ink font-bold text-ink" : "border-transparent text-sub hover:text-ink"}`}
            >
              {t.label}
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ${on ? "bg-ink text-white" : "bg-[#f0f0f2] text-sub"}`}>{counts[t.key].toLocaleString()}</span>
            </Link>
          );
        })}
      </nav>

      <Form action="/admin/reviews" className="space-y-2 rounded-xl border border-line bg-white p-3">
        {f.tab !== "all" && <input type="hidden" name="tab" value={f.tab} />}
        {f.batch && <input type="hidden" name="batch" value={f.batch} />}
        {f.customer > 0 && <input type="hidden" name="customer" value={f.customer} />}
        {!f.customer && f.author && <input type="hidden" name="author" value={f.author} />}
        <div className="flex flex-wrap gap-2">
          <select name="category" defaultValue={f.category} className={`${adminInput} w-auto max-w-[180px]`} aria-label="분류">
            <option value="">분류 전체</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
          <select name="status" defaultValue={f.status} className={select} aria-label="노출">
            <option value="">노출 전체</option>
            <option value="pending">승인 대기{pending ? ` (${pending})` : ""}</option>
            <option value="visible">노출</option>
            <option value="hidden">숨김</option>
          </select>
          <select name="replied" defaultValue={f.replied} className={select} aria-label="답글">
            <option value="">답글 전체</option>
            <option value="no">답글 없음</option>
            <option value="yes">답글 있음</option>
          </select>
          <select name="pin" defaultValue={f.pin} className={select} aria-label="고정">
            <option value="">고정 전체</option>
            <option value="top">최상단 고정</option>
            <option value="bottom">최하단 배치</option>
          </select>
          <select name="rating" defaultValue={f.rating || ""} className={select} aria-label="별점">
            <option value="">별점 전체</option>
            {[5, 4, 3, 2, 1].map((n) => (
              <option key={n} value={n}>
                {n}점
              </option>
            ))}
          </select>
          <select name="source" defaultValue={f.source} className={select} aria-label="출처">
            <option value="">출처 전체</option>
            <option value="purchase">구매 후기</option>
            <option value="imported">이전 쇼핑몰 후기</option>
          </select>
          <label className="flex h-10 items-center gap-1.5 rounded-lg border border-line bg-white px-3 text-[13px] text-ink">
            <input type="checkbox" name="best" value="yes" defaultChecked={f.best} />
            베스트만
          </label>
          <select name="sort" defaultValue={f.sort} className={select} aria-label="정렬">
            {REVIEW_SORTS.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-wrap gap-2">
          <select name="field" defaultValue={f.field} className={select} aria-label="검색 대상">
            {REVIEW_FIELDS.filter((x) => links.member || x.key !== "member").map((x) => (
              <option key={x.key} value={x.key}>
                {x.key === "all" ? "검색 대상 전체" : x.label}
              </option>
            ))}
          </select>
          <input name="q" defaultValue={f.q} maxLength={100} placeholder="검색어" aria-label="검색어" className={`${adminInput} max-w-[280px]`} />
          <button className={adminBtn.primary}>검색</button>
          {hasReviewFilter(f) && (
            <Link href={reviewFilterHref({ ...DEFAULT_REVIEW_FILTER, tab: f.tab })} className={adminBtn.outline}>
              조건 초기화
            </Link>
          )}
        </div>
      </Form>

      <div className="flex flex-wrap items-center gap-2 text-[13px] text-ink">
        <span>
          {REVIEW_TABS.find((t) => t.key === f.tab)!.label} <b>{total.toLocaleString()}건</b>
        </span>
        {f.batch && <span className="text-sub">(가져오기 한 묶음만 보는 중)</span>}
        {(f.customer > 0 || f.author) && (
          <span className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-brand-soft px-3 py-1 text-[12px] font-semibold text-brand">
            <span className="truncate">작성 기록: {f.customer ? `회원 #${f.customer}${writer ? ` ${writer.authorName}` : ""}` : `비회원 ${f.author}`}</span>
            <Link href={reviewFilterHref(f, { customer: 0, author: "" })} aria-label="작성 기록 거르기 풀기" className="text-[14px] leading-none hover:text-ink">
              ×
            </Link>
          </span>
        )}
        {pending > 0 && f.status !== "pending" && (
          <Link href={reviewFilterHref(f, { status: "pending" })} className="font-semibold text-[#b25e00] underline-offset-2 hover:underline">
            승인 대기 {pending.toLocaleString()}건
          </Link>
        )}
      </div>

      {/* 쪽·검색이 바뀌면 선택과 화면에서 바꾼 카드를 비운다 */}
      <ReviewCards key={here} initial={cards} editable={editable} links={links} />
      <Pagination page={f.page} pages={pages} href={(p) => reviewFilterHref(f, { page: p })} />
    </div>
  );
}
