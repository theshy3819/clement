"use client";

import { useRef, useState } from "react";
import { api, ApiError } from "@/lib/client/api";
import { normalizePhrase, phraseLabel } from "@/lib/product-phrase";
import { adminBtn, adminInput } from "./ui";

/**
 * 상품 문구 (상품 상세의 옵션 위에 보이는 글).
 * 목록에서 고르면 그 글이 아래 칸에 들어가고, 칸에서 고치면 '직접 입력'이 된다.
 * 목록은 여기서 바로 추가·삭제한다 (모든 상품이 같이 쓰는 목록). 상품에는 글이 그대로 저장되므로
 * 목록에서 지워도 이미 그 글을 쓰는 상품은 바뀌지 않는다.
 */
export function ProductPhraseField({ value, onChange, initialPhrases }: { value: string; onChange: (v: string) => void; initialPhrases: string[] }) {
  const [phrases, setPhrases] = useState(initialPhrases);
  const [custom, setCustom] = useState(false); // '직접 입력'을 직접 고른 상태
  const [manage, setManage] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);

  const current = normalizePhrase(value);
  const index = phrases.indexOf(current);
  const selected = custom ? "custom" : index >= 0 ? String(index) : current ? "custom" : "none";

  function pick(v: string) {
    if (v === "custom") {
      setCustom(true);
      textRef.current?.focus();
      return;
    }
    setCustom(false);
    onChange(v === "none" ? "" : phrases[Number(v)]);
  }

  async function send(method: "POST" | "DELETE", text: string) {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ phrases: string[] }>("/api/admin/product-phrases", { method, body: { text } });
      setPhrases(r.phrases);
      return true;
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "처리하지 못했습니다.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function addDraft() {
    if (await send("POST", draft)) setDraft("");
  }

  return (
    <div>
      <div className="mb-1.5 flex items-end justify-between gap-3">
        <label htmlFor="product-phrase" className="block text-[13px] font-semibold text-ink">
          상품 문구 <span className="font-normal text-sub">· 상품 상세의 옵션 위에 보입니다</span>
        </label>
        <button type="button" onClick={() => setManage((m) => !m)} aria-expanded={manage} className={adminBtn.small}>
          {manage ? "목록 관리 닫기" : "목록 관리"}
        </button>
      </div>
      <select id="product-phrase" aria-label="상품 문구 고르기" value={selected} onChange={(e) => pick(e.target.value)} className={adminInput}>
        <option value="none">문구 없음</option>
        {phrases.map((p, i) => (
          <option key={p} value={i}>
            {phraseLabel(p)}
          </option>
        ))}
        <option value="custom">직접 입력</option>
      </select>
      <textarea
        ref={textRef}
        aria-label="상품 문구 내용"
        value={value}
        onChange={(e) => {
          setCustom(false);
          onChange(e.target.value);
        }}
        rows={current ? Math.min(8, Math.max(3, current.split("\n").length + 1)) : 3}
        maxLength={5000}
        placeholder="목록에서 고르거나 직접 적으세요. 예: 구성, 용량, 보관 방법"
        className={`${adminInput} mt-2 h-auto py-2 leading-6`}
      />
      {current && index < 0 && (
        <button type="button" disabled={busy} onClick={() => send("POST", value)} className={`${adminBtn.small} mt-2`}>
          이 문구를 목록에 추가
        </button>
      )}

      {manage && (
        <div className="mt-3 rounded-lg border border-line p-4">
          <p className="text-[13px] font-semibold text-ink">문구 목록 ({phrases.length}개)</p>
          <p className="mt-0.5 text-[12px] text-sub">모든 상품이 같이 쓰는 목록입니다. 추가·삭제는 바로 저장되고, 목록에서 지워도 이미 그 문구를 쓰는 상품은 그대로입니다.</p>
          <ul className="mt-3 divide-y divide-line rounded-lg border border-line">
            {phrases.map((p) => (
              <li key={p} className="flex items-start justify-between gap-3 px-3 py-2.5">
                <p className="min-w-0 whitespace-pre-line break-words text-[13px] leading-5 text-ink">{p}</p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => window.confirm(`'${phraseLabel(p, 30)}' 문구를 목록에서 지울까요?`) && send("DELETE", p)}
                  className={`${adminBtn.small} shrink-0 text-[#d93036]`}
                >
                  삭제
                </button>
              </li>
            ))}
            {phrases.length === 0 && <li className="px-3 py-6 text-center text-[13px] text-sub">아직 등록한 문구가 없습니다.</li>}
          </ul>
          <div className="mt-3 flex items-start gap-2">
            <textarea
              aria-label="새 문구"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              rows={2}
              maxLength={500}
              placeholder="새 문구 (여러 줄 가능, 500자까지)"
              className={`${adminInput} h-auto py-2 leading-6`}
            />
            <button type="button" disabled={busy || !draft.trim()} onClick={addDraft} className={`${adminBtn.outline} shrink-0`}>
              추가
            </button>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-2 rounded-lg bg-[#fff0f0] px-3 py-2 text-[13px] text-[#d93036]">
          {error}
        </p>
      )}
    </div>
  );
}
