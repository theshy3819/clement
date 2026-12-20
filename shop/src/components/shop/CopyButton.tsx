"use client";

import { useEffect, useRef, useState } from "react";

/** 주문번호·계좌번호처럼 그대로 옮겨 적는 값을 복사한다. 복사하지 못하는 브라우저에서는 값을 직접 고르라고 알린다 */
export function CopyButton({ value, label }: { value: string; label: string }) {
  const [state, setState] = useState<"idle" | "done" | "failed">("idle");
  const timer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timer.current) window.clearTimeout(timer.current);
    },
    [],
  );

  async function copy() {
    let ok = false;
    try {
      await navigator.clipboard.writeText(value);
      ok = true;
    } catch {
      ok = false;
    }
    setState(ok ? "done" : "failed");
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState("idle"), 2500);
  }

  return (
    <button
      type="button"
      onClick={copy}
      aria-label={`${label} 복사`}
      className="inline-flex min-h-8 shrink-0 items-center rounded-md border border-line bg-white px-2.5 text-[12px] font-semibold text-ink transition-colors hover:border-ink"
    >
      <span aria-live="polite">{state === "done" ? "복사했어요" : state === "failed" ? "길게 눌러 복사해 주세요" : "복사"}</span>
    </button>
  );
}
