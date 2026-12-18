"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client/api";
import { won } from "@/lib/format";
import { Field, ImageField } from "./ContentFields";
import type { Brand } from "./BrandManager";
import { ProductPicker, type PickedProduct } from "./ProductPicker";
import { adminBtn, adminInput } from "./ui";
import { ErrorNote, useAdminAction } from "./useAdminAction";

/** 브랜드 이름·로고·소개 수정 (이름을 바꾸면 그 브랜드 상품도 함께 바뀐다) */
export function BrandInfoForm({ brand, editable, onClose, onRenamed }: { brand: Brand; editable: boolean; onClose: () => void; onRenamed: (name: string) => void }) {
  const { busy, error, run } = useAdminAction();
  const [name, setName] = useState(brand.name);
  const [logoUrl, setLogoUrl] = useState(brand.logoUrl);
  const [intro, setIntro] = useState(brand.intro);
  const [saved, setSaved] = useState(false);
  const renamed = name.trim() !== brand.name;

  return (
    <form
      className="max-w-2xl space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const next = name.trim();
        if (renamed && brand.count > 0 && !window.confirm(`브랜드 이름을 '${next}'(으)로 바꿉니다. 이 브랜드 상품 ${brand.count}개의 브랜드도 함께 바뀝니다.`)) return;
        setSaved(false);
        const ok = await run(() => api("/api/admin/brands", { method: "PATCH", body: { name: brand.name, newName: next, logoUrl, intro } }));
        if (ok) {
          setSaved(true);
          if (renamed) onRenamed(next);
        }
      }}
    >
      <Field label="브랜드 이름" hint="바꾸면 상품 수정 화면의 '브랜드'와 쇼핑몰 브랜드 페이지 주소도 함께 바뀝니다.">
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} disabled={!editable} className={adminInput} />
      </Field>
      {editable && <ImageField label="로고" value={logoUrl} onChange={setLogoUrl} contain hint="브랜드 페이지 위쪽에 보입니다. 배경이 투명한 PNG 나 흰 바탕 이미지가 잘 어울립니다." />}
      <Field label="소개" hint="브랜드 페이지 위쪽, 로고 옆에 보입니다. 줄바꿈 그대로 보입니다. (2000자까지)">
        <textarea value={intro} onChange={(e) => setIntro(e.target.value)} maxLength={2000} rows={5} disabled={!editable} className={`${adminInput} h-auto py-2 leading-relaxed`} />
      </Field>
      <ErrorNote error={error} />
      <div className="flex flex-wrap items-center gap-2">
        {editable && (
          <button type="submit" disabled={busy || !name.trim()} className={adminBtn.primary}>
            저장
          </button>
        )}
        <button type="button" onClick={onClose} className={adminBtn.outline}>
          닫기
        </button>
        {editable && brand.count === 0 && (
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              if (!window.confirm(`'${brand.name}' 브랜드를 지울까요? 로고·소개도 함께 지워집니다.`)) return;
              if (await run(() => api("/api/admin/brands", { method: "DELETE", body: { name: brand.name } }))) onClose();
            }}
            className={adminBtn.danger}
          >
            브랜드 삭제
          </button>
        )}
        {saved && <span className="text-[13px] font-semibold text-brand">저장했습니다.</span>}
      </div>
    </form>
  );
}

type Row = { id: number; name: string; price: number; status: string; brand: string };

const statusText = (s: string) => (s === "hidden" ? "판매안함" : s === "soldout" ? "품절" : null);

