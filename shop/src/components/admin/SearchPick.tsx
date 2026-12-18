"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/client/api";
import { adminInput } from "./ui";

/** 검색해서 하나씩 고르기 (상품·회원). endpoint?q= 가 { results } 를 돌려준다 */
export function SearchPick<T extends { id: number }>({
  endpoint,
  placeholder,
  render,
  onPick,
  disabledIds = [],
}: {
  endpoint: string;
  placeholder: string;
  render: (x: T) => string;
  onPick: (x: T) => void;
  disabledIds?: number[];
}) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<T[]>([]);
  useEffect(() => {
    const t = q.trim();
    if (!t) return;
    let alive = true;
    const timer = setTimeout(() => {
      api<{ results: T[] }>(`${endpoint}${endpoint.includes("?") ? "&" : "?"}q=${encodeURIComponent(t)}`)
        .then((r) => alive && setResults(r.results))
        .catch(() => {});
    }, 250);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [q, endpoint]);
  return (
    <div className="space-y-1.5">
      <input value={q} onChange={(e) => setQ(e.target.value)} aria-label={placeholder} placeholder={placeholder} className={adminInput} />
      {q.trim() && results.length > 0 && (
        <ul className="max-h-52 overflow-y-auto rounded-lg border border-line bg-white">
          {results.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                disabled={disabledIds.includes(r.id)}
                onClick={() => onPick(r)}
                className="block w-full px-3 py-1.5 text-left text-[13px] hover:bg-[#f5f5f7] disabled:text-[#aaa]"
              >
                {render(r)}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
