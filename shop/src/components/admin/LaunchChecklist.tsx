import Link from "next/link";
import type { LaunchCheck } from "@/lib/server/admin/launch-check";

const Mark = ({ done, must }: { done: boolean; must: boolean }) => (
  <span
    aria-hidden
    className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-bold ${
      done ? "bg-[#e9f8ef] text-[#18794e]" : must ? "bg-[#fff0f0] text-[#d93036]" : "bg-[#f4f4f5] text-sub"
    }`}
  >
    {done ? "✓" : must ? "!" : "·"}
  </span>
);

function Row({ c }: { c: LaunchCheck }) {
  const must = c.level === "must";
  return (
    <li className="flex items-start gap-3 px-5 py-3">
      <Mark done={c.done} must={must} />
      <div className="min-w-0 flex-1">
        <p className={`text-[13px] font-semibold ${c.done ? "text-sub" : "text-ink"}`}>
          {c.title}
          <span className="sr-only"> ({c.done ? "완료" : must ? "오픈 전 필수" : "권장"})</span>
        </p>
        <p className="mt-0.5 text-[12px] leading-5 text-sub">{c.desc}</p>
      </div>
      {!c.done && c.href && c.action && (
        <Link
          href={c.href}
          {...(c.href === "/" ? { target: "_blank" } : {})}
          className="shrink-0 self-center rounded-md border border-line bg-white px-2.5 py-1.5 text-[12px] font-semibold whitespace-nowrap text-ink transition-colors hover:border-ink"
        >
          {c.action}
        </Link>
      )}
    </li>
  );
}

/**
 * 오픈 전 점검 목록. 꼭 해야 하는 것(must)이 남아 있으면 펼쳐서, 다 끝났으면 접어서 보여 준다.
 * 관리자 홈과 설치 마법사의 마지막 단계가 같이 쓴다.
 */
export function LaunchChecklist({ checks, setupHref, defaultOpen }: { checks: LaunchCheck[]; setupHref?: string; defaultOpen?: boolean }) {
  const must = checks.filter((c) => c.level === "must");
  const should = checks.filter((c) => c.level === "should");
  const mustLeft = must.filter((c) => !c.done).length;
  const shouldLeft = should.filter((c) => !c.done).length;
  const done = checks.filter((c) => c.done).length;
  const ready = mustLeft === 0;
  // 남은 것부터 보이게
  const order = (list: LaunchCheck[]) => [...list.filter((c) => !c.done), ...list.filter((c) => c.done)];

  return (
    <section aria-labelledby="launch-check-title" className={`rounded-xl border bg-white ${ready ? "border-line" : "border-[#f1dfb5]"}`}>
      <details open={defaultOpen ?? !ready} className="group">
        <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-4 gap-y-2 px-5 py-4 [&::-webkit-details-marker]:hidden">
          <div className="min-w-0 flex-1">
            <h2 id="launch-check-title" className="text-[14px] font-bold text-ink">
              오픈 전 점검
            </h2>
            <p className="mt-0.5 text-[12px] leading-5 text-sub">
              {ready
                ? shouldLeft > 0
                  ? `꼭 필요한 준비는 끝났습니다. 해 두면 좋은 일이 ${shouldLeft}개 남아 있습니다.`
                  : "오픈 준비가 모두 끝났습니다."
                : `고객에게 열기 전에 꼭 해야 하는 일이 ${mustLeft}개 남아 있습니다.`}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <div
              role="progressbar"
              aria-label="오픈 준비 진행"
              aria-valuemin={0}
              aria-valuemax={checks.length}
              aria-valuenow={done}
              className="h-1.5 w-24 overflow-hidden rounded-full bg-[#eeeef0]"
            >
              <div className={`h-full rounded-full ${ready ? "bg-[#18794e]" : "bg-brand"}`} style={{ width: `${checks.length ? (done / checks.length) * 100 : 0}%` }} />
            </div>
            <span className="text-[12px] font-semibold text-ink tabular-nums">
              {done}/{checks.length}
            </span>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="text-sub transition-transform group-open:rotate-180">
              <path d="M6 9l6 6 6-6" />
            </svg>
          </div>
        </summary>
        <div className="border-t border-line">
          <h3 className="px-5 pt-3 text-[12px] font-bold text-sub">오픈 전에 꼭</h3>
          <ul className="divide-y divide-line">
            {order(must).map((c) => (
              <Row key={c.id} c={c} />
            ))}
          </ul>
          {should.length > 0 && (
            <>
              <h3 className="border-t border-line px-5 pt-3 text-[12px] font-bold text-sub">해 두면 좋은 일</h3>
              <ul className="divide-y divide-line">
                {order(should).map((c) => (
                  <Row key={c.id} c={c} />
                ))}
              </ul>
            </>
          )}
          {setupHref && (
            <p className="border-t border-line px-5 py-3 text-[12px] text-sub">
              처음부터 차례로 채우고 싶다면{" "}
              <Link href={setupHref} className="font-semibold text-ink underline underline-offset-2">
                설치 마법사 다시 열기
              </Link>
            </p>
          )}
        </div>
      </details>
    </section>
  );
}