/** 이 브랜드 상품 보기·빼기 + 상품을 검색해 골라 한 번에 등록 */
export function BrandProducts({ brand, categories, editable }: { brand: string; categories: { id: string; label: string }[]; editable: boolean }) {
  const { busy, error, run } = useAdminAction();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [checked, setChecked] = useState<Set<number>>(new Set());
  const [picked, setPicked] = useState<PickedProduct[]>([]);
  const [done, setDone] = useState<string | null>(null);

  const load = useCallback(
    () =>
      api<{ results: Row[] }>(`/api/admin/brands/products?name=${encodeURIComponent(brand)}`)
        .then((r) => setRows(r.results))
        .catch(() => setRows([])),
    [brand],
  );
  useEffect(() => {
    void load();
  }, [load]);

  const send = async (action: "add" | "remove", ids: number[]) => {
    let changed = 0;
    const ok = await run(async () => {
      changed = (await api<{ changed: number }>("/api/admin/brands/products", { body: { name: brand, action, productIds: ids } })).changed;
    });
    if (ok) {
      setDone(action === "add" ? `${changed}개를 '${brand}' 브랜드로 등록했습니다.` : `${changed}개를 브랜드에서 뺐습니다.`);
      if (action === "add") setPicked([]);
      else setChecked(new Set());
      await load();
    }
  };

  const inBrand = new Set(rows?.map((r) => r.id));
  const toAdd = picked.filter((p) => !inBrand.has(p.id));
  const fromOther = toAdd.filter((p) => p.brand);
  const allChecked = !!rows?.length && rows.every((r) => checked.has(r.id));

  return (
    <div className="space-y-5">
      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[13px] font-bold text-ink">
            &lsquo;{brand}&rsquo; 브랜드 상품 <span className="text-sub">{rows ? `${rows.length}개` : "불러오는 중…"}</span>
          </p>
          {editable && !!rows?.length && (
            <button
              type="button"
              disabled={busy || checked.size === 0}
              onClick={() => window.confirm(`고른 ${checked.size}개 상품을 '${brand}' 브랜드에서 뺄까요? (상품의 브랜드가 비워집니다)`) && send("remove", [...checked])}
              className={adminBtn.small}
            >
              고른 {checked.size}개 브랜드에서 빼기
            </button>
          )}
        </div>
        <div className="rounded-lg border border-line bg-white">
          {editable && !!rows?.length && (
            <label className="flex items-center gap-2 border-b border-line px-3 py-1.5 text-[12px] text-sub">
              <input type="checkbox" checked={allChecked} onChange={(e) => setChecked(e.target.checked ? new Set(rows.map((r) => r.id)) : new Set())} /> 모두 고르기
            </label>
          )}
          <ul className="max-h-72 divide-y divide-line overflow-y-auto">
            {rows?.map((r) => (
              <li key={r.id}>
                <label className="flex items-center gap-2 px-3 py-1.5 text-[13px]">
                  {editable && (
                    <input
                      type="checkbox"
                      checked={checked.has(r.id)}
                      onChange={(e) =>
                        setChecked((c) => {
                          const n = new Set(c);
                          if (e.target.checked) n.add(r.id);
                          else n.delete(r.id);
                          return n;
                        })
                      }
                    />
                  )}
                  <span className="min-w-0 flex-1 truncate text-ink">
                    {r.name} <span className="text-sub">#{r.id}</span>
                    {statusText(r.status) && <span className="ml-1 text-[11px] text-[#d93036]">{statusText(r.status)}</span>}
                  </span>
                  <span className="shrink-0 text-sub">{won(r.price)}</span>
                </label>
              </li>
            ))}
            {rows?.length === 0 && <li className="px-3 py-6 text-center text-[13px] text-sub">아직 이 브랜드로 등록된 상품이 없습니다.</li>}
          </ul>
        </div>
      </section>

      {editable && (
        <section className="space-y-2">
          <p className="text-[13px] font-bold text-ink">상품 골라 등록</p>
          <ProductPicker
            value={picked}
            onChange={(v) => {
              setDone(null);
              setPicked(v);
            }}
            categories={categories}
            max={1000}
            resultNote={(p) => (inBrand.has(p.id) || p.brand === brand ? "이미 이 브랜드" : p.brand ? `현재 ${p.brand}` : null)}
            note={(p) => (inBrand.has(p.id) ? "이미 이 브랜드" : p.brand ? `${p.brand} → ${brand}` : null)}
          />
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={busy || toAdd.length === 0}
              onClick={() =>
                (!fromOther.length || window.confirm(`고른 상품 중 ${fromOther.length}개는 다른 브랜드입니다. '${brand}' 브랜드로 옮길까요?`)) &&
                send(
                  "add",
                  toAdd.map((p) => p.id),
                )
              }
              className={adminBtn.brand}
            >
              고른 {toAdd.length}개를 &lsquo;{brand}&rsquo; 브랜드로 등록
            </button>
            {picked.length > toAdd.length && <span className="text-[12px] text-sub">이미 이 브랜드인 {picked.length - toAdd.length}개는 건너뜁니다.</span>}
          </div>
        </section>
      )}
      <ErrorNote error={error} />
      {done && <p className="text-[13px] font-semibold text-brand">{done}</p>}
    </div>
  );
}
