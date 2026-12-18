// 주문내역 단계별 화면의 공통 틀.
// 전체 주문 조회 · 입금전 관리 · 배송 준비중 관리 · 배송중 관리 · 배송완료 조회 · 취소/교환/반품/환불 이 이 틀을 같이 쓴다.
import Form from "next/form";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import OrderBoard, { type BulkTo } from "@/components/admin/OrderBoard";
import { adminBtn, adminInput, PageHeader, Pagination, TableSkeleton } from "@/components/admin/ui";
import { ITEM_STATUSES } from "@/lib/db/schema";
import { won } from "@/lib/format";
import { adminStatusLabel, PAYMENT_METHODS, paymentMethodLabel } from "@/lib/shop-types";
import { can } from "@/lib/admin-permissions";
import { requireAdmin } from "@/lib/server/admin/auth";
import { listAdminOrders, ORDER_SEARCH_FIELDS, ORDER_TABS, orderTabCounts, type AdminOrderRow, type OrderTab } from "@/lib/server/admin/orders";
import { CARRIERS, getSettings } from "@/lib/server/settings";

export const STAGE_PATH: Record<OrderTab, string> = {
  all: "/admin/orders",
  wait: "/admin/orders/wait",
  ready: "/admin/orders/ready",
  shipping: "/admin/orders/shipping",
  done: "/admin/orders/done",
  cancel: "/admin/orders/cancel",
};

const VIEW: Record<OrderTab, { title: string; desc: string; actions: BulkTo[] }> = {
  all: {
    title: "전체 주문 조회",
    desc: "모든 주문을 최근 순으로 봅니다. 주문번호를 누르면 주문 상세로 들어갑니다.",
    actions: ["paid", "preparing", "delivered"],
  },
  wait: {
    title: "입금전 관리",
    desc: "입금을 확인한 주문을 체크하고 [입금 → 준비]를 누르면 배송 준비중 관리로 넘어갑니다. 입금이 안 된 주문은 체크한 뒤 [취소]로 정리합니다.",
    actions: ["paid", "cancelled"],
  },
  ready: {
    title: "배송 준비중 관리",
    desc: "운송장번호를 넣고 [배송]을 누르면 배송중으로 넘어갑니다. 상품이 여러 개인 주문은 보낼 상품만 체크해 먼저 출고할 수 있고, 남은 상품은 여기에 그대로 남습니다. '입금' 건만 먼저 '준비'로 바꾸려면 체크한 뒤 [준비]를 누릅니다.",
    actions: ["preparing", "shipped"],
  },
  shipping: { title: "배송중 관리", desc: "배송이 끝난 주문을 체크한 뒤 [완료]를 누르면 배송완료로 넘어갑니다. '부분 출고' 주문은 이미 나간 상품만 완료되고, 남은 상품은 배송 준비중에서 보냅니다.", actions: ["delivered"] },
  done: { title: "배송완료 조회", desc: "배송이 끝난 주문입니다. 반품·교환은 주문번호를 눌러 들어간 주문 상세에서 상품별로 합니다.", actions: [] },
  cancel: { title: "취소/교환/반품/환불", desc: "취소·환불 처리는 주문번호를 눌러 들어간 주문 상세에서 상품별로 합니다. 잘못 취소한 주문은 [취소 철회]로 취소 전 상태로 되돌릴 수 있습니다.", actions: [] },
};

export const stageTitle = (view: OrderTab) => VIEW[view].title;

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** 목록에 넘길 줄 (날짜는 글자로) */
export const toBoardRows = (rows: AdminOrderRow[]) =>
  rows.map((r) => ({
    ...r,
    createdAt: r.createdAt.toISOString(),
    paidAt: r.paidAt?.toISOString() ?? null,
    shippedAt: r.shippedAt?.toISOString() ?? null,
    expiresAt: r.expiresAt.toISOString(),
    bankAccount: ((r.bankAccount ?? {}) as { account?: string }).account ?? "",
  }));

