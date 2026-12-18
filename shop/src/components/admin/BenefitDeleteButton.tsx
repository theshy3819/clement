"use client";

import { api } from "@/lib/client/api";
import { adminBtn } from "./ui";
import { ErrorNote, useAdminAction } from "./useAdminAction";

export function BenefitDeleteButton({ id, name }: { id: number; name: string }) {
  const { busy, error, run } = useAdminAction();
  return (
    <>
      <button
        type="button"
        disabled={busy}
        onClick={() => window.confirm(`'${name}' 혜택을 지울까요? 할인된 상품은 바로 원래 판매가로 돌아갑니다.`) && run(() => api(`/api/admin/benefits/${id}`, { method: "DELETE" }))}
        className={`${adminBtn.small} text-[#d93036]`}
      >
        삭제
      </button>
      <ErrorNote error={error} />
    </>
  );
}
