"use client";

import { useState } from "react";
import { api } from "@/lib/client/api";
import { adminBtn, adminInput } from "./ui";
import { ErrorNote, useAdminAction } from "./useAdminAction";

/**
 * 후기 답글·문의 답변 편집과 숨김/보이기.
 * field: 후기는 reply, 문의는 answer (빈 값으로 저장하면 삭제)
 */
export function ReplyActions({
  endpoint,
  field,
  initial,
  status,
  label,
  placeholder,
}: {
  endpoint: string;
  field: "reply" | "answer";
  initial: string | null;
  /** 없으면 숨김/보이기 버튼을 그리지 않는다 (1:1 문의) */
  status?: "visible" | "hidden" | "pending";
  label: string;
  placeholder?: string;
}) {
  const { busy, error, run } = useAdminAction();
  const [editing, setEditing] = useState(!initial && field === "answer");
  const [text, setText] = useState(initial ?? "");

  const patch = (body: Record<string, string>) => run(() => api(endpoint, { method: "PATCH", body }));

  return (
    <div className="space-y-2">
      {editing ? (
        <>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={field === "answer" ? 3000 : 1000}
            rows={3}
            placeholder={placeholder ?? `${label} 내용 (고객에게 공개됩니다)`}
            aria-label={label}
            className={`${adminInput} h-auto py-2 leading-6`}
          />
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              disabled={busy || !text.trim()}
              className={adminBtn.small}
              onClick={async () => {
                if (await patch({ [field]: text })) setEditing(false);
              }}
            >
              {label} 저장
            </button>
            {initial && (
              <button
                type="button"
                disabled={busy}
                className={adminBtn.small}
                onClick={() => {
                  setText(initial);
                  setEditing(false);
                }}
              >
                취소
              </button>
            )}
            {status && <StatusToggle busy={busy} status={status} onToggle={() => patch({ status: status === "visible" ? "hidden" : "visible" })} />}
          </div>
        </>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          <button type="button" disabled={busy} className={adminBtn.small} onClick={() => setEditing(true)}>
            {initial ? `${label} 수정` : `${label} 달기`}
          </button>
          {initial && (
            <button
              type="button"
              disabled={busy}
              className={adminBtn.small}
              onClick={async () => {
                if (!confirm(`${label}을 삭제할까요?`)) return;
                if (await patch({ [field]: "" })) setText("");
              }}
            >
              {label} 삭제
            </button>
          )}
          {status && <StatusToggle busy={busy} status={status} onToggle={() => patch({ status: status === "visible" ? "hidden" : "visible" })} />}
        </div>
      )}
      <ErrorNote error={error} />
    </div>
  );
}

const StatusToggle = ({ busy, status, onToggle }: { busy: boolean; status: "visible" | "hidden" | "pending"; onToggle: () => void }) => (
  <button type="button" disabled={busy} className={adminBtn.small} onClick={onToggle}>
    {status === "visible" ? "숨기기" : status === "pending" ? "승인 (노출)" : "다시 보이기"}
  </button>
);
