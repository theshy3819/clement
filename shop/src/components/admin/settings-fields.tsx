"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import { FieldShell } from "@/components/form-field";
import { normalizeHex } from "@/lib/theme";
import { adminBtn } from "./ui";

export const Section = ({ title, desc, children, notice }: { title: string; desc?: ReactNode; children: ReactNode; notice?: ReactNode }) => (
  <section className="rounded-xl border border-line bg-white">
    <div className="border-b border-line px-5 py-3.5">
      <h2 className="text-[14px] font-bold text-ink">{title}</h2>
      {desc && <p className="mt-0.5 text-[12px] leading-5 text-sub">{desc}</p>}
    </div>
    {notice}
    <div className="grid gap-4 p-5 md:grid-cols-2">{children}</div>
  </section>
);

export const Field = ({ label, hint, children, wide, required }: { label: string; hint?: ReactNode; children: ReactNode; wide?: boolean; required?: boolean }) => (
  <FieldShell
    label={label}
    hint={hint}
    required={required}
    className={wide ? "md:col-span-2" : undefined}
    labelClassName="mb-1.5 block text-[13px] font-semibold text-ink"
    hintClassName="mt-1 block text-[12px] leading-5 text-sub"
  >
    {children}
  </FieldShell>
);

/** 켜고 끄는 항목 한 줄 (체크 상자 + 설명) */
export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: ReactNode }) {
  const id = useId();
  return (
    <div className="flex items-start gap-2.5">
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-describedby={hint ? `${id}-hint` : undefined} className="mt-0.5 h-4 w-4 shrink-0 accent-brand" />
      <div className="min-w-0">
        <label htmlFor={id} className="text-[13px] font-semibold text-ink">
          {label}
        </label>
        {hint && (
          <p id={`${id}-hint`} className="mt-0.5 text-[12px] leading-5 text-sub">
            {hint}
          </p>
        )}
      </div>
    </div>
  );
}

/** 색 고르기 + #rrggbb 직접 입력. 글자 칸이 아직 완성되지 않은 동안은 색 고르기 칸이 앞 색을 유지한다 */
export function ColorField({ label, text, value, onChange }: { label: string; text?: string; value: string; onChange: (v: string) => void }) {
  const hex = normalizeHex(value);
  return (
    <div className="flex items-center gap-2 text-[12px] font-semibold text-sub">
      {text && <span className="min-w-0 shrink">{text}</span>}
      <input type="color" aria-label={label} value={hex ?? "#000000"} onChange={(e) => onChange(e.target.value)} className="h-9 w-10 shrink-0 cursor-pointer rounded border border-line bg-white p-0.5" />
      <input
        aria-label={`${label} 코드`}
        aria-invalid={hex === null}
        value={value}
        onChange={(e) => onChange(e.target.value.trim())}
        // 칸을 떠날 때 "#fff" → "#ffffff" 로 맞춰 둔다
        onBlur={() => hex && hex !== value && onChange(hex)}
        maxLength={7}
        spellCheck={false}
        autoCapitalize="off"
        className={`h-9 w-[92px] shrink-0 rounded-lg border border-line bg-white px-3 font-mono text-[12px] text-ink outline-none transition-colors focus:border-ink ${hex === null ? "border-[#f3c4c6] text-[#d93036]" : ""}`}
      />
    </div>
  );
}

/** 올린 주소가 보여 줄 수 있는 이미지 주소인지 (서버 검사와 같은 규칙) */
const showable = (v: string) => /^\/[\w./-]+$/.test(v) || /^https:\/\/[^\s"'<>]+$/.test(v);

/**
 * 이미지 한 장 올리기 (로고·파비콘·공유 이미지). 올리면 주소가 값이 된다.
 * dark 는 미리 보기 바탕을 어둡게 (어두운 배경용 로고).
 */
export function ImageField({
  label,
  value,
  onChange,
  hint,
  dark,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (url: string) => void;
  hint?: ReactNode;
  dark?: boolean;
  disabled?: boolean;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function upload(file: File) {
    setBusy(true);
    setError(null);
    try {
      const body = new FormData();
      body.set("file", file);
      const res = await fetch("/api/admin/uploads", { method: "POST", body });
      const json = (await res.json().catch(() => null)) as { url?: string; error?: { message?: string } } | null;
      if (!res.ok || !json?.url) throw new Error(json?.error?.message ?? "이미지를 올리지 못했습니다.");
      onChange(json.url);
    } catch (e) {
      setError(e instanceof Error ? e.message : "이미지를 올리지 못했습니다.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div role="group" aria-labelledby={`${id}-label`}>
      <span id={`${id}-label`} className="mb-1.5 block text-[13px] font-semibold text-ink">
        {label}
      </span>
      <div className="flex items-center gap-3">
        <div className={`grid h-16 w-28 shrink-0 place-items-center overflow-hidden rounded-lg border border-line ${dark ? "bg-[#1a1a1a]" : "bg-[#fafafa]"}`}>
          {value && showable(value) ? (
            // 관리자 미리 보기: 저장소 주소가 여러 종류라 next/image 대신 그대로 싣는다
            // eslint-disable-next-line @next/next/no-img-element
            <img src={value} alt="" className="max-h-full max-w-full object-contain" />
          ) : (
            <span className={`text-[11px] ${dark ? "text-white/50" : "text-[#aaa]"}`}>없음</span>
          )}
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <label className={`${adminBtn.small} cursor-pointer focus-within:border-ink focus-within:ring-2 focus-within:ring-ink/20 ${disabled || busy ? "pointer-events-none text-[#c8c8c8]" : ""}`}>
            <input
              ref={input}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              aria-label={`${label} 파일 고르기`}
              className="sr-only"
              disabled={disabled || busy}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void upload(f);
              }}
            />
            {busy ? "올리는 중…" : value ? "바꾸기" : "이미지 올리기"}
          </label>
          {value && !busy && (
            <button type="button" disabled={disabled} onClick={() => onChange("")} className="text-[12px] font-semibold text-sub underline-offset-2 hover:text-ink hover:underline">
              지우기
            </button>
          )}
        </div>
      </div>
      {error && (
        <p role="alert" className="mt-1.5 text-[12px] text-[#d93036]">
          {error}
        </p>
      )}
      {hint && <p className="mt-1.5 text-[12px] leading-5 text-sub">{hint}</p>}
    </div>
  );
}

/** 한 줄에 하나씩 적는 목록 칸의 글 ↔ 배열 */
export const linesOf = (text: string) =>
  text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
