// 주문 단계 표시: 주문서 → 결제 → 완료. 주문서·결제·주문 완료 화면 머리에 둔다.
const STEPS = ["주문서", "결제", "완료"] as const;

/** current: 지금 단계 (1 주문서 · 2 결제 · 3 완료). 지난 단계는 체크 표시로 바뀐다 */
export function CheckoutSteps({ current }: { current: 1 | 2 | 3 }) {
  return (
    <ol aria-label="주문 단계" className="mb-6 flex items-center gap-2 text-[12px] sm:text-[13px]">
      {STEPS.map((label, i) => {
        const n = i + 1;
        const done = n < current;
        const now = n === current;
        return (
          <li key={label} aria-current={now ? "step" : undefined} className="flex min-w-0 flex-1 items-center gap-2 last:flex-none">
            <span
              className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-[11px] font-bold ${
                now ? "bg-brand text-on-brand" : done ? "bg-brand-soft text-brand" : "bg-[#f0f0f2] text-sub"
              }`}
            >
              {done ? (
                <svg viewBox="0 0 24 24" aria-hidden className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                  <path d="m5 12 5 5 9-10" />
                </svg>
              ) : (
                n
              )}
            </span>
            <span className={`shrink-0 ${now ? "font-bold text-ink" : "text-sub"}`}>
              {label}
              {done && <span className="sr-only"> (마침)</span>}
            </span>
            {n < STEPS.length && <span aria-hidden className={`h-px min-w-3 flex-1 ${done ? "bg-brand/40" : "bg-line"}`} />}
          </li>
        );
      })}
    </ol>
  );
}
