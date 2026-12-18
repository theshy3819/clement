"use client";

// 결제 비밀 키 (토스페이먼츠 시크릿 키 · 웹훅 보안 키). 저장한 값은 다시 보여 주지 않고 끝 4글자만 알린다.
import { useId, useState } from "react";
import { api, ApiError } from "@/lib/client/api";
import { adminBtn, adminInput, fmtDate } from "./ui";

export type SecretRow = { key: string; source: "saved" | "env" | "broken" | "none"; tail: string; updatedAt: string | null };

const META: Record<string, { label: string; hint: string; placeholder: string }> = {
  "pay.toss.secretKey": {
    label: "토스페이먼츠 시크릿 키",
    hint: "개발자센터의 'API 개별 연동 키' 가운데 시크릿 키입니다 (test_sk_ 또는 live_sk_ 로 시작). 결제 승인·취소에 씁니다.",
    placeholder: "test_sk_…",
  },
  "pay.toss.webhookSecret": {
    label: "웹훅 보안 키 (선택)",
    hint: "개발자센터 웹훅 화면에 보안 키가 보이는 상점만 넣습니다. 넣으면 서명이 맞는 웹훅만 받습니다. 비워 두어도 웹훅 내용은 결제사에 다시 조회해 반영합니다.",
    placeholder: "",
  },
};

function statusText(r: SecretRow) {
  const tail = r.tail ? ` (끝자리 ${r.tail})` : "";
  if (r.source === "saved") return `저장됨${tail}${r.updatedAt ? ` · ${fmtDate(r.updatedAt)}` : ""}`;
  if (r.source === "env") return `서버 환경변수의 값을 쓰는 중${tail}`;
  if (r.source === "broken") return "저장된 값을 읽을 수 없습니다. APP_SECRET 이 바뀐 것 같습니다. 키를 다시 넣어 주세요.";
  return "아직 넣지 않았습니다.";
}

function KeyRow({ row, canStore, onSaved }: { row: SecretRow; canStore: boolean; onSaved: (rows: SecretRow[]) => void }) {
  const id = useId();
  const meta = META[row.key] ?? { label: row.key, hint: "", placeholder: "" };
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function send(next: string) {
    setBusy(true);
    setMsg(null);
    try {
      const res = await api<{ secrets: SecretRow[] }>("/api/admin/payments/secrets", { method: "PUT", body: { key: row.key, value: next } });
      setValue("");
      onSaved(res.secrets);
      setMsg({ ok: true, text: next ? "저장했습니다." : "저장한 키를 지웠습니다." });
    } catch (e) {
      const text = e instanceof ApiError ? (Array.isArray(e.details) && e.details[0]?.message ? String(e.details[0].message) : e.message) : "저장하지 못했습니다.";
      setMsg({ ok: false, text });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="space-y-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (value.trim()) send(value.trim());
      }}
    >
      <label htmlFor={id} className="block text-[13px] font-semibold text-ink">
        {meta.label}
      </label>
      <div className="flex flex-wrap gap-2">
        <input
          id={id}
          type="password"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          maxLength={300}
          autoComplete="off"
          spellCheck={false}
          disabled={!canStore || busy}
          placeholder={row.source === "saved" ? "새 키를 넣으면 바뀝니다" : meta.placeholder}
          aria-describedby={`${id}-hint ${id}-status`}
          className={`${adminInput} min-w-0 flex-1 basis-[220px] font-mono`}
        />
        <button type="submit" disabled={!canStore || busy || !value.trim()} aria-busy={busy} className={adminBtn.primary}>
          {busy ? "저장 중…" : "저장"}
        </button>
        {row.source === "saved" || row.source === "broken" ? (
          <button type="button" disabled={busy} onClick={() => send("")} className={adminBtn.danger}>
            지우기
          </button>
        ) : null}
      </div>
      <p id={`${id}-status`} className={`text-[12px] leading-5 ${row.source === "broken" ? "text-[#d93036]" : row.source === "none" ? "text-sub" : "text-[#18794e]"}`}>
        {statusText(row)}
      </p>
      {meta.hint && (
        <p id={`${id}-hint`} className="text-[12px] leading-5 text-sub">
          {meta.hint}
        </p>
      )}
      {msg && (
        <p role={msg.ok ? "status" : "alert"} className={`text-[12px] ${msg.ok ? "text-[#18794e]" : "text-[#d93036]"}`}>
          {msg.text}
        </p>
      )}
    </form>
  );
}

export function PaymentKeysForm({ initial, canStore, webhookUrl }: { initial: SecretRow[]; canStore: boolean; webhookUrl: string }) {
  const [rows, setRows] = useState(initial);
  const [copied, setCopied] = useState(false);

  return (
    <div className="space-y-6">
      {!canStore && (
        <p role="alert" className="rounded-lg bg-[#fff0f0] px-3 py-2.5 text-[13px] leading-5 text-[#d93036]">
          서버에 APP_SECRET 이 없어 이 화면에서 키를 저장할 수 없습니다. 서버 환경변수에 32자 이상의 APP_SECRET 을 넣은 뒤 다시 열어 주세요. (환경변수 TOSS_SECRET_KEY 에 직접 넣어도
          됩니다.)
        </p>
      )}
      {rows.map((r) => (
        <KeyRow key={r.key} row={r} canStore={canStore} onSaved={setRows} />
      ))}
      <div className="space-y-1.5 border-t border-line pt-5">
        <p className="text-[13px] font-semibold text-ink">웹훅 주소</p>
        <div className="flex flex-wrap items-center gap-2">
          <code className="min-w-0 flex-1 basis-[220px] rounded-lg bg-[#f6f6f7] px-3 py-2.5 text-[12px] [overflow-wrap:anywhere]">{webhookUrl}</code>
          <button
            type="button"
            className={adminBtn.outline}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(webhookUrl);
                setCopied(true);
                window.setTimeout(() => setCopied(false), 2000);
              } catch {
                setCopied(false);
              }
            }}
          >
            {copied ? "복사됨" : "주소 복사"}
          </button>
        </div>
        <p className="text-[12px] leading-5 text-sub">
          토스페이먼츠 개발자센터의 웹훅에 이 주소를 등록하고 &lsquo;결제 상태 변경(PAYMENT_STATUS_CHANGED)&rsquo; 이벤트를 고르세요. 결제창을 닫아 버린 고객의 결제나 결제사 화면에서 한 취소가 주문에
          반영됩니다.
        </p>
      </div>
    </div>
  );
}
