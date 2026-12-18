"use client";

import { api } from "@/lib/client/api";
import { adminBtn } from "./ui";
import { ErrorNote, useAdminAction } from "./useAdminAction";

/** 상품 할인가 한 묶음을 고객 혜택으로 옮기는 버튼 */
export function DiscountGroupMoveButton({ pct, count }: { pct: number; count: number }) {
  const { busy, error, run } = useAdminAction();
  return (
    <>
      <button
        type="button"
        disabled={busy}
        onClick={() =>
          window.confirm(`${pct}% 할인 상품 ${count.toLocaleString()}개를 '상품 할인 ${pct}%' 혜택으로 옮길까요?\n\n판매가는 그대로이고, 상품의 '할인가' 칸은 비워집니다. 앞으로 이 할인은 고객 혜택에서 고칩니다.`) &&
          run(() => api("/api/admin/benefits/from-discounts", { method: "POST", body: { pct } }))
        }
        className={adminBtn.small}
      >
        {busy ? "옮기는 중…" : "혜택으로 옮기기"}
      </button>
      <ErrorNote error={error} />
    </>
  );
}
