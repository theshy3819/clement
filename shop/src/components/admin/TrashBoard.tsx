"use client";

import { useState } from "react";
import { api } from "@/lib/client/api";
import { thumbSrc } from "@/lib/image";
import { adminBtn, fmtDate } from "./ui";
import { ErrorNote, useAdminAction } from "./useAdminAction";

export type TrashRow = { id: number; title: string; sub: string; image: string | null; deletedAt: string };

/** 휴지통의 한 종류(상품 또는 후기): 골라서 복구하거나 완전히 삭제한다 */
export function TrashBoard({
  kind,
  title,
  rows,
  canRestore,
  canPurge,
}: {
  kind: "product" | "review";
  title: string;
  rows: TrashRow[];
  canRestore: boolean;
  canPurge: boolean;
}) {
  const { busy, error, run } = useAdminAction();
  const [picked, setPicked] = useState<number[]>([]);
  const [note, setNote] = useState<string | null>(null);
  // 새로고침 뒤 사라진 줄이 고른 목록에 남지 않게
  const chosen = picked.filter((id) => rows.some((r) => r.id === id));
  const all = rows.length > 0 && chosen.length === rows.length;
  const toggle = (id: number) => setPicked(chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id]);

  async function send(action: "restore" | "purge") {
    if (!chosen.length) return;
    if (
      action === "purge" &&
      !window.confirm(
        `고른 ${title} ${chosen.length}개를 완전히 삭제할까요?\n되돌릴 수 없습니다.${kind === "product" ? "\n그 상품의 후기·문의도 함께 지워집니다." : ""}`,
      )
    )
      return;
    setNote(null);
    const res = { n: 0, skipped: 0 };
    const ok = await run(async () => Object.assign(res, await api<typeof res>("/api/admin/trash", { body: { kind, action, ids: chosen } })));
    if (!ok) return;
    setPicked([]);
    setNote(
      action === "restore"
        ? `${res.n}개를 복구했습니다. '숨김' 상태이니 ${kind === "product" ? "상품 관리에서 판매중으로" : "후기 관리에서 노출로"} 바꿔 주세요.`
        : `${res.n}개를 완전히 삭제했습니다.${res.skipped ? ` ${res.skipped}개는 지우지 못했습니다 (주문 이력이 있는 상품 등).` : ""}`,
    );
  }

  return (
    <section>
      <h2 className="mb-2 text-[14px] font-bold text-ink">
        {title} <span className="font-normal text-sub">{rows.length}개</span>
      </h2>
      {rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line bg-white px-5 py-8 text-center text-[13px] text-sub">휴지통에 {title}이(가) 없습니다.</p>
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-line bg-white px-4 py-2.5">
            <label className="mr-2 flex items-center gap-2 text-[13px] text-ink">
              <input type="checkbox" checked={all} onChange={() => setPicked(all ? [] : rows.map((r) => r.id))} aria-label={`${title} 모두 고르기`} />
              {chosen.length ? `${chosen.length}개 고름` : "모두 고르기"}
            </label>
            {canRestore && (
              <button type="button" disabled={busy || !chosen.length} onClick={() => send("restore")} className={adminBtn.small}>
                복구
              </button>
            )}
            {canPurge && (
              <button type="button" disabled={busy || !chosen.length} onClick={() => send("purge")} className={`${adminBtn.small} text-[#d93036]`}>
                완전히 삭제
              </button>
            )}
          </div>
          <ErrorNote error={error} />
          {note && (
            <p role="status" className="rounded-lg bg-[#eef6ff] px-3 py-2 text-[13px] text-[#1f6feb]">
              {note}
            </p>
          )}
          <ul className="divide-y divide-line rounded-xl border border-line bg-white">
            {rows.map((r) => (
              <li key={r.id} className="flex items-center gap-3 px-4 py-2.5">
                <input type="checkbox" checked={chosen.includes(r.id)} onChange={() => toggle(r.id)} aria-label={`${r.title} 고르기`} />
                {r.image ? (
                  // eslint-disable-next-line @next/next/no-img-element -- 관리자 미리보기
                  <img src={thumbSrc(r.image)} alt="" className="h-11 w-11 shrink-0 rounded-md border border-line bg-[#f4f4f5] object-cover" />
                ) : (
                  <span className="h-11 w-11 shrink-0 rounded-md border border-line bg-[#f4f4f5]" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold text-ink">{r.title}</p>
                  <p className="truncate text-[12px] text-sub">{r.sub}</p>
                </div>
                <span className="shrink-0 text-[12px] text-sub">{fmtDate(r.deletedAt)} 삭제</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {rows.length === 0 && note && (
        <p role="status" className="mt-2 rounded-lg bg-[#eef6ff] px-3 py-2 text-[13px] text-[#1f6feb]">
          {note}
        </p>
      )}
    </section>
  );
}
