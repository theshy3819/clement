import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Suspense } from "react";
import { ClaimActions } from "@/components/admin/ClaimActions";
import { adminBtn, adminInput, fmtDate, fmtPhone, OrderStatusBadge, PageHeader, Pagination, TableSkeleton } from "@/components/admin/ui";
import { can } from "@/lib/admin-permissions";
import { CLAIM_STATUSES, CLAIM_TYPES, claimAdminStatusLabel, claimReasonText, claimTypeLabel, isClaimStatus, isClaimType, type ClaimStatus } from "@/lib/claims";
import { won } from "@/lib/format";
import { thumbSrc } from "@/lib/image";
import type { ItemStatus } from "@/lib/shop-types";
import { requireAdmin } from "@/lib/server/admin/auth";
import { listAdminClaims } from "@/lib/server/claims";
import { getSettings } from "@/lib/server/settings";

export const metadata: Metadata = { title: "취소·반품 신청" };

export default function AdminClaimsPage(props: PageProps<"/admin/claims">) {
  return (
    <>
      <PageHeader
        title="취소·반품 신청"
        desc="고객이 주문 상세에서 낸 취소·반품·교환 신청입니다. 처리할 신청이 먼저 나옵니다. 승인·거절·완료하면 고객에게 메일이 갑니다. 환불은 주문 상세에서 합니다."
      />
      <Suspense fallback={<TableSkeleton />}>
        <Body {...props} />
      </Suspense>
    </>
  );
}

const statusTone: Record<ClaimStatus, string> = {
  requested: "bg-[#fff0f0] text-[#d93036]",
  approved: "bg-[#fff4e5] text-[#b25e00]",
  completed: "bg-[#e9f8ef] text-[#18794e]",
  rejected: "bg-[#f4f4f5] text-sub",
  withdrawn: "bg-[#f4f4f5] text-[#999]",
};

