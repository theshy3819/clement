"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/client/api";
import { adminBtn, adminInput } from "./ui";
import { ErrorNote, useAdminAction } from "./useAdminAction";

type Row = { id: number; word: string; visible: boolean; sort: number };

/** 추천 검색어 (관리자가 직접 고르는 검색어 목록): 단어·노출·순서 고치기, 단어 비우면 삭제, 여러 개 한꺼번에 추가 */
export function KeywordManager({ initial, editable }: { initial: Row[]; editable: boolean }) {
  const router = useRouter();
  const { busy, error, run } = useAdminAction();
  const [rows, setRows] = useState(initial);
  const [text, setText] = useState("");
  const [del, setDel] = useState<Set<number>>(new Set());
  const set = (id: number, patch: Partial<Row>) => setRows(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  /** [저장] 하나로: 고친 줄 저장 + 삭제 체크한 줄 지우기 + 새 검색어 추가 */
  async function save() {
    const ok = await run(async () => {
      if (rows.length) await api("/api/admin/keywords", { method: "PUT", body: { rows: rows.map((r) => (del.has(r.id) ? { ...r, word: "" } : r)) } });
      if (text.trim()) await api("/api/admin/keywords", { body: { text } });
    });
    if (ok) {
      setText("");
      setDel(new Set());
      router.refresh();
    }
  }
  let rank = 0;

  return (
    <div className="space-y-4">
      <section className="overflow-hidden rounded-xl border border-line bg-white">
        <table className="w-full text-[13px]">
          <thead className="border-b border-line bg-[#fafafa] text-left text-[12px] text-sub">
            <tr>
              <th className="w-16 px-4 py-3 font-semibold">순위</th>
              <th className="px-4 py-3 font-semibold">검색어</th>
              <th className="w-20 px-4 py-3 font-semibold">표시</th>
              <th className="w-28 px-4 py-3 font-semibold">순서</th>
              <th className="w-20 px-4 py-3 font-semibold">삭제</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((r) => (
              <tr key={r.id} className={del.has(r.id) ? "bg-[#fff0f0]" : r.visible ? "" : "opacity-60"}>
                <td className="px-4 py-2 font-bold text-sub">{r.visible ? ++rank : "-"}</td>
                <td className="px-4 py-2">
                  <input value={r.word} maxLength={50} disabled={!editable} onChange={(e) => set(r.id, { word: e.target.value })} aria-label="검색어" className={adminInput} />
                </td>
                <td className="px-4 py-2">
                  <input type="checkbox" checked={r.visible} disabled={!editable} onChange={(e) => set(r.id, { visible: e.target.checked })} aria-label={`${r.word} 표시`} />
                </td>
                <td className="px-4 py-2">
                  <input inputMode="numeric" value={r.sort} disabled={!editable} onChange={(e) => set(r.id, { sort: Number(e.target.value.replace(/\D/g, "")) || 0 })} aria-label={`${r.word} 순서`} className={adminInput} />
                </td>
                <td className="px-4 py-2">
                  <input
                    type="checkbox"
                    checked={del.has(r.id)}
                    disabled={!editable}
                    aria-label={`${r.word} 삭제`}
                    onChange={(e) =>
                      setDel((s) => {
                        const n = new Set(s);
                        if (e.target.checked) n.add(r.id);
                        else n.delete(r.id);
                        return n;
                      })
                    }
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <p className="py-10 text-center text-[13px] text-sub">등록한 검색어가 없습니다. 지금은 검색 기록으로 인기검색어가 자동으로 보입니다.</p>}
      </section>
      {editable && (
        <section className="space-y-2 rounded-xl border border-line bg-white p-5">
          <p className="text-[14px] font-bold text-ink">새 검색어</p>
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} placeholder={"줄바꿈이나 쉼표로 여러 개\n예) 머그컵, 텀블러, 선물세트"} aria-label="추가할 검색어" className={`${adminInput} h-auto py-2`} />
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] text-sub">50자 넘는 단어와 이미 있는 단어는 건너뜁니다. 순서는 맨 뒤로.</span>
            <button type="button" disabled={busy} onClick={save} className={adminBtn.brand}>
              저장
            </button>
          </div>
        </section>
      )}
      <ErrorNote error={error} />
    </div>
  );
}
