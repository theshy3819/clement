"use client";

import { Fragment, useState } from "react";
import { api } from "@/lib/client/api";
import { thumbSrc } from "@/lib/image";
import { BrandInfoForm, BrandProducts } from "./BrandEditor";
import { adminBtn, adminInput } from "./ui";
import { ErrorNote, useAdminAction } from "./useAdminAction";

export type Brand = { name: string; count: number; selling: number; visible: boolean; logoUrl: string | null; intro: string };
type Category = { id: string; label: string };

/** 브랜드 관리: 모아보기 노출 + 브랜드별 로고·소개 수정 + 상품 골라 등록 */
export function BrandManager({ brands, categories, editable }: { brands: Brand[]; categories: Category[]; editable: boolean }) {
  const { busy, error, run } = useAdminAction();
  const [hidden, setHidden] = useState(() => new Set(brands.filter((b) => !b.visible).map((b) => b.name)));
  const [saved, setSaved] = useState(false);
  const [open, setOpen] = useState<{ name: string; tab: "info" | "products" } | null>(null);
  const [newName, setNewName] = useState("");
  const flip = (name: string, show: boolean) => {
    setSaved(false);
    setHidden((h) => {
      const n = new Set(h);
      if (show) n.delete(name);
      else n.add(name);
      return n;
    });
  };
  const toggle = (name: string, tab: "info" | "products") => setOpen((o) => (o?.name === name && o.tab === tab ? null : { name, tab }));

  return (
    <div className="space-y-3">
      {editable && (
        <form
          className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-white p-3"
          onSubmit={async (e) => {
            e.preventDefault();
            const name = newName.trim();
            if (!name) return;
            if (await run(() => api("/api/admin/brands", { method: "POST", body: { name } }))) {
              setNewName("");
              setOpen({ name, tab: "products" });
            }
          }}
        >
          <span className="text-[13px] font-semibold text-ink">새 브랜드</span>
          <input value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={60} placeholder="브랜드 이름" aria-label="새 브랜드 이름" className={`${adminInput} max-w-xs`} />
          <button type="submit" disabled={busy || !newName.trim()} className={adminBtn.outline}>
            만들기
          </button>
          <span className="text-[12px] text-sub">만든 뒤 [상품 등록]으로 상품을 골라 넣으세요.</span>
        </form>
      )}
      <div className="overflow-hidden rounded-xl border border-line bg-white">
        <table className="w-full text-[13px]">
          <thead className="border-b border-line bg-[#fafafa] text-left text-[12px] text-sub">
            <tr>
              <th className="w-20 px-4 py-3 font-semibold">로고</th>
              <th className="px-4 py-3 font-semibold">브랜드</th>
              <th className="px-4 py-3 text-right font-semibold">상품 수 (숨김 제외)</th>
              <th className="w-32 px-4 py-3 font-semibold">모아보기 노출</th>
              <th className="w-48 px-4 py-3 font-semibold">관리</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {brands.map((b) => (
              <Fragment key={b.name}>
                <tr className={hidden.has(b.name) ? "opacity-60" : ""}>
                  <td className="px-4 py-2">
                    {b.logoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element -- 관리자가 올린 로고 미리보기
                      <img src={thumbSrc(b.logoUrl)} alt="" className="h-9 w-14 object-contain" />
                    ) : (
                      <span className="text-[11px] text-[#aaa]">없음</span>
                    )}
                  </td>
                  <td className="px-4 py-2.5">
                    <a href={`/brand/${encodeURIComponent(b.name)}`} target="_blank" rel="noreferrer" className="font-semibold text-ink hover:text-brand">
                      {b.name}
                    </a>
                    {b.intro && <p className="mt-0.5 line-clamp-1 max-w-md text-[12px] text-sub">{b.intro}</p>}
                  </td>
                  <td className="px-4 py-2.5 text-right text-ink">
                    {b.count} <span className="text-sub">({b.selling})</span>
                  </td>
                  <td className="px-4 py-2.5">
                    <label className="flex items-center gap-1.5">
                      <input type="checkbox" disabled={!editable} checked={!hidden.has(b.name)} onChange={(e) => flip(b.name, e.target.checked)} /> 노출
                    </label>
                  </td>
                  <td className="px-4 py-2">
                    <div className="flex flex-wrap gap-1.5">
                      <button type="button" aria-expanded={open?.name === b.name && open.tab === "info"} onClick={() => toggle(b.name, "info")} className={adminBtn.small}>
                        {editable ? "정보 수정" : "정보"}
                      </button>
                      <button type="button" aria-expanded={open?.name === b.name && open.tab === "products"} onClick={() => toggle(b.name, "products")} className={adminBtn.small}>
                        상품 등록
                      </button>
                    </div>
                  </td>
                </tr>
                {open?.name === b.name && (
                  <tr>
                    <td colSpan={5} className="bg-[#fafafa] px-4 py-4">
                      {open.tab === "info" ? (
                        <BrandInfoForm brand={b} editable={editable} onClose={() => setOpen(null)} onRenamed={(name) => setOpen({ name, tab: "info" })} />
                      ) : (
                        <BrandProducts brand={b.name} categories={categories} editable={editable} />
                      )}
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
        {brands.length === 0 && <p className="py-14 text-center text-[13px] text-sub">브랜드가 없습니다. 위에서 새 브랜드를 만들거나, 상품 수정 화면의 &lsquo;브랜드&rsquo;에 적으면 여기에 나옵니다.</p>}
      </div>
      <ErrorNote error={error} />
      {editable && brands.length > 0 && (
        <div className="flex items-center justify-end gap-3">
          {saved && <span className="text-[13px] font-semibold text-brand">저장했습니다.</span>}
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              if (await run(() => api("/api/admin/brands", { method: "PUT", body: { hidden: [...hidden] } }))) setSaved(true);
            }}
            className={adminBtn.primary}
          >
            노출 설정 저장
          </button>
        </div>
      )}
    </div>
  );
}
