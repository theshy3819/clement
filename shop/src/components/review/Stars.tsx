/** 별점 표시 (서버·클라이언트 공용) */
export function Stars({ rating, size = "sm" }: { rating: number; size?: "sm" | "md" | "lg" }) {
  const cls = size === "lg" ? "h-5 w-5" : size === "md" ? "h-4 w-4" : "h-3.5 w-3.5";
  const r = Math.round(rating);
  return (
    <span className="flex gap-0.5" role="img" aria-label={`별점 5점 중 ${rating}점`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <svg key={n} viewBox="0 0 20 20" className={`${cls} ${n <= r ? "fill-brand" : "fill-line"}`} aria-hidden>
          <path d="M10 1.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L10 14.9l-5.2 2.8 1-5.9L1.5 7.7l5.9-.8z" />
        </svg>
      ))}
    </span>
  );
}

/** 2026-12-08T… → 2026.12.08 (시간대와 무관하게 같은 값) */
/** 한국 날짜 (UTC 로 자르면 오전 9시 전 글이 전날로 보인다) */
export const day = (iso: string) => new Date(new Date(iso).getTime() + 9 * 3_600_000).toISOString().slice(0, 10).replaceAll("-", ".");
