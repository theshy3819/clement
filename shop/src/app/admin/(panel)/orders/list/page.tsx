// 주문 상세목록: 주문상태·결제수단·미수금/취소/환불/적립금/쿠폰 조건, 기간 단추, 머리글 정렬, 합계 줄
import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Suspense } from "react";
import OrderBoard, { type BulkTo } from "@/components/admin/OrderBoard";
import { toBoardRows } from "@/components/admin/OrderStage";
import { adminBtn, adminInput, PageHeader, Pagination, TableSkeleton } from "@/components/admin/ui";
import { ITEM_STATUSES } from "@/lib/db/schema";
import { adminStatusLabel, PAYMENT_METHODS, paymentMethodLabel } from "@/lib/shop-types";
import { can } from "@/lib/admin-permissions";
import { requireAdmin } from "@/lib/server/admin/auth";
import { listAdminOrders, ORDER_LIST_KEYS, ORDER_SEARCH_FIELDS, ORDER_ST, readOrderListOpts } from "@/lib/server/admin/orders";
import { CARRIERS, getSettings } from "@/lib/server/settings";

export const metadata: Metadata = { title: "주문 상세목록" };

const PATH = "/admin/orders/list";

export default function Page(props: PageProps<"/admin/orders/list">) {
  return (
    <>
      <PageHeader
        title="주문 상세목록"
        desc="조건을 골라 주문을 자세히 찾습니다. 주문상태를 고르면 그 상태의 주문을 다음 단계로 한꺼번에 바꿀 수 있습니다. 금액 머리글을 누르면 정렬됩니다."
        action={
          <span className="flex flex-wrap gap-2">
            <Link href="/admin/orders/items" className={adminBtn.outline}>
              상품 단위로 보기
            </Link>
            <Link href="/admin/orders/tracking" className={adminBtn.outline}>
              송장 일괄 등록
            </Link>
          </span>
        }
      />
      <Suspense fallback={<TableSkeleton />}>
        <List {...props} />
      </Suspense>
    </>
  );
}

/** 주문상태를 골랐을 때 할 수 있는 일괄 처리 */
const ACTIONS: Record<string, BulkTo[]> = {
  pending_payment: ["paid", "cancelled"],
  paid: ["preparing", "shipped"],
  preparing: ["shipped"],
  shipped: ["delivered"],
};

const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** 기간 단추 (한국 시간 기준, 한 주는 일요일부터) */
function datePresets() {
  const today = new Date(Date.now() + 9 * 3600_000);
  const day = (n: number) => {
    const d = new Date(today);
    d.setUTCDate(d.getUTCDate() + n);
    return d;
  };
  const w = today.getUTCDay();
  const y = today.getUTCFullYear();
  const m = today.getUTCMonth();
  return [
    { label: "오늘", from: ymd(today), to: ymd(today) },
    { label: "어제", from: ymd(day(-1)), to: ymd(day(-1)) },
    { label: "이번주", from: ymd(day(-w)), to: ymd(today) },
    { label: "이번달", from: ymd(new Date(Date.UTC(y, m, 1))), to: ymd(today) },
    { label: "지난주", from: ymd(day(-w - 7)), to: ymd(day(-w - 1)) },
    { label: "지난달", from: ymd(new Date(Date.UTC(y, m - 1, 1))), to: ymd(new Date(Date.UTC(y, m, 0))) },
    { label: "전체", from: "", to: "" },
  ];
}

const FLAGS = [
  { key: "misu", label: "미수금" },
  { key: "cancel", label: "취소금액" },
  { key: "refund", label: "환불금액" },
  { key: "point", label: "적립금 사용" },
  { key: "coupon", label: "쿠폰 사용" },
] as const;

const METHODS = [{ key: "", label: "전체" }, ...PAYMENT_METHODS.map((m) => ({ key: m as string, label: paymentMethodLabel[m] }))];

