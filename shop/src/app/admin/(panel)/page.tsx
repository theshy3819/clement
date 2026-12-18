import Link from "next/link";
import { Suspense } from "react";
import {
  Card,
  fmtDate,
  OrderStatusBadge,
  PageHeader,
  TableSkeleton,
} from "@/components/admin/ui";
import { CompanyInfoNotice } from "@/components/admin/CompanyInfoNotice";
import { LaunchChecklist } from "@/components/admin/LaunchChecklist";
import { ADMIN_MENUS, can, type AdminMenu } from "@/lib/admin-permissions";
import { won } from "@/lib/format";
import { requireAdmin } from "@/lib/server/admin/auth";
import { getLaunchChecks } from "@/lib/server/admin/launch-check";
import { CRON_JOB_LABEL, CRON_STALE_MS, lastCronRuns, type CronStatus } from "@/lib/server/cron";
import { dashboardStats, listAdminOrders } from "@/lib/server/admin/orders";
import { pendingClaimCount } from "@/lib/server/claims";
import { unansweredInquiryCount } from "@/lib/server/inquiries";
import { unansweredQuestionCount } from "@/lib/server/questions";
import { memberSummary } from "@/lib/server/admin/members";
import { dashboardWidgets } from "@/lib/server/admin/stats";
import { listAdminPoints, pointKindLabel } from "@/lib/server/points";
import { pendingReviewCount } from "@/lib/server/reviews";
import { withJosa } from "@/lib/josa";

export default function AdminDashboardPage(props: PageProps<"/admin">) {
  return (
    <>
      <PageHeader
        title="쇼핑몰 현황"
        desc="처리할 주문과 재고를 한눈에 확인하세요."
      />
      <Suspense fallback={<TableSkeleton rows={6} />}>
        <Dashboard {...props} />
      </Suspense>
    </>
  );
}