async function Body({ searchParams }: PageProps<"/admin/claims">) {
  const admin = await requireAdmin("orders");
  const canWrite = can(admin, "orders", "write");
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const status = isClaimStatus(one(sp.status)) ? one(sp.status) : "";
  const type = isClaimType(one(sp.type)) ? one(sp.type) : "";
  const id = Math.max(0, Math.floor(Number(one(sp.id))) || 0);
  const page = Math.min(100_000, Math.max(1, Math.floor(Number(one(sp.page))) || 1));
  const [{ rows, total, pages }, { shipping, claims: cfg }] = await Promise.all([listAdminClaims({ status, type, id: id || undefined, page }), getSettings()]);
  const href = (p: number) => `/admin/claims?${new URLSearchParams({ ...(status && { status }), ...(type && { type }), page: String(p) })}`;

  return (
    <div className="space-y-4">
      {!cfg.enabled && (
        <p role="status" className="rounded-xl border border-[#f1dfb5] bg-[#fff9e9] px-5 py-3 text-[13px] leading-5 text-[#8a5a00]">
          지금은 고객 신청을 받지 않습니다 (쇼핑몰 설정 &gt; 주문서의 &lsquo;고객 취소·반품·교환 신청 받기&rsquo;가 꺼져 있습니다). 이미 들어온 신청은 여기서 처리할 수 있습니다.
        </p>
      )}
      <Form action="/admin/claims" className="flex flex-wrap gap-2">
        <select name="status" defaultValue={status} className={`${adminInput} max-w-[150px]`} aria-label="처리 상태">
          <option value="">상태 전체</option>
          {CLAIM_STATUSES.map((s) => (
            <option key={s} value={s}>
              {claimAdminStatusLabel[s]}
            </option>
          ))}
        </select>
        <select name="type" defaultValue={type} className={`${adminInput} max-w-[130px]`} aria-label="신청 종류">
          <option value="">종류 전체</option>
          {CLAIM_TYPES.map((t) => (
            <option key={t} value={t}>
              {claimTypeLabel[t]}
            </option>
          ))}
        </select>
        <button className={adminBtn.primary}>보기</button>
        {(status || type || id > 0) && (
          <Link href="/admin/claims" className={adminBtn.outline}>
            전체 보기
          </Link>
        )}
      </Form>
      <p className="text-[12px] text-sub">
        {id > 0 ? `신청 #${id}` : `${total.toLocaleString()}건`}
      </p>

      {rows.length === 0 ? (
        <p className="rounded-xl border border-line bg-white px-5 py-12 text-center text-[13px] text-sub">{status || type || id ? "조건에 맞는 신청이 없습니다." : "아직 들어온 신청이 없습니다."}</p>
      ) : (
        <ul className="space-y-3">
          {rows.map((c) => (
            <li key={c.id} id={`claim-${c.id}`} className="rounded-xl border border-line bg-white p-4">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-sub">
                <span className={`rounded px-1.5 py-0.5 font-bold ${statusTone[c.status]}`}>{claimAdminStatusLabel[c.status]}</span>
                <span className="text-[13px] font-bold text-ink">{claimTypeLabel[c.type]} 신청</span>
                <span>#{c.id}</span>
                <span>{fmtDate(c.createdAt)}</span>
                <Link href={`/admin/orders/${encodeURIComponent(c.orderNo)}`} className="font-mono font-semibold text-brand hover:underline">
                  {c.orderNo}
                </Link>
                <OrderStatusBadge status={c.orderStatus} />
                <span className="text-ink">
                  {c.ordererName} · {fmtPhone(c.ordererPhone)}
                  {c.customerId == null && " (비회원)"}
                </span>
              </div>

              <ul className="mt-3 space-y-1 text-[13px]">
                {c.items.map((i) => (
                  <li key={i.orderItemId} className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="min-w-0 break-words text-ink">
                      {i.productName}
                      {i.optionName && <span className="text-sub"> · {i.optionName}</span>}
                    </span>
                    <span className="font-semibold text-ink">
                      {i.quantity}개
                      {i.quantity < i.orderQuantity && <span className="font-normal text-sub"> (주문 {i.orderQuantity}개 중)</span>}
                    </span>
                    <span className="text-sub">{won(i.unitPrice * i.quantity)}</span>
                    <span className="inline-flex items-center gap-1 text-[12px] text-sub">
                      지금 <OrderStatusBadge status={i.itemStatus as ItemStatus} />
                    </span>
                  </li>
                ))}
              </ul>

              <div className="mt-3 rounded-lg bg-[#f7f7f8] p-3 text-[13px]">
                <p className="font-semibold text-ink">사유: {claimReasonText(c.reasonCode)}</p>
                {c.reason && <p className="mt-1 whitespace-pre-line break-words leading-6 text-ink">{c.reason}</p>}
                {c.images.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {c.images.map((src, n) => (
                      <a key={src} href={src} target="_blank" rel="noreferrer" aria-label={`첨부 사진 ${n + 1} 크게 보기 (새 창)`} className="block h-20 w-20 overflow-hidden rounded-lg bg-[#eee]">
                        {/* eslint-disable-next-line @next/next/no-img-element -- 고객이 올린 사진 */}
                        <img src={thumbSrc(src)} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                      </a>
                    ))}
                  </div>
                )}
              </div>

              {(c.answer || c.handledAt || c.refundAmount > 0 || c.returnFee > 0) && (
                <div className="mt-3 border-l-2 border-line pl-3 text-[13px]">
                  <p className="text-[12px] text-sub">
                    {c.handledAt ? `${c.handlerName ?? "관리자"} · ${fmtDate(c.handledAt)}` : "처리 전"}
                    {c.refundAmount > 0 && ` · 환불 안내 ${won(c.refundAmount)}`}
                    {c.returnFee > 0 && ` · 고객 부담 배송비 ${won(c.returnFee)}`}
                  </p>
                  {c.answer && <p className="mt-1 whitespace-pre-line break-words leading-6 text-ink">{c.answer}</p>}
                </div>
              )}

              {/* 처리 뒤 돌려줄 돈이 남은 주문: 환불은 주문 상세에서 */}
              {c.misu < 0 && (c.status === "approved" || c.status === "completed") && (
                <p className="mt-3 text-[12px] text-[#d93036]">
                  이 주문에 돌려줄 금액 {won(-c.misu)}이 남아 있습니다.{" "}
                  <Link href={`/admin/orders/${encodeURIComponent(c.orderNo)}`} className="font-semibold underline underline-offset-2">
                    주문 상세에서 환불
                  </Link>
                </p>
              )}

              {canWrite && (c.status === "requested" || c.status === "approved") ? (
                <div className="mt-3">
                  <ClaimActions
                    id={c.id}
                    type={c.type}
                    status={c.status}
                    orderNo={c.orderNo}
                    itemIds={c.items.map((i) => i.orderItemId)}
                    answer={c.answer}
                    refundAmount={c.refundAmount}
                    returnFee={c.returnFee}
                    defaultReturnFee={shipping.returnFee}
                  />
                </div>
              ) : (
                <p className="mt-3">
                  <Link href={`/admin/orders/${encodeURIComponent(c.orderNo)}`} className={adminBtn.small}>
                    주문 상세
                  </Link>
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      {id === 0 && <Pagination page={page} pages={pages} href={href} />}
    </div>
  );
}
