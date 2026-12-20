"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { ApiError } from "@/lib/client/api";
import { adminBtn } from "./ui";

type Result = { results: { line: number; orderNo: string; ok: boolean; message: string }[]; shipped: number; failed: number };

export function TrackingImport() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  async function upload() {
    if (!file) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/admin/orders/tracking", { method: "POST", body: form });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new ApiError(res.status, json?.error?.code ?? "UPLOAD_FAILED", json?.error?.message ?? "처리하지 못했습니다.");
      setResult(json as Result);
      setFile(null);
      if (fileRef.current) fileRef.current.value = "";
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "처리하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-4 rounded-xl border border-line bg-white p-5">
      <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-[#d4d4d8] px-6 py-10 text-center hover:border-ink">
        <span className="text-[14px] font-semibold text-ink">{file ? file.name : "CSV 파일 선택"}</span>
        <span className="text-[12px] text-sub">{file ? `${Math.ceil(file.size / 1024)}KB` : "최대 2MB, 2,000줄"}</span>
        <input
          ref={fileRef}
          type="file"
          accept=".csv,text/csv"
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            setResult(null);
            setError(null);
          }}
          className="sr-only"
        />
      </label>
      {error && (
        <p role="alert" className="rounded-lg bg-[#fff0f0] px-3 py-2 text-[13px] text-[#d93036]">
          {error}
        </p>
      )}
      <button type="button" disabled={!file || busy} onClick={upload} className={`${adminBtn.brand} w-full`}>
        {busy ? "처리 중…" : "올리고 출고 처리"}
      </button>

      {result && (
        <div className="space-y-3">
          <p className="text-[14px] font-bold text-ink">
            출고 <span className="text-[#18794e]">{result.shipped}건</span>
            {result.failed > 0 && (
              <>
                {" "}
                · 실패 <span className="text-[#d93036]">{result.failed}건</span>
              </>
            )}
          </p>
          {result.results.length === 0 && <p className="text-[13px] text-sub">송장번호가 채워진 줄이 없습니다.</p>}
          <ul className="max-h-[420px] divide-y divide-line overflow-y-auto rounded-lg border border-line text-[13px]">
            {result.results.map((r) => (
              <li key={`${r.line}-${r.orderNo}-${r.message}`} className="flex flex-wrap gap-x-3 gap-y-0.5 px-3 py-2">
                <span className="w-12 shrink-0 text-[12px] text-sub">{r.line}행</span>
                <Link href={`/admin/orders/${r.orderNo}`} className="shrink-0 font-mono text-ink hover:text-brand sm:w-[150px]">
                  {r.orderNo}
                </Link>
                <span className={`min-w-0 [overflow-wrap:anywhere] ${r.ok ? "text-[#18794e]" : "text-[#d93036]"}`}>{r.ok ? `✓ ${r.message}` : r.message}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