async function Dashboard({ searchParams }: PageProps<"/admin">) {
  const admin = await requireAdmin();
  const denied = (await searchParams).denied;
  const deniedLabel =
    denied === "owner"
      ? "대표 관리자 전용 메뉴"
      : typeof denied === "string" && denied in ADMIN_MENUS
        ? `'${ADMIN_MENUS[denied as AdminMenu].label}' 메뉴`
        : null;
  const canOrders = can(admin, "orders");
  const canMembers = can(admin, "members");
  const isOwner = admin.role === "owner";
  const [stats, recent, unanswered, pendingReviews, widgets, members, points, inquiries, launch, cron, pendingClaims] = await Promise.all([
    dashboardStats(),
    canOrders ? listAdminOrders({ page: 1 }) : null,
    can(admin, "reviews") ? unansweredQuestionCount() : 0,
    can(admin, "reviews") ? pendingReviewCount() : 0,
    can(admin, "stats") ? dashboardWidgets() : null,
    canMembers ? memberSummary() : null,
    canMembers ? listAdminPoints({ page: 1 }) : null,
    can(admin, "reviews") ? unansweredInquiryCount() : 0,
    // 오픈 전 점검과 자동 처리 상태는 대표에게만 (설정을 바꿀 수 있는 사람). 읽지 못해도 나머지 화면은 그대로 나온다
    isOwner ? getLaunchChecks().catch((e) => (console.error("[admin] 오픈 전 점검 실패", e), null)) : null,
    isOwner || canOrders ? lastCronRuns().catch(() => null) : null,
    canOrders ? pendingClaimCount() : 0,
  ]);
  const tiles = [
    { label: "입금전", value: stats.counts.wait, href: "/admin/orders/wait", menu: "orders" },
    { label: "배송준비중", value: stats.counts.ready, href: "/admin/orders/ready", accent: true, menu: "orders" },
    { label: "배송중", value: stats.counts.shipping, href: "/admin/orders/shipping", menu: "orders" },
    {
      label: "환불 필요 (재고 없음)",
      value: stats.refundNeeded,
      href: "/admin/orders/cancel",
      accent: stats.refundNeeded > 0,
      menu: "orders",
    },
    {
      label: "결제 확인 필요 (카드)",
      value: stats.payIssue,
      href: "/admin/orders/cancel",
      accent: stats.payIssue > 0,
      menu: "orders",
    },
    {
      label: "취소·반품 신청",
      value: pendingClaims,
      href: "/admin/claims?status=requested",
      accent: pendingClaims > 0,
      menu: "orders",
    },
    { label: "재고 부족 옵션 (통보수량 이하)", value: stats.lowStockOptions, href: "/admin/products?low=1", menu: "products" },
    {
      label: "답변 대기 상품문의",
      value: unanswered,
      href: "/admin/questions?answered=no",
      accent: unanswered > 0,
      menu: "reviews",
    },
    {
      label: "답변 대기 1:1 문의",
      value: inquiries,
      href: "/admin/inquiries?answered=no",
      accent: inquiries > 0,
      menu: "reviews",
    },
    {
      label: "승인 대기 후기",
      value: pendingReviews,
      href: "/admin/reviews?status=pending",
      accent: pendingReviews > 0,
      menu: "reviews",
    },
  ].filter((t) => can(admin, t.menu as AdminMenu));

  return (
    <div className="space-y-6">
      {deniedLabel && (
        <p
          role="alert"
          className="rounded-xl border border-[#f3c4c6] bg-[#fff8f8] px-5 py-3.5 text-[13px] text-[#d93036]"
        >
          {withJosa(deniedLabel, "을/를")} 볼 권한이 없습니다. 필요하면 대표 관리자에게
          권한을 요청해 주세요.
        </p>
      )}
      {/* 푸터에 표시해야 하는 사업자 정보가 비어 있으면 알린다 */}
      <CompanyInfoNotice canEdit={admin.role === "owner"} />
      {launch && <LaunchChecklist checks={launch} setupHref="/admin/setup" />}
      {tiles.length === 0 && !can(admin, "stats") && (
        <p className="rounded-xl border border-line bg-white px-5 py-10 text-center text-[13px] text-sub">
          아직 열린 메뉴가 없습니다. 대표 관리자에게 필요한 메뉴 권한을 요청해
          주세요.
        </p>
      )}
      {(tiles.length > 0 || can(admin, "stats")) && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 2xl:grid-cols-6">
          {tiles.map((t) => (
            <Link
              key={t.label}
              href={t.href}
              className="rounded-xl border border-line bg-white p-5 transition-colors hover:border-ink"
            >
              <p className="text-[12px] text-sub">{t.label}</p>
              <p
                className={`mt-2 text-[28px] font-extrabold ${t.accent && t.value ? "text-brand" : "text-ink"}`}
              >
                {t.value}
              </p>
            </Link>
          ))}
          {widgets && (
            <Link
              href="/admin/stats"
              title="오늘 들어온 주문 중 결제 완료된 주문의 순매출 (취소·부분취소·환불 제외). 매출현황과 같은 계산입니다."
              className="col-span-2 rounded-xl border border-line bg-white p-5 transition-colors hover:border-ink lg:col-span-1"
            >
              <p className="text-[12px] text-sub">오늘 매출 (결제 {widgets.today.cnt.toLocaleString()}건)</p>
              <p className="mt-2 text-[24px] font-extrabold text-ink">{won(widgets.today.net)}</p>
              {(widgets.today.waitCnt > 0 || widgets.today.refundCnt > 0) && (
                <p className="mt-1 text-[12px] text-sub">
                  {[
                    widgets.today.waitCnt > 0 && `입금대기 ${widgets.today.waitCnt.toLocaleString()}건`,
                    widgets.today.refundCnt > 0 && `결제 후 취소 ${widgets.today.refundCnt.toLocaleString()}건`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              )}
            </Link>
          )}
        </div>
      )}

      {widgets && <Widgets data={widgets} />}

      {cron && <CronCard runs={cron} now={new Date()} secretSet={!!process.env.CRON_SECRET?.trim()} />}

      {(members || points) && (
        <div className="grid gap-4 lg:grid-cols-2">
          {members && (
            <Card
              title={
                <span className="flex items-center justify-between">
                  회원 · 오늘 가입 {members.today}명 / 전체 {members.total.toLocaleString()}명
                  <Link href="/admin/members" className="text-[12px] font-normal text-sub hover:text-ink">
                    탈퇴 {members.withdrawn}명 · 전체 보기
                  </Link>
                </span>
              }
            >
              <ul className="-my-2 divide-y divide-line text-[13px]">
                {members.recent.map((m) => (
                  <li key={m.id}>
                    <Link href={`/admin/members/${m.id}`} className="flex items-center gap-3 py-2.5 hover:bg-[#fafafa]">
                      <span className="font-semibold text-ink">{m.name}</span>
                      <span className="min-w-0 flex-1 truncate text-sub">{m.email}</span>
                      <span className="text-[12px] text-sub">{fmtDate(m.createdAt)}</span>
                    </Link>
                  </li>
                ))}
                {members.recent.length === 0 && <li className="py-6 text-center text-sub">회원이 없습니다.</li>}
              </ul>
            </Card>
          )}
          {points && (
            <Card
              title={
                <span className="flex items-center justify-between">
                  최근 적립금 내역
                  <Link href="/admin/points" className="text-[12px] font-normal text-sub hover:text-ink">
                    전체 보기
                  </Link>
                </span>
              }
            >
              <ul className="-my-2 divide-y divide-line text-[13px]">
                {points.rows.slice(0, 5).map((r) => (
                  <li key={r.id} className="flex items-center gap-3 py-2.5">
                    <span className="font-semibold text-ink">{r.name}</span>
                    <span className="min-w-0 flex-1 truncate text-sub">
                      {pointKindLabel[r.kind]}
                      {r.memo && ` · ${r.memo}`}
                    </span>
                    <span className={`font-semibold ${r.delta < 0 ? "text-[#d93036]" : "text-ink"}`}>
                      {r.delta > 0 ? "+" : ""}
                      {r.delta.toLocaleString()}
                    </span>
                  </li>
                ))}
                {points.rows.length === 0 && <li className="py-6 text-center text-sub">내역이 없습니다.</li>}
              </ul>
            </Card>
          )}
        </div>
      )}

      {recent && (
        <Card
          title={
            <span className="flex items-center justify-between">
              최근 주문
              <Link
                href="/admin/orders"
                className="text-[12px] font-normal text-sub hover:text-ink"
              >
                전체 보기
              </Link>
            </span>
          }
        >
          {recent.rows.length === 0 ? (
            <p className="py-10 text-center text-[13px] text-sub">
              아직 주문이 없습니다.
            </p>
          ) : (
            <ul className="-my-2 divide-y divide-line">
              {recent.rows.slice(0, 10).map((o) => (
                <li key={o.orderNo}>
                  <Link
                    href={`/admin/orders/${o.orderNo}`}
                    className="flex items-center gap-3 py-3 text-[13px] hover:bg-[#fafafa]"
                  >
                    <span className="w-[150px] shrink-0 font-mono text-[12px] text-sub">
                      {o.orderNo}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-ink">
                      {o.itemSummary}{" "}
                      <span className="text-sub">· {o.ordererName}</span>
                    </span>
                    <span className="hidden w-[110px] text-right font-semibold text-ink sm:block">
                      {won(o.total)}
                    </span>
                    <span className="hidden w-[110px] text-right text-[12px] text-sub md:block">
                      {fmtDate(o.createdAt)}
                    </span>
                    <span className="w-[92px] text-right">
                      <OrderStatusBadge status={o.status} />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </div>
  );
}

type WidgetData = Awaited<ReturnType<typeof dashboardWidgets>>;

/** 몇 분·시간·일 전인지 */
function ago(from: Date, now: Date) {
  const min = Math.max(0, Math.round((now.getTime() - from.getTime()) / 60_000));
  if (min < 1) return "방금";
  if (min < 60) return `${min}분 전`;
  if (min < 60 * 48) return `${Math.round(min / 60)}시간 전`;
  return `${Math.round(min / 1440)}일 전`;
}

/** 자동 처리(크론)가 마지막으로 언제 돌았는지. 멈췄거나 실패했으면 눈에 띄게 알린다 */
function CronCard({ runs, now, secretSet }: { runs: CronStatus[]; now: Date; secretSet: boolean }) {
  const last = runs.reduce<Date | null>((m, r) => (!m || r.startedAt > m ? r.startedAt : m), null);
  const stale = !last || now.getTime() - last.getTime() > CRON_STALE_MS;
  const failed = runs.filter((r) => r.ok === false);
  const bad = stale || failed.length > 0;
  return (
    <section className={`rounded-xl border bg-white ${bad ? "border-[#f3c4c6]" : "border-line"}`}>
      <details className="group">
        <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3.5 [&::-webkit-details-marker]:hidden">
          <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${bad ? "bg-[#d93036]" : "bg-[#18794e]"}`} />
          <h2 className="text-[14px] font-bold text-ink">자동 처리</h2>
          <p className={`min-w-0 flex-1 text-[13px] ${bad ? "text-[#d93036]" : "text-sub"}`}>
            {!last
              ? secretSet
                ? "아직 한 번도 실행되지 않았습니다. 예약 실행(크론) 설정을 확인해 주세요."
                : "서버에 CRON_SECRET 환경변수가 없어 실행되지 않습니다."
              : stale
                ? `마지막 실행 ${ago(last, now)}. 30분 넘게 멈춰 있습니다. 예약 실행(크론) 설정을 확인해 주세요.`
                : failed.length
                  ? `마지막 실행 ${ago(last, now)} · 실패한 작업 ${failed.length}개`
                  : `마지막 실행 ${ago(last, now)} · 정상`}
          </p>
          <span className="text-[12px] text-sub group-open:hidden">자세히</span>
          <span className="hidden text-[12px] text-sub group-open:inline">접기</span>
        </summary>
        <div className="border-t border-line px-5 py-3">
          <p className="mb-2 text-[12px] leading-5 text-sub">미입금 주문 자동 취소, 자동 배송완료, 쿠폰 자동 발급을 10분마다 처리합니다. 멈추면 취소되지 않은 주문에 재고가 묶입니다.</p>
          {runs.length === 0 ? (
            <p className="py-4 text-center text-[13px] text-sub">실행 기록이 없습니다.</p>
          ) : (
            <ul className="divide-y divide-line text-[13px]">
              {runs.map((r) => (
                <li key={r.job} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-2">
                  <span className="min-w-0 flex-1 text-ink">{CRON_JOB_LABEL[r.job] ?? r.job}</span>
                  <span className={`text-[12px] font-semibold ${r.ok === false ? "text-[#d93036]" : r.ok === null ? "text-[#b25e00]" : "text-[#18794e]"}`}>
                    {r.ok === false ? "실패" : r.ok === null ? "실행 중 또는 중단됨" : "정상"}
                  </span>
                  <span className="w-[72px] text-right text-[12px] text-sub">{ago(r.startedAt, now)}</span>
                  {r.ok === false && <span className="w-full text-[12px] break-all text-[#d93036]">{String((r.detail as { error?: unknown } | null)?.error ?? "오류 내용이 기록되지 않았습니다.")}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </details>
    </section>
  );
}

/** 최근 7일 주문현황 막대 + 결제수단별 3일 */
function Widgets({ data }: { data: WidgetData }) {
  const max = Math.max(1, ...data.week.map((d) => Math.max(d.amount, d.cancelled)));
  const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`;
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <Card title="최근 7일 주문현황 (주문일 기준)">
        <div className="flex h-44 items-end gap-2">
          {data.week.map((d) => (
            <div key={d.day} className="flex flex-1 flex-col items-center gap-1" title={`${d.day} 주문 ${d.orders}건 ${won(d.amount)} · 취소 ${won(d.cancelled)}`}>
              <div className="flex h-32 w-full items-end justify-center gap-0.5">
                <div className="w-1/2 max-w-5 rounded-t bg-brand" style={{ height: `${(d.amount / max) * 100}%` }} />
                <div className="w-1/2 max-w-5 rounded-t bg-[#f3a5a8]" style={{ height: `${(d.cancelled / max) * 100}%` }} />
              </div>
              <span className="text-[11px] text-sub">{md(d.day)}</span>
              <span className="text-[11px] font-semibold text-ink">{d.orders}건</span>
            </div>
          ))}
        </div>
        <p className="mt-2 flex gap-4 text-[12px] text-sub">
          <span>
            <i className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-brand" />
            주문 {won(data.week.reduce((a, d) => a + d.amount, 0))}
          </span>
          <span>
            <i className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-[#f3a5a8]" />
            취소 {won(data.week.reduce((a, d) => a + d.cancelled, 0))}
          </span>
          <span>미입금 취소·만료 주문은 뺍니다</span>
        </p>
      </Card>
      <Card title="결제수단별 주문현황 (최근 3일)">
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead className="text-left text-[12px] text-sub">
              <tr>
                <th className="py-1.5 font-semibold">결제수단</th>
                {data.methods.days.map((d) => (
                  <th key={d} className="py-1.5 text-right font-semibold">
                    {md(d)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {data.methods.rows.map((r) => (
                <tr key={r.label}>
                  <td className="py-2 text-ink">{r.label}</td>
                  {r.cells.map((c, i) => (
                    <td key={i} className={`py-2 text-right ${c.count ? "text-ink" : "text-[#ccc]"}`}>
                      {won(c.amount)}
                      <span className="block text-[11px] text-sub">{c.count}건</span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-[12px] text-sub">결제할 금액(쿠폰·적립금 뺀 값) 기준. 미입금 취소·만료 주문은 뺍니다.</p>
      </Card>
    </div>
  );
}
