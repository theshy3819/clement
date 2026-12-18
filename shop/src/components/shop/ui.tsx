import Link from "next/link";
import type { ReactNode } from "react";
import { minusWon, won } from "@/lib/format";
import { FieldShell } from "@/components/form-field";

export function PageTitle({ children, sub }: { children: ReactNode; sub?: ReactNode }) {
  return (
    <div className="mb-6 pt-6 lg:mb-10 lg:pt-12">
      <h1 className="text-[22px] font-bold tracking-tight text-ink lg:text-[28px]">{children}</h1>
      {sub && <div className="mt-1.5 text-[13px] text-sub">{sub}</div>}
    </div>
  );
}

/** wide: 사이트 공통 폭(목록·상세) · medium: 장바구니/주문서 · narrow: 단일 폼 */
export const Container = ({ children, size = "wide" }: { children: ReactNode; size?: "wide" | "medium" | "narrow" }) => (
  <div className="shell">
    <div className={size === "wide" ? "" : size === "medium" ? "mx-auto max-w-[1280px]" : "mx-auto max-w-[720px]"}>{children}</div>
  </div>
);

export const btn = {
  primary:
    "inline-flex h-12 items-center justify-center rounded-lg bg-ink px-5 text-[15px] font-bold text-white transition-colors hover:bg-black disabled:cursor-not-allowed disabled:bg-[#c8c8c8]",
  brand:
    "inline-flex h-12 items-center justify-center rounded-lg bg-brand px-5 text-[15px] font-bold text-on-brand transition-colors hover:bg-brand-hover disabled:cursor-not-allowed disabled:bg-[#c8c8c8]",
  outline:
    "inline-flex h-12 items-center justify-center rounded-lg border border-ink bg-white px-5 text-[15px] font-bold text-ink transition-colors hover:bg-[#f6f6f6] disabled:cursor-not-allowed disabled:border-[#c8c8c8] disabled:text-[#aaa]",
};

export const inputCls =
  "h-11 w-full rounded-lg border border-line bg-white px-3 text-[14px] text-ink outline-none transition-colors placeholder:text-[#aaa] focus:border-brand";

export function Field({ label, children, error, required }: { label: string; children: ReactNode; error?: string; required?: boolean }) {
  return (
    <FieldShell
      label={label}
      required={required}
      error={error}
      labelClassName="mb-1.5 block text-[13px] font-semibold text-ink"
      errorClassName="mt-1 block text-[12px] text-[#e5484d]"
    >
      {children}
    </FieldShell>
  );
}

export function SummaryRows({
  subtotal,
  gradeDiscount = 0,
  shippingFee,
  remoteFee = 0,
  productExtraFee = 0,
  discount = 0,
  couponDiscount = 0,
  pointsUsed = 0,
  total,
  totalLabel = "결제 예정 금액",
  freeThreshold = 0,
}: {
  /** 상품 금액 (회원 등급 할인 전) */
  subtotal: number;
  /** 회원 등급 할인. 주면 상품금액 아래에 따로 보여준다 */
  gradeDiscount?: number;
  /** 도서산간 추가배송비 포함 */
  shippingFee: number;
  remoteFee?: number;
  /** shippingFee 중 상품 개별 배송비. 주면 배송비 아래에 한 줄로 나눠 보여준다 */
  productExtraFee?: number;
  /** 할인 합계 (쿠폰·적립금을 따로 주면 그만큼은 따로 보여준다) */
  discount?: number;
  couponDiscount?: number;
  pointsUsed?: number;
  total: number;
  totalLabel?: string;
  /** 무료배송 기준. 주면 '○원 더 담으면 무료배송' 안내를 보여준다 */
  freeThreshold?: number;
}) {
  const remain = freeThreshold - subtotal;
  const baseFee = shippingFee - remoteFee;
  return (
    <dl className="space-y-2.5 text-[14px]">
      <div className="flex justify-between text-sub">
        <dt>상품금액</dt>
        <dd className="text-ink">{won(subtotal)}</dd>
      </div>
      {gradeDiscount > 0 && (
        <div className="flex justify-between text-sub">
          <dt>등급 할인</dt>
          <dd className="text-brand">{minusWon(gradeDiscount)}</dd>
        </div>
      )}
      <div className="flex justify-between text-sub">
        <dt>배송비</dt>
        <dd className="text-right text-ink">
          {baseFee ? `+${won(baseFee)}` : "무료"}
          {productExtraFee > 0 && (
            <span className="mt-0.5 block text-[12px] text-sub">
              기본 배송비 {baseFee - productExtraFee > 0 ? won(baseFee - productExtraFee) : "무료"} + 상품 개별 배송비 {won(productExtraFee)}
            </span>
          )}
        </dd>
      </div>
      {remoteFee > 0 && (
        <div className="flex justify-between text-sub">
          <dt>도서산간 추가배송비</dt>
          <dd className="text-ink">+{won(remoteFee)}</dd>
        </div>
      )}
      {couponDiscount > 0 && (
        <div className="flex justify-between text-sub">
          <dt>쿠폰 할인</dt>
          <dd className="text-brand">{minusWon(couponDiscount)}</dd>
        </div>
      )}
      {pointsUsed > 0 && (
        <div className="flex justify-between text-sub">
          <dt>적립금 사용</dt>
          <dd className="text-brand">{minusWon(pointsUsed)}</dd>
        </div>
      )}
      {discount - couponDiscount - pointsUsed > 0 && (
        <div className="flex justify-between text-sub">
          <dt>할인</dt>
          <dd className="text-brand">{minusWon(discount - couponDiscount - pointsUsed)}</dd>
        </div>
      )}
      {freeThreshold > 0 && subtotal > 0 && remain > 0 && (
        <p className="rounded-md bg-brand-soft px-3 py-2 text-[12px] text-brand">{won(remain)} 더 담으면 무료배송</p>
      )}
      <div className="flex items-baseline justify-between border-t border-line pt-3.5">
        <dt className="font-bold text-ink">{totalLabel}</dt>
        <dd className="text-[20px] font-extrabold text-ink">{won(total)}</dd>
      </div>
    </dl>
  );
}

export function EmptyState({ title, desc, action }: { title: string; desc?: string; action?: { href: string; label: string } }) {
  return (
    <div className="py-20 text-center">
      <p className="text-[16px] font-bold text-ink">{title}</p>
      {desc && <p className="mt-1.5 text-[13px] text-sub">{desc}</p>}
      {action && (
        <Link href={action.href} className={`${btn.outline} mt-6 h-11 text-[14px]`}>
          {action.label}
        </Link>
      )}
    </div>
  );
}

export const Skeleton = ({ className = "" }: { className?: string }) => (
  <div className={`animate-pulse rounded-lg bg-[#f0f0f2] ${className}`} />
);

export function GridSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-7 lg:grid-cols-4 lg:gap-x-6 2xl:grid-cols-5">
      {Array.from({ length: count }, (_, i) => (
        <div key={i}>
          <Skeleton className="aspect-square" />
          <Skeleton className="mt-3 h-4 w-3/4" />
          <Skeleton className="mt-2 h-4 w-1/2" />
        </div>
      ))}
    </div>
  );
}
