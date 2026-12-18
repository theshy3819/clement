"use client";

import { useState } from "react";
import { RichText } from "@/components/content/RichText";
import { api } from "@/lib/client/api";
import { Field } from "./ContentFields";
import { adminBtn, adminInput, fmtDate } from "./ui";
import { ErrorNote, useAdminAction } from "./useAdminAction";

export type PageRow = { key: string; title: string; path: string | null; legal: boolean; content: string; effectiveDate: string | null; updatedAt: string | null };

export function PageEditor({ pages }: { pages: PageRow[] }) {
  const [key, setKey] = useState(pages[0].key);
  const page = pages.find((p) => p.key === key)!;
  return (
    <div className="space-y-4">
      <div role="tablist" className="flex flex-wrap gap-1.5">
        {pages.map((p) => (
          <button
            key={p.key}
            role="tab"
            type="button"
            aria-selected={p.key === key}
            onClick={() => setKey(p.key)}
            className={`h-9 rounded-full border px-4 text-[13px] font-semibold ${p.key === key ? "border-ink bg-ink text-white" : "border-line bg-white text-sub hover:border-ink"}`}
          >
            {p.title}
            {!p.content.trim() && <span className="ml-1 text-[#d93036]">•</span>}
          </button>
        ))}
      </div>
      <OnePage key={page.key} page={page} />
    </div>
  );
}

function OnePage({ page }: { page: PageRow }) {
  const { busy, error, run } = useAdminAction();
  const [content, setContent] = useState(page.content);
  const [effectiveDate, setEffectiveDate] = useState(page.effectiveDate ?? "");
  const [saved, setSaved] = useState(false);
  const dirty = content !== page.content || effectiveDate !== (page.effectiveDate ?? "");

  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <form
        className="space-y-3 rounded-xl border border-line bg-white p-5"
        onSubmit={async (e) => {
          e.preventDefault();
          setSaved(false);
          if (await run(() => api(`/api/admin/pages/${page.key}`, { method: "PUT", body: { content, effectiveDate } }))) setSaved(true);
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-sub">
          <span>
            {page.path ? (
              <a href={page.path} target="_blank" className="underline hover:text-ink">
                {page.path} 에서 보기 ↗
              </a>
            ) : (
              "상품 상세 아래 안내에 보입니다."
            )}
          </span>
          <span>마지막 저장 {page.updatedAt ? fmtDate(page.updatedAt) : "-"}</span>
        </div>
        {page.legal && (
          <Field label="시행일" hint="약관·방침을 바꾸면 시행일을 새로 적고, 시행 7일 전(고객에게 불리하면 30일 전)부터 공지하세요.">
            <input type="date" className={`${adminInput} max-w-[180px]`} value={effectiveDate} onChange={(e) => setEffectiveDate(e.target.value)} />
          </Field>
        )}
        <Field label="내용" hint="# 큰 제목 · ## 소제목 · - 목록 · 빈 줄로 문단 나눔. 저장하면 바꾸기 전 내용이 관리자 기록에 남습니다.">
          <textarea
            className={`${adminInput} h-auto py-2 font-mono text-[13px] leading-6`}
            rows={24}
            value={content}
            onChange={(e) => {
              setContent(e.target.value);
              setSaved(false);
            }}
          />
        </Field>
        <ErrorNote error={error} />
        <div className="flex items-center gap-3">
          <button className={adminBtn.brand} disabled={busy || !dirty}>
            {busy ? "저장 중…" : "저장"}
          </button>
          {saved && !dirty && <span className="text-[13px] text-[#1a7f37]">저장했습니다.</span>}
        </div>
      </form>
      <div className="rounded-xl border border-line bg-white p-5">
        <p className="mb-3 text-[12px] font-semibold text-sub">미리보기</p>
        <h1 className="mb-1 text-[20px] font-bold text-ink">{page.title}</h1>
        {page.legal && effectiveDate && <p className="mb-4 text-[13px] text-sub">시행일 {effectiveDate}</p>}
        {content.trim() ? <RichText text={content} /> : <p className="text-[13px] text-[#d93036]">내용이 비어 있습니다. 쇼핑몰에는 &apos;준비 중&apos; 안내가 보입니다.</p>}
      </div>
    </div>
  );
}
