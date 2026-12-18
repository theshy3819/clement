"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ApiError } from "@/lib/client/api";

/** 관리자 화면의 '요청 → 새로고침 → 오류 표시' 반복을 묶는다. */
export function useAdminAction() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      router.refresh();
      return true;
    } catch (e) {
      setError(
        e instanceof ApiError
          ? e.code === "VALIDATION_ERROR" && Array.isArray(e.details) && e.details[0]?.message
            ? String(e.details[0].message)
            : e.message
          : "처리하지 못했습니다.",
      );
      return false;
    } finally {
      setBusy(false);
    }
  }

  return { busy, error, setError, run };
}

export const ErrorNote = ({ error }: { error: string | null }) =>
  error ? (
    <p role="alert" className="rounded-lg bg-[#fff0f0] px-3 py-2 text-[13px] text-[#d93036]">
      {error}
    </p>
  ) : null;