export default function OrderStage({ view, searchParams }: { view: OrderTab; searchParams: SearchParams }) {
  return (
    <>
      <PageHeader
        title={VIEW[view].title}
        desc={VIEW[view].desc}
        action={
          <Link href="/admin/orders/tracking" className={adminBtn.outline}>
            송장 일괄 등록
          </Link>
        }
      />
      <Suspense fallback={<TableSkeleton />}>
        <Stage view={view} searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Stage({ view, searchParams }: { view: OrderTab; searchParams: SearchParams }) {
  const admin = await requireAdmin("orders");
  const sp = await searchParams;
  const opts = { q: one(sp.q).trim(), field: one(sp.field), from: one(sp.from), to: one(sp.to), method: one(sp.method) };
  const page = Math.max(1, Number(one(sp.page)) || 1);
  const path = STAGE_PATH[view];
  const hrefOf = (to: string, p: Record<string, string | number | undefined> = {}) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...opts, ...p })) if (v) u.set(k, String(v));
    const s = u.toString();
    return `${to}${s ? `?${s}` : ""}`;
  };

  // 예전 주소(/admin/orders?tab=wait)로 들어오면 그 단계 화면으로 보낸다
  const oldTab = one(sp.tab) as OrderTab;
  if (view === "all" && oldTab !== "all" && oldTab in STAGE_PATH) redirect(hrefOf(STAGE_PATH[oldTab]));

  const [list, counts, settings] = await Promise.all([listAdminOrders({ ...opts, tab: view, page }), orderTabCounts(), getSettings()]);
  const canWrite = can(admin, "orders", "write");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1.5">
        {ORDER_TABS.map((t) => (
          <Link
            key={t.key}
            href={hrefOf(STAGE_PATH[t.key])}
            className={`rounded-full border px-3.5 py-1.5 text-[13px] ${
              view === t.key ? "border-ink bg-ink font-bold text-white" : "border-line bg-white text-sub hover:border-ink hover:text-ink"
            }`}
          >
            {t.label} <span className="opacity-70">{counts[t.key]}</span>
          </Link>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Form action={path} className="flex flex-1 flex-wrap items-center gap-1.5">
          {/* 검색 대상을 고르면 그 칸에서만 찾는다 (주문이 많을 때 엉뚱한 결과를 줄인다) */}
          <select name="field" defaultValue={opts.field} aria-label="검색 대상" className={`${adminInput} w-auto max-w-[150px]`}>
            <option value="">전체에서 검색</option>
            {ORDER_SEARCH_FIELDS.map((f) => (
              <option key={f.key} value={f.key}>
                {f.label}
              </option>
            ))}
          </select>
          <input
            name="q"
            type="search"
            defaultValue={opts.q}
            aria-label="검색어"
            placeholder="주문번호, 이름, 아이디, 입금자, 휴대폰, 송장번호, 상품명"
            className={`${adminInput} min-w-[160px] flex-1 sm:max-w-[320px]`}
          />
          <select name="method" defaultValue={opts.method} className={`${adminInput} w-auto max-w-[150px]`} aria-label="결제수단">
            <option value="">결제수단 전체</option>
            {PAYMENT_METHODS.map((m) => (
              <option key={m} value={m}>
                {paymentMethodLabel[m]}
              </option>
            ))}
          </select>
          <span className="flex items-center gap-1.5">
            <input type="date" name="from" defaultValue={opts.from} aria-label="주문일 시작" className={`${adminInput} w-[136px]`} />
            <span className="text-sub">~</span>
            <input type="date" name="to" defaultValue={opts.to} aria-label="주문일 끝" className={`${adminInput} w-[136px]`} />
          </span>
          <button className={adminBtn.primary}>검색</button>
          {(opts.q || opts.field || opts.method || opts.from || opts.to) && (
            <Link href={path} className={adminBtn.outline}>
              조건 지우기
            </Link>
          )}
        </Form>
        {/* 지금 조건 그대로 내려받는다 (개인정보 포함 파일: 다운로드 기록이 남는다). 상품 상태를 고르면 그 줄만 (주문내역출력) */}
        <form action="/api/admin/orders/export" method="get" className="flex items-center gap-1.5">
          {view !== "all" && <input type="hidden" name="tab" value={view} />}
          {opts.q && <input type="hidden" name="q" value={opts.q} />}
          {opts.field && <input type="hidden" name="field" value={opts.field} />}
          {opts.method && <input type="hidden" name="method" value={opts.method} />}
          {opts.from && <input type="hidden" name="from" value={opts.from} />}
          {opts.to && <input type="hidden" name="to" value={opts.to} />}
          <select name="item" defaultValue="" aria-label="내려받을 상품 상태" className={`${adminInput} w-auto max-w-[140px]`}>
            <option value="">상품 상태 전체</option>
            {ITEM_STATUSES.map((s) => (
              <option key={s} value={s}>
                {adminStatusLabel[s]}만
              </option>
            ))}
          </select>
          <button className={`${adminBtn.outline} shrink-0 whitespace-nowrap`}>엑셀 내려받기</button>
        </form>
      </div>

      <OrderBoard
        key={`${view}|${opts.q}|${opts.field}|${opts.from}|${opts.to}|${opts.method}|${page}`}
        view={view}
        rows={toBoardRows(list.rows)}
        actions={canWrite ? VIEW[view].actions : []}
        carriers={CARRIERS.map((c) => c.name)}
        defaultCarrier={settings.shipping.defaultCarrier}
        canWrite={canWrite}
      />

      <p className="text-[12px] text-sub">
        총 {list.total.toLocaleString()}건 · 주문금액 {won(list.sums.total)} · 받은 금액 {won(list.sums.receipt)} · 미수금 {won(list.sums.misu)}
      </p>
      <Pagination page={list.page} pages={list.pages} href={(p) => hrefOf(path, { page: p })} />
    </div>
  );
}
