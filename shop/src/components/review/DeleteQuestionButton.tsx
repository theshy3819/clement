"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, ApiError } from "@/lib/client/api";

/** 답변 전 내 문의 삭제 */
export function DeleteQuestionButton({ id, kind = "questions" }: { id: number; kind?: "questions" | "inquiries" }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      className="text-[12px] text-sub underline hover:text-ink disabled:opacity-50"
      onClick={async () => {
        if (!confirm("문의를 삭제할까요?")) return;
        setBusy(true);
        try {
          await api(`/api/me/${kind}/${id}`, { method: "DELETE" });
        } catch (e) {
          alert(e instanceof ApiError ? e.message : "삭제하지 못했습니다.");
        } finally {
          setBusy(false);
          router.refresh();
        }
      }}
    >
      삭제
    </button>
  );
}
