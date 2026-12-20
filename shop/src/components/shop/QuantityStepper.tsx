"use client";

export function QuantityStepper({
  value,
  min = 1,
  max,
  onChange,
  disabled,
  size = "md",
}: {
  value: number;
  min?: number;
  max: number;
  onChange: (v: number) => void;
  disabled?: boolean;
  size?: "sm" | "md";
}) {
  const h = size === "sm" ? "h-8" : "h-10";
  const w = size === "sm" ? "w-8" : "w-10";
  const b = `${w} ${h} grid place-items-center text-[18px] text-ink disabled:text-[#ccc]`;
  return (
    <div className={`inline-flex items-center rounded-lg border border-line ${disabled ? "opacity-50" : ""}`}>
      <button type="button" aria-label="수량 줄이기" className={b} disabled={disabled || value <= min} onClick={() => onChange(value - 1)}>
        −
      </button>
      <span className={`${h} grid min-w-9 place-items-center text-[14px] font-semibold tabular-nums`} aria-live="polite">
        {value}
      </span>
      <button type="button" aria-label="수량 늘리기" className={b} disabled={disabled || value >= max} onClick={() => onChange(value + 1)}>
        +
      </button>
    </div>
  );
}
