import type { TrustPoint } from "@/lib/shop-copy";

/**
 * 상품 상세의 구매 안내 (예: 배송·교환 안내). 문구는 상점이 직접 적는다 (관리자 > 디자인 > 로고·소개의 구매 안내).
 * 적어 둔 것이 없으면 아무것도 그리지 않는다 — 상점이 지킬 수 없는 약속을 기본 문구로 내보내지 않는다.
 */
export function TrustPoints({ points, className = "" }: { points: readonly TrustPoint[]; className?: string }) {
  if (points.length === 0) return null;
  return (
    <ul className={`divide-y divide-line rounded-xl border border-line ${className}`}>
      {points.map((p, i) => (
        <li key={i} className="flex items-center gap-3 px-4 py-3.5">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-soft text-brand">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="m5 12.5 4.5 4.5L19 7.5" />
            </svg>
          </span>
          <div className="min-w-0">
            <p className="break-words text-[14px] font-bold text-ink">{p.title}</p>
            {p.desc && <p className="mt-0.5 break-words text-[12px] text-sub">{p.desc}</p>}
          </div>
        </li>
      ))}
    </ul>
  );
}
