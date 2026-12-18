"use client";

import { useRef, useState } from "react";
import { adminBtn } from "@/components/admin/ui";

type Issue = { row: number; message: string };
type Preview = {
  total: number;
  ready: number;
  same: number;
  unmatched: number;
  issues: Issue[];
  issueCount: number;
  nameDiffs: { row: number; code: string; fileName: string; shopName: string }[];
  nameDiffCount: number;
  sample: { row: number; code: string | null; productName: string; brandKeywords: string; keywords: string; brandChanged: boolean; keywordsChanged: boolean }[];
};
type Result = { updated: number; same: number; skipped: number };

const HEADER = "상품코드,상품명,브랜드 검색어,검색어설정";

async function postForm<T>(fd: FormData): Promise<T> {
  const res = await fetch("/api/admin/products/keywords", { method: "POST", body: fd });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(json?.error?.message ?? "요청을 처리하지 못했습니다.");
  return json as T;
}

export function KeywordImport() {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [clearBlank, setClearBlank] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const form = (f: File, mode: "preview" | "commit", clear: boolean) => {
    const fd = new FormData();
    fd.append("file", f);
    fd.append("mode", mode);
    if (clear) fd.append("clearBlank", "1");
    return fd;
  };

  async function check(f: File, clear = clearBlank) {
    setFile(f);
    setPreview(null);
    setError(null);
    setResult(null);
    setBusy("파일을 확인하고 있어요…");
    try {
      setPreview(await postForm<Preview>(form(f, "preview", clear)));
    } catch (e) {
      setError(e instanceof Error ? e.message : "파일을 읽지 못했습니다.");
    } finally {
      setBusy(null);
    }
  }

  async function commit() {
    if (!file || !preview) return;
    setError(null);
    setBusy("검색어를 넣고 있어요…");
    try {
      setResult(await postForm<Result>(form(file, "commit", clearBlank)));
      setPreview(null);
      setFile(null);
      if (fileRef.current) fileRef.current.value = "";
    } catch (e) {
      setError(e instanceof Error ? e.message : "반영하지 못했습니다.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-5">
      {result && (
        <div role="status" className="rounded-xl border border-[#bfe8cf] bg-[#e9f8ef] px-5 py-4 text-[14px] text-[#18794e]">
          상품 <b>{result.updated.toLocaleString()}개</b>의 검색어를 바꿨습니다.
          {result.skipped > 0 && ` 건너뛴 줄 ${result.skipped.toLocaleString()}개.`}
        </div>
      )}

      <Step n={1} title="CSV 파일 준비">
        <p className="text-[13px] text-sub">첫 줄(머리줄)이 아래와 같은 CSV 또는 엑셀(.xlsx) 파일을 올립니다. 열 순서는 달라도 됩니다.</p>
        <p className="mt-2 rounded-lg bg-[#fafafa] px-3 py-2 font-mono text-[12px] text-ink">{HEADER}</p>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-[13px] text-sub">
          <li>
            <b className="text-ink">상품코드</b>가 같은 상품을 찾아 검색어를 넣습니다. 쇼핑몰에 없는 코드는 건너뜁니다.
          </li>
          <li>상품명은 확인용입니다. 상품명을 바꾸지 않고, 쇼핑몰 상품명과 다르면 알려만 줍니다.</li>
          <li>검색어가 여러 개면 한 칸에 쉼표로 적습니다. 예: 머그컵,커피잔,도자기컵</li>
          <li>
            <b className="text-ink">브랜드 검색어</b>는 브랜드를 달리 부르는 말입니다 (예: 우리브랜드,ourbrand). 실제로 판매하는 브랜드의 다른 표기만 넣으세요. 상품의 &lsquo;브랜드&rsquo; 값은 바꾸지 않습니다.
          </li>
          <li>빈 칸은 지금 검색어를 그대로 둡니다.</li>
        </ul>
        <a href="/api/admin/products/keywords" download className={`${adminBtn.outline} mt-3`}>
          빈 양식 내려받기
        </a>
      </Step>

      <Step n={2} title="파일 올리기">
        <input
          ref={fileRef}
          type="file"
          aria-label="올릴 파일"
          disabled={!!busy}
          accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          onChange={(e) => e.target.files?.[0] && check(e.target.files[0])}
          className="block text-[13px] file:mr-3 file:h-10 file:rounded-lg file:border file:border-line file:bg-white file:px-4 file:font-semibold"
        />
        <p className="mt-2 text-[12px] text-sub">4MB, 20,000줄까지. 더 많으면 나눠서 올려 주세요.</p>
        <label className="mt-3 flex cursor-pointer items-start gap-2 text-[13px]">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={clearBlank}
            disabled={!!busy}
            onChange={(e) => {
              setClearBlank(e.target.checked);
              if (file) check(file, e.target.checked);
            }}
          />
          <span>
            <b>빈 칸이면 검색어 지우기</b>
            <span className="block text-sub">켜면 파일에서 비워 둔 칸의 검색어를 지웁니다. 끄면 그대로 둡니다.</span>
          </span>
        </label>
        {preview && (
          <p className="mt-3 text-[13px]">
            전체 {preview.total.toLocaleString()}줄 중 검색어가 바뀌는 상품 <b>{preview.ready.toLocaleString()}개</b>
            {preview.same > 0 && ` · 지금과 같은 상품 ${preview.same.toLocaleString()}개`}
            {preview.issueCount > 0 && <b className="ml-2 text-[#b25e00]">건너뛰는 줄 {preview.issueCount.toLocaleString()}개</b>}
          </p>
        )}
      </Step>

      {preview && preview.issues.length > 0 && (
        <Notice title={`건너뛰는 줄 ${preview.issueCount.toLocaleString()}개 (나머지는 반영합니다)`}>
          {preview.issues.map((it, i) => (
            <li key={i}>
              <span className="mr-2 inline-block min-w-14 font-semibold tabular-nums">{it.row}번째 줄</span>
              {it.message}
            </li>
          ))}
          {preview.issueCount > preview.issues.length && <li>… 외 {(preview.issueCount - preview.issues.length).toLocaleString()}개</li>}
        </Notice>
      )}
      {preview && preview.nameDiffs.length > 0 && (
        <Notice title={`상품명이 쇼핑몰과 다른 줄 ${preview.nameDiffCount.toLocaleString()}개 (상품코드가 같아 반영합니다. 맞는 상품인지 확인해 주세요)`}>
          {preview.nameDiffs.map((d) => (
            <li key={d.row}>
              <span className="mr-2 inline-block min-w-14 font-semibold tabular-nums">{d.row}번째 줄</span>
              {d.code}: 파일 &lsquo;{d.fileName}&rsquo; → 쇼핑몰 &lsquo;{d.shopName}&rsquo;
            </li>
          ))}
          {preview.nameDiffCount > preview.nameDiffs.length && <li>… 외 {(preview.nameDiffCount - preview.nameDiffs.length).toLocaleString()}개</li>}
        </Notice>
      )}

      {preview && preview.sample.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-line bg-white">
          <table className="w-full min-w-[760px] text-[13px]">
            <thead className="bg-[#fafafa] text-left text-sub">
              <tr>
                <th className="px-3 py-2.5 font-semibold">줄</th>
                <th className="px-3 py-2.5 font-semibold">상품코드</th>
                <th className="px-3 py-2.5 font-semibold">상품</th>
                <th className="px-3 py-2.5 font-semibold">브랜드 검색어</th>
                <th className="px-3 py-2.5 font-semibold">검색어</th>
              </tr>
            </thead>
            <tbody>
              {preview.sample.map((r) => (
                <tr key={r.row} className="border-t border-line align-top">
                  <td className="px-3 py-2.5 text-sub tabular-nums">{r.row}</td>
                  <td className="px-3 py-2.5 font-mono text-[12px] whitespace-nowrap">{r.code}</td>
                  <td className="px-3 py-2.5 font-semibold text-ink">{r.productName}</td>
                  <Words value={r.brandKeywords} changed={r.brandChanged} />
                  <Words value={r.keywords} changed={r.keywordsChanged} />
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-line px-3 py-2 text-[12px] text-sub">
            굵은 글씨가 이번에 바뀌는 칸입니다.
            {preview.ready > preview.sample.length && ` 앞의 ${preview.sample.length}개만 보여 줍니다.`}
          </p>
        </div>
      )}

      {error && (
        <p role="alert" className="rounded-lg bg-[#fff0f0] px-4 py-3 text-[13px] text-[#d93036]">
          {error}
        </p>
      )}

      {preview && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" disabled={!preview.ready || !!busy} onClick={commit} className={adminBtn.brand}>
            상품 {preview.ready.toLocaleString()}개에 검색어 넣기
          </button>
          {busy && (
            <span className="text-[13px] text-sub" aria-live="polite">
              {busy}
            </span>
          )}
          {!busy && !preview.ready && <span className="text-[13px] text-sub">{preview.same ? "바뀌는 검색어가 없습니다. 모두 지금과 같습니다." : "반영할 수 있는 줄이 없습니다."}</span>}
        </div>
      )}
      {!preview && busy && <p className="text-[13px] text-sub">{busy}</p>}
    </div>
  );
}

function Words({ value, changed }: { value: string; changed: boolean }) {
  return (
    <td className={`px-3 py-2.5 break-keep ${changed ? "font-semibold text-ink" : "text-sub"}`}>
      {value ? value.split(",").join(", ") : changed ? <span className="font-normal text-[#d93036]">(지움)</span> : ""}
    </td>
  );
}

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-[#ffe2b8] bg-[#fff9f0] px-5 py-4 text-[#b25e00]">
      <p className="mb-2 text-[13px] font-bold">{title}</p>
      <ul className="max-h-64 space-y-1 overflow-y-auto text-[13px]">{children}</ul>
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-line bg-white p-5">
      <h2 className="mb-2 flex items-center gap-2 text-[15px] font-bold text-ink">
        <span className="grid h-6 w-6 place-items-center rounded-full bg-ink text-[12px] text-white">{n}</span>
        {title}
      </h2>
      {children}
    </section>
  );
}