async function List({ searchParams }: PageProps<"/admin/orders/list">) {
  const admin = await requireAdmin("orders");
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  // 이 화면은 단계(tab)를 쓰지 않는다
  const opts = { ...readOrderListOpts((k) => one(sp[k])), tab: "" };
  const page = Math.max(1, Number(one(sp.page)) || 1);

  const [list, settings] = await Promise.all([listAdminOrders({ ...opts, page }), getSettings()]);
  const canWrite = can(admin, "orders", "write");

  const href = (p: Record<string, string | number | undefined> = {}) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...opts, ...p })) if (v) u.set(k, String(v));
    const s = u.toString();
    return `${PATH}${s ? `?${s}` : ""}`;
  };
  // 같은 칸을 다시 누르면 방향을 뒤집는다
  const sortLink = (key: string) => href({ sort: key, dir: list.sort.key === key && list.sort.dir === "desc" ? "asc" : "desc" });
  const row = "flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px] text-ink";
  const head = "w-full shrink-0 text-[12px] font-bold text-sub sm:w-[64px]";

  return (
    <div className="space-y-4">
      <Form action={PATH} className="space-y-3 rounded-xl border border-line bg-white px-4 py-4">
        {opts.sort && <input type="hidden" name="sort" value={opts.sort} />}
        {opts.dir && <input type="hidden" name="dir" value={opts.dir} />}
        <div className={row}>
          <span className={head}>검색어</span>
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
            className={`${adminInput} min-w-[160px] flex-1 sm:max-w-[380px]`}
          />
        </div>
        <div className={row}>
          <span className={head}>주문상태</span>
          {[{ key: "", label: "전체" }, ...ORDER_ST].map((s) => (
            <label key={s.key} className="flex items-center gap-1.5">
              <input type="radio" name="st" value={s.key} defaultChecked={(opts.st ?? "") === s.key} />
              {s.label}
            </label>
          ))}
        </div>
        <div className={row}>
          <span className={head}>결제수단</span>
          {METHODS.map((m) => (
            <label key={m.key} className="flex items-center gap-1.5">
              <input type="radio" name="method" value={m.key} defaultChecked={(opts.method ?? "") === m.key} />
              {m.label}
            </label>
          ))}
        </div>
        <div className={row}>
          <span className={head}>기타선택</span>
          {FLAGS.map((f) => (
            <label key={f.key} className="flex items-center gap-1.5">
              <input type="checkbox" name={f.key} value="1" defaultChecked={opts[f.key] === "1"} />
              {f.label}
            </label>
          ))}
        </div>
        <div className={row}>
          <span className={head}>주문일자</span>
          <input type="date" name="from" defaultValue={opts.from} aria-label="주문일 시작" className={`${adminInput} w-[136px]`} />
          <span className="text-sub">~</span>
          <input type="date" name="to" defaultValue={opts.to} aria-label="주문일 끝" className={`${adminInput} w-[136px]`} />
          <span className="flex flex-wrap gap-1">
            {datePresets().map((d) => (
              <Link
                key={d.label}
                href={href({ from: d.from, to: d.to })}
                className={`${adminBtn.small} ${(opts.from ?? "") === d.from && (opts.to ?? "") === d.to ? "border-ink" : ""}`}
              >
                {d.label}
              </Link>
            ))}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button className={adminBtn.primary}>검색</button>
          <Link href={PATH} className={adminBtn.outline}>
            조건 지우기
          </Link>
        </div>
      </Form>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-sub">
          총 <b className="text-ink">{list.total.toLocaleString()}</b>건
        </p>
        {/* 지금 조건 그대로 내려받는다 (개인정보 포함 파일: 다운로드 기록이 남는다) */}
        <form action="/api/admin/orders/export" method="get" className="flex items-center gap-1.5">
          {ORDER_LIST_KEYS.map((k) => (k !== "tab" && opts[k] ? <input key={k} type="hidden" name={k} value={opts[k]} /> : null))}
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
        key={href({ page })}
        view="list"
        rows={toBoardRows(list.rows)}
        actions={canWrite ? (ACTIONS[opts.st ?? ""] ?? []) : []}
        carriers={CARRIERS.map((c) => c.name)}
        defaultCarrier={settings.shipping.defaultCarrier}
        canWrite={canWrite}
        sort={{
          key: list.sort.key,
          dir: list.sort.dir,
          links: { created: sortLink("created"), total: sortLink("total"), receipt: sortLink("receipt"), cancel: sortLink("cancel"), misu: sortLink("misu") },
        }}
        sums={list.sums}
      />

      <Pagination page={list.page} pages={list.pages} href={(p) => href({ page: p })} />
    </div>
  );
}
