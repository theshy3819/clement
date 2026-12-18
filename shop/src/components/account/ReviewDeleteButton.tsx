"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ApiError, api } from "@/lib/client/api";

/** 내 후기 지우기 */
export function ReviewDeleteButton({ id, hasPoints }: { id: number; hasPoints: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function remove() {
    if (!window.confirm(`후기를 지울까요?${hasPoints ? "\n이 후기로 받은 적립금은 회수됩니다." : ""}`)) return;
    setBusy(true);
    try {
      await api(`/api/reviews/${id}`, { method: "DELETE" });
      router.refresh();
    } catch (e) {
      window.alert(e instanceof ApiError ? e.message : "지우지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <button type="button" disabled={busy} onClick={remove} className="text-[12px] text-sub underline hover:text-ink disabled:opacity-50">
      삭제
    </button>
  );
}
