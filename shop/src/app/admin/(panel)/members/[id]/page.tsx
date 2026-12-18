import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { MemberGrade } from "@/components/admin/GradeManager";
import { MemberCoupons, MemberMemo, MemberPoints } from "@/components/admin/MemberActions";
import { Card, fmtDate, fmtPhone, OrderStatusBadge, PageHeader, TableSkeleton } from "@/components/admin/ui";
import { won } from "@/lib/format";
import { requireAdmin } from "@/lib/server/admin/auth";
import { getMember } from "@/lib/server/admin/members";
import { listGivableCoupons } from "@/lib/server/coupons";
import { pointKindLabel } from "@/lib/server/points";

export const metadata: Metadata = { title: "회원 상세" };

export default function MemberPage(props: PageProps<"/admin/members/[id]">) {
  return (
    <Suspense fallback={<TableSkeleton rows={10} />}>
      <Member {...props} />
    </Suspense>
  );
}

async function Member({ params }: PageProps<"/admin/members/[id]">) {
  const admin = await requireAdmin("members");
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const [m, coupons] = await Promise.all([getMember(id), listGivableCoupons()]);
  if (!m) notFound();
  const isOwner = admin.role === "owner";

  return (
    <>
      <PageHeader
        title={m.withdrawnAt ? `탈퇴 회원 #${m.id}` : `${m.name} 님`}
        desc={
          <Link href="/admin/members" className="hover:underline">
            ← 회원 목록
          </Link>
        }
      />
      <div className="grid gap-5 xl:grid-cols-[1fr_380px]">
        <div className="space-y-5">
          <Card title="회원 정보">
            <dl className="grid gap-x-6 gap-y-2 text-[13px] sm:grid-cols-2">
              {[
                ["회원번호", `#${m.id}`],
                ["이메일", m.withdrawnAt ? "-" : m.email],
                ["휴대폰", m.withdrawnAt ? "-" : fmtPhone(m.phone)],
                ["가입일", fmtDate(m.createdAt)],
                ["가입 방법", m.joinedBy],
                ["최근 로그인", m.lastLoginAt ? fmtDate(m.lastLoginAt) : "-"],
                ["이메일 수신", m.marketing.email ? `동의 (${fmtDate(m.marketing.email, false)})` : "미동의"],
                ["문자 수신", m.marketing.sms ? `동의 (${fmtDate(m.marketing.sms, false)})` : "미동의"],
                ["상태", m.withdrawnAt ? `탈퇴 (${fmtDate(m.withdrawnAt, false)})` : m.locked ? "로그인 잠김" : "이용 중"],
              ].map(([k, v]) => (
                <div key={k} className="flex gap-3">
                  <dt className="w-20 shrink-0 text-sub">{k}</dt>
                  <dd className="text-ink">{v}</dd>
                </div>
              ))}
            </dl>
          </Card>

          {/* 후기·문의 목록의 작성자 이름이 이 자리(#orders)로 바로 온다 */}
          <Card id="orders" className="scroll-mt-20" title={`주문 ${m.orders.length}건`}>
            {m.orders.length === 0 ? (
              <p className="py-6 text-center text-[13px] text-sub">주문이 없습니다.</p>
            ) : (
              <ul className="divide-y divide-line text-[13px]">
                {m.orders.map((o) => (
                  <li key={o.orderNo}>
                    <Link href={`/admin/orders/${o.orderNo}`} className="flex items-center gap-3 py-2.5 hover:bg-[#fafafa]">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold text-ink">{o.itemSummary}</span>
                        <span className="text-[12px] text-sub">
                          {fmtDate(o.createdAt)} · <span className="font-mono">{o.orderNo}</span>
                        </span>
                      </span>
                      <span className="font-semibold text-ink">{won(o.total)}</span>
                      <OrderStatusBadge status={o.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="적립금 내역">
            {m.ledger.length === 0 ? (
              <p className="py-6 text-center text-[13px] text-sub">내역이 없습니다.</p>
            ) : (
              <table className="w-full text-[13px]">
                <tbody className="divide-y divide-line">
                  {m.ledger.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2 pr-3 text-sub">{fmtDate(r.createdAt)}</td>
                      <td className="py-2 pr-3 text-ink">
                        {pointKindLabel[r.kind]}
                        {r.memo && <span className="ml-1 text-sub">· {r.memo}</span>}
                        {r.orderNo && (
                          <Link href={`/admin/orders/${r.orderNo}`} className="ml-1 font-mono text-[12px] text-brand hover:underline">
                            {r.orderNo}
                          </Link>
                        )}
                        {r.pending && <span className="ml-1 text-[12px] text-[#b25e00]">({fmtDate(r.availableAt, false)}부터)</span>}
                        {r.delta > 0 && r.expiresAt && <span className="ml-1 text-[12px] text-sub">(유효기간 {fmtDate(r.expiresAt, false)}까지)</span>}
                      </td>
                      <td className={`py-2 text-right font-semibold ${r.delta > 0 ? "text-brand" : "text-ink"}`}>
                        {r.delta > 0 ? "+" : ""}
                        {won(r.delta)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        </div>

        <div className="space-y-5">
          {/* 등급이 하나도 없는 상점에는 보이지 않는다 */}
          {m.grade.grades.length > 0 && (
            <MemberGrade
              memberId={m.id}
              grades={m.grade.grades.map((g) => ({ id: g.id, name: g.name, discountPercent: g.discountPercent, pointRateBp: g.pointRateBp }))}
              gradeId={m.grade.gradeId}
              locked={m.grade.locked}
              stats={m.grade.stats}
              canEdit={isOwner && !m.withdrawnAt}
            />
          )}
          <MemberPoints memberId={m.id} balance={m.balance} canEdit={isOwner && !m.withdrawnAt} />
          <MemberCoupons
            memberId={m.id}
            canEdit={isOwner && !m.withdrawnAt}
            owned={m.coupons.map((c) => ({ id: c.id, name: c.name, description: c.description, state: c.state, expiresAt: c.expiresAt.toISOString() }))}
            options={coupons}
          />
          <MemberMemo memberId={m.id} memo={m.adminMemo} locked={m.locked} />
        </div>
      </div>
    </>
  );
}
