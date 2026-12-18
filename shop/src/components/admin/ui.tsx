import Link from "next/link";
import type { ReactNode } from "react";
import { adminStatusLabel, type ItemStatus, type OrderStatus } from "@/lib/shop-types";

export const fmtDate = (d: Date | string | null | undefined, withTime = true) =>
  d
    ? new Date(d).toLocaleString("ko-KR", {
        timeZone: "Asia/Seoul",
        year: "2-digit",
        month: "2-digit",
        day: "2-digit",
        ...(withTime ? { hour: "2-digit", minute: "2-digit", hour12: false } : {}),
      })
    : "-";

export const fmtPhone = (p: string) => p.replace(/^(\d{3})(\d{3,4})(\d{4})$/, "$1-$2-$3");

export function PageHeader({ title, desc, action }: { title: string; desc?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-[22px] font-bold tracking-tight text-ink">{title}</h1>
        {desc && <p className="mt-1 text-[13px] text-sub">{desc}</p>}
      </div>
      {action}
    </div>
  );
}

export const Card = ({ children, className = "", title, id }: { children: ReactNode; className?: string; title?: ReactNode; id?: string }) => (
  <section id={id} className={`rounded-xl border border-line bg-white ${className}`}>
    {title && <h2 className="border-b border-line px-5 py-3.5 text-[14px] font-bold text-ink">{title}</h2>}
    <div className="p-5">{children}</div>
  </section>
);

export const adminBtn = {
  primary:
    "inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-ink px-4 text-[13px] font-bold text-white transition-colors hover:bg-black disabled:cursor-not-allowed disabled:bg-[#c8c8c8]",
  brand:
    "inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-brand px-4 text-[13px] font-bold text-on-brand transition-colors hover:bg-brand-hover disabled:cursor-not-allowed disabled:bg-[#c8c8c8]",
  outline:
    "inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-line bg-white px-4 text-[13px] font-semibold text-ink transition-colors hover:border-ink disabled:cursor-not-allowed disabled:text-[#aaa]",
  small:
    "inline-flex h-8 items-center justify-center rounded-md border border-line bg-white px-2.5 text-[12px] font-semibold text-ink transition-colors hover:border-ink disabled:cursor-not-allowed disabled:text-[#c8c8c8] disabled:hover:border-line",
  danger:
    "inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-[#f3c4c6] bg-white px-4 text-[13px] font-semibold text-[#d93036] transition-colors hover:bg-[#fff5f5] disabled:cursor-not-allowed disabled:text-[#e9a0a3]",
};

export const adminInput =
  "h-10 w-full rounded-lg border border-line bg-white px-3 text-[13px] text-ink outline-none transition-colors placeholder:text-[#aaa] focus:border-ink";

const orderTone: Record<OrderStatus | ItemStatus, string> = {
  pending_payment: "bg-[#f4f4f5] text-sub",
  paid: "bg-[#fff4e5] text-[#b25e00]",
  preparing: "bg-brand-soft text-brand",
  shipped: "bg-[#e8f3ff] text-[#1764c0]",
  delivered: "bg-[#e9f8ef] text-[#18794e]",
  cancelled: "bg-[#fff0f0] text-[#d93036]",
  expired: "bg-[#f4f4f5] text-[#999]",
  returned: "bg-[#fff0f0] text-[#b4232a]",
  soldout: "bg-[#fff0f0] text-[#b4232a]",
  exchanged: "bg-[#f3eefe] text-[#6b3fc4]",
};

/** 관리자 화면 이름(주문·입금·준비·배송·완료·취소·반품·품절·교환)으로 보여 준다 */
export const OrderStatusBadge = ({ status }: { status: OrderStatus | ItemStatus; method?: string | null }) => (
  <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[12px] font-bold whitespace-nowrap ${orderTone[status] ?? ""}`}>
    {adminStatusLabel[status]}
  </span>
);

/** 교환 처리 창으로 교환한 주문상품 줄 표시 (교환 전 · 교환 상품) */
export const ExchangeTag = ({ role }: { role: "old" | "new" }) => (
  <span
    className={`ml-1.5 inline-flex h-5 items-center whitespace-nowrap rounded px-1.5 align-middle text-[11px] font-semibold ${role === "old" ? "bg-[#f3eefe] text-[#6b3fc4]" : "bg-brand-soft text-brand"}`}
  >
    {role === "old" ? "교환 전" : "교환 상품"}
  </span>
);

export const productStatusLabel = { active: "판매중", hidden: "숨김", soldout: "품절" } as const;
const productTone = { active: "bg-[#e9f8ef] text-[#18794e]", hidden: "bg-[#f4f4f5] text-sub", soldout: "bg-[#fff0f0] text-[#d93036]" };

export const ProductStatusBadge = ({ status }: { status: keyof typeof productStatusLabel }) => (
  <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[12px] font-bold whitespace-nowrap ${productTone[status]}`}>
    {productStatusLabel[status]}
  </span>
);

export function Pagination({ page, pages, href }: { page: number; pages: number; href: (p: number) => string }) {
  if (pages <= 1) return null;
  const from = Math.max(1, page - 4);
  const nums = Array.from({ length: Math.min(9, pages - from + 1) }, (_, i) => from + i);
  return (
    <nav className="mt-6 flex justify-center gap-1">
      {nums.map((n) => (
        <Link
          key={n}
          href={href(n)}
          className={`grid h-9 min-w-9 place-items-center rounded-lg px-2 text-[13px] ${n === page ? "bg-ink font-bold text-white" : "text-sub hover:bg-[#f4f4f5]"}`}
        >
          {n}
        </Link>
      ))}
    </nav>
  );
}

export const TableSkeleton = ({ rows = 8 }: { rows?: number }) => (
  <div className="space-y-2">
    {Array.from({ length: rows }, (_, i) => (
      <div key={i} className="h-12 animate-pulse rounded-lg bg-[#f2f2f4]" />
    ))}
  </div>
);
