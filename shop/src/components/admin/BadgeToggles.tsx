"use client";

import { useState } from "react";
import { api } from "@/lib/client/api";

/** 상품 목록에서 상품유형을 바로 켜고 끈다. options 는 쇼핑몰 설정의 배지 목록 */
export function BadgeToggles({ productId, initial, options }: { productId: number; initial: string[]; options: { id: string; label: string }[] }) {
  const [badges, setBadges] = useState<string[]>(initial);
  const [busy, setBusy] = useState(false);

  async function toggle(b: string) {
    const next = badges.includes(b) ? badges.filter((x) => x !== b) : [...badges, b];
    setBusy(true);
    try {
      const res = await api<{ badges: string[] }>(`/api/admin/products/${productId}/badges`, { method: "PATCH", body: { badges: next } });
      setBadges(res.badges);
    } catch {
      window.alert("상품유형을 바꾸지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="flex flex-wrap gap-1">
      {options.map(({ id: b, label }) => {
        const on = badges.includes(b);
        return (
          <button
            key={b}
            type="button"
            disabled={busy}
            aria-pressed={on}
            onClick={() => toggle(b)}
            className={`rounded px-1.5 py-0.5 text-[11px] font-bold transition-colors disabled:opacity-50 ${on ? "bg-brand text-on-brand" : "bg-[#f0f0f2] text-[#aaa] hover:text-ink"}`}
          >
            {label}
          </button>
        );
      })}
    </span>
  );
}
