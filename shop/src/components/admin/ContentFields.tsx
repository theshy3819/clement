"use client";

import { useRef, useState } from "react";
import { api } from "@/lib/client/api";
import { adminBtn, adminInput } from "./ui";
import { withJosa } from "@/lib/josa";
import { FieldShell } from "@/components/form-field";
import { thumbSrc } from "@/lib/image";
import { uploadImage } from "@/lib/client/upload";

/** Date(ISO) → datetime-local 값 (한국 시간) */
export const toKstLocal = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() + 9 * 3600_000).toISOString().slice(0, 16) : "");

/** 노출 기간 한 줄 요약 */
export function periodText(startsAt: string | null, endsAt: string | null) {
  const f = (iso: string) => toKstLocal(iso).replace("T", " ");
  if (!startsAt && !endsAt) return "항상";
  return `${startsAt ? f(startsAt) : "지금"} ~ ${endsAt ? f(endsAt) : "계속"}`;
}

/** 지금 보이는 중인지 (화면 표시용) */
export function liveState(active: boolean, startsAt: string | null, endsAt: string | null, now: number) {
  if (!active) return { label: "숨김", cls: "bg-[#f2f2f2] text-sub" };
  if (startsAt && new Date(startsAt).getTime() > now) return { label: "예약", cls: "bg-[#fff4e5] text-[#b25e00]" };
  if (endsAt && new Date(endsAt).getTime() <= now) return { label: "기간 끝남", cls: "bg-[#f2f2f2] text-sub" };
  return { label: "노출 중", cls: "bg-brand/10 text-brand" };
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <FieldShell label={label} hint={hint} labelClassName="mb-1 block text-[12px] font-semibold text-ink" hintClassName="mt-1 block text-[11px] text-sub">
      {children}
    </FieldShell>
  );
}

export function PeriodFields({ startsAt, endsAt, onChange }: { startsAt: string; endsAt: string; onChange: (v: { startsAt: string; endsAt: string }) => void }) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <Field label="시작 (비우면 바로)">
        <input type="datetime-local" className={adminInput} value={startsAt} onChange={(e) => onChange({ startsAt: e.target.value, endsAt })} />
      </Field>
      <Field label="끝 (비우면 계속)">
        <input type="datetime-local" className={adminInput} value={endsAt} onChange={(e) => onChange({ startsAt, endsAt: e.target.value })} />
      </Field>
    </div>
  );
}

/** 이미지 한 장 올리기 */
export function ImageField({
  value,
  onChange,
  hint,
  label = "이미지",
  contain = false,
}: {
  value: string | null;
  onChange: (url: string | null) => void;
  hint?: string;
  label?: string;
  /** 미리보기를 자르지 않고 전부 보인다 (로고) */
  contain?: boolean;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div>
      <span className="mb-1 block text-[12px] font-semibold text-ink">{label}</span>
      <div className="flex items-center gap-3">
        {value ? (
          // eslint-disable-next-line @next/next/no-img-element -- 관리자가 올린 이미지 미리보기
          <img src={thumbSrc(value)} alt="" className={`h-16 w-24 rounded-md border border-line ${contain ? "bg-white object-contain p-1" : "object-cover"}`} />
        ) : (
          <span className="grid h-16 w-24 place-items-center rounded-md border border-dashed border-line text-[11px] text-sub">없음</span>
        )}
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className={adminBtn.small} disabled={busy} onClick={() => ref.current?.click()}>
            {busy ? "올리는 중…" : value ? "바꾸기" : "올리기"}
          </button>
          {value && (
            <button type="button" className={adminBtn.small} onClick={() => onChange(null)}>
              빼기
            </button>
          )}
        </div>
        <input
          ref={ref}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          className="hidden"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            setBusy(true);
            setError(null);
            try {
              onChange(await uploadImage(file, "/api/admin/uploads"));
            } catch (err) {
              setError(err instanceof Error ? err.message : "이미지를 올리지 못했습니다.");
            } finally {
              setBusy(false);
              if (ref.current) ref.current.value = "";
            }
          }}
        />
      </div>
      {hint && <span className="mt-1 block text-[11px] text-sub">{hint}</span>}
      {error && <span className="mt-1 block text-[12px] text-[#d93036]">{error}</span>}
    </div>
  );
}

/** 목록 줄의 보이기/숨기기·순서·수정·삭제 */
export function RowActions({
  endpoint,
  active,
  sortOrder,
  onEdit,
  run,
  busy,
  label,
}: {
  endpoint: string;
  active: boolean;
  sortOrder: number;
  onEdit: () => void;
  run: (fn: () => Promise<unknown>) => Promise<boolean>;
  busy: boolean;
  label: string;
}) {
  const [order, setOrder] = useState(String(sortOrder));
  const send = (body: unknown, method = "PATCH") => run(() => api(endpoint, { method, body: body ?? undefined }));
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <input
        aria-label="순서"
        title="작을수록 앞"
        inputMode="numeric"
        className={`${adminInput} h-8 max-w-[56px] px-2 text-center`}
        value={order}
        onChange={(e) => setOrder(e.target.value.replace(/\D/g, ""))}
        onBlur={() => order !== String(sortOrder) && order !== "" && send({ sortOrder: Number(order) })}
      />
      <button type="button" className={adminBtn.small} disabled={busy} onClick={() => send({ active: !active })}>
        {active ? "숨기기" : "보이기"}
      </button>
      <button type="button" className={adminBtn.small} disabled={busy} onClick={onEdit}>
        수정
      </button>
      <button
        type="button"
        className={adminBtn.small}
        disabled={busy}
        onClick={() => confirm(`이 ${withJosa(label, "을/를")} 지울까요? 되돌릴 수 없습니다.`) && send(null, "DELETE")}
      >
        삭제
      </button>
    </div>
  );
}
