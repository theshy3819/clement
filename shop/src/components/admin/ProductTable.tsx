"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { productEditHref } from "@/lib/admin-product-list";
import { nextProductSort, PRODUCT_SORTS, sortDirection, type ProductSort, type SortKey } from "@/lib/admin-product-sort";
import { api } from "@/lib/client/api";
import { won } from "@/lib/format";
import { thumbSrc } from "@/lib/image";
import { ThumbImage } from "@/components/product/ThumbImage";
import { BadgeToggles } from "./BadgeToggles";
import Modal from "./Modal";
import { adminBtn, adminInput, fmtDate, ProductStatusBadge } from "./ui";
import { ErrorNote, useAdminAction } from "./useAdminAction";

export type ProductTableRow = {
  id: number;
  code: string | null;
  name: string;
  categoryId: string;
  categoryName: string | null;
  extraCategoryCount: number;
  price: number;
  salePrice: number | null;
  sellingPrice: number;
  benefitName: string | null;
  periodSale: "on" | "wait" | "end" | null;
  imageUrl: string | null;
  thumbSlides: string[];
  tone: string;
  status: "active" | "hidden" | "soldout";
  badges: string[];
  totalStock: number;
  stockUntracked?: boolean;
  variantCount: number;
  supplyCount: number;
  lowStock: boolean;
  createdAt: Date;
  updatedAt: Date;
};
type Draft = { name: string; categoryId: string; price: string; salePrice: string; status: ProductTableRow["status"] };
type Ask = { kind: "copy"; ids: number[] } | { kind: "trash"; ids: number[] };

const digits = (v: string) => v.replace(/\D/g, "");

/**
 * 상품 목록: 체크한 줄은 이름·기본 분류·정가·할인가·판매 상태를 바로 고칠 수 있다.
 * 선택수정 / 선택복사 / 선택삭제(휴지통으로, 대표 관리자만). 줄마다 수정·복사·보기.
 * 정렬은 열 제목을 누르거나(누를 때마다 오름·내림이 바뀐다) 오른쪽 선택 상자에서 고른다 (주소의 ?sort=).
 * 좁은 화면(휴대폰)에서는 표 대신 카드로 보여 준다.
 */
export function ProductTable({
  rows,
  categories,
  badges,
  editable,
  owner,
  sort = "",
  query = "",
  listQuery = "",
}: {
  rows: ProductTableRow[];
  categories: { id: string; label: string }[];
  /** 쇼핑몰 설정의 배지 목록 (줄마다 켜고 끄는 상품유형) */
  badges: { id: string; label: string }[];
  editable: boolean;
  owner: boolean;
  /** 지금 정렬: "name" 오름차순, "-name" 내림차순, "" 최근 등록순 */
  sort?: ProductSort;
  /** 정렬 링크에 이어 붙일 지금 검색 조건 (정렬·쪽을 뺀 것) */
  query?: string;
  /** 지금 목록의 검색 조건·정렬·쪽. 상품 수정 화면에 들고 가서 저장 뒤 이 목록으로 돌아온다 (lib/admin-product-list.ts) */
  listQuery?: string;
}) {
  const router = useRouter();
  const { busy, error, run } = useAdminAction();
  const [drafts, setDrafts] = useState<Record<number, Draft>>({});
  const [note, setNote] = useState<string | null>(null);
  /** 방금 휴지통으로 보낸 상품 (바로 되돌릴 수 있게) */
  const [trashed, setTrashed] = useState<number[]>([]);
  const [ask, setAsk] = useState<Ask | null>(null);
  const picked = Object.keys(drafts).map(Number);

  const sortHref = (next: ProductSort) => {
    const qs = [query, next ? `sort=${encodeURIComponent(next)}` : ""].filter(Boolean).join("&");
    return qs ? `/admin/products?${qs}` : "/admin/products";
  };
  /** 열 제목 정렬 링크 */
  const head = (key: SortKey, label: string) => {
    const dir = sortDirection(sort, key);
    return (
      <Link href={sortHref(nextProductSort(sort, key))} className={`hover:text-ink hover:underline ${dir !== "none" ? "text-ink" : ""}`} title={`${label} 기준으로 정렬`}>
        {label}
        {dir !== "none" && <span aria-hidden className="ml-0.5">{dir === "descending" ? "▼" : "▲"}</span>}
      </Link>
    );
  };

  const toggle = (r: ProductTableRow, on: boolean) =>
    setDrafts((d) => {
      const n = { ...d };
      if (on) n[r.id] = { name: r.name, categoryId: r.categoryId, price: String(r.price), salePrice: r.salePrice == null ? "" : String(r.salePrice), status: r.status };
      else delete n[r.id];
      return n;
    });
  const set = (id: number, patch: Partial<Draft>) => setDrafts((d) => ({ ...d, [id]: { ...d[id], ...patch } }));
  const all = rows.length > 0 && picked.length === rows.length;
  const toggleAll = (on: boolean) => rows.forEach((r) => toggle(r, on));

  async function save() {
    setNote(null);
    setTrashed([]);
    const body = picked.map((id) => {
      const d = drafts[id];
      return { id, name: d.name, categoryId: d.categoryId, price: Number(d.price) || 0, salePrice: d.salePrice === "" ? null : Number(d.salePrice), status: d.status };
    });
    if (await run(() => api("/api/admin/products/bulk", { method: "PATCH", body: { rows: body } }))) {
      setDrafts({});
      setNote(`${body.length}개 저장했습니다.`);
    }
  }
  async function copy(ids: number[]) {
    setAsk(null);
    setNote(null);
    setTrashed([]);
    const made: number[] = [];
    const ok = await run(async () => {
      for (const id of ids) made.push((await api<{ id: number }>(`/api/admin/products/${id}/copy`, { method: "POST" })).id);
    });
    if (ok) {
      setDrafts({});
      if (made.length === 1) router.push(productEditHref(made[0], listQuery));
      else setNote(`${made.length}개 복사했습니다 (숨김 상태).`);
    } else if (made.length) setNote(`${made.length}개까지만 복사했습니다.`);
  }
  async function remove(ids: number[]) {
    setAsk(null);
    setNote(null);
    setTrashed([]);
    const r = { deleted: 0, skipped: [] as number[] };
    if (await run(async () => Object.assign(r, await api<typeof r>("/api/admin/products/bulk", { method: "DELETE", body: { ids } })))) {
      setDrafts({});
      setTrashed(ids.filter((id) => !r.skipped.includes(id)));
      setNote(`${r.deleted}개를 휴지통으로 보냈습니다.${r.skipped.length ? ` 주문 이력이 있어 건너뜀: #${r.skipped.join(", #")} (숨김으로 바꿔 주세요)` : ""}`);
    }
  }
  async function undoTrash() {
    const ids = trashed;
    if (await run(() => api("/api/admin/trash", { method: "POST", body: { kind: "product", action: "restore", ids } }))) {
      setTrashed([]);
      setNote(`${ids.length}개를 되돌렸습니다. 숨김 상태이니 확인한 뒤 판매중으로 바꿔 주세요.`);
    }
  }

  const priceView = (p: ProductTableRow) => (
    <>
      {p.sellingPrice < p.price ? (
        <>
          <span className="block font-semibold text-ink">{won(p.sellingPrice)}</span>
          <span className="text-[12px] text-[#aaa] line-through">{won(p.price)}</span>
        </>
      ) : (
        <span className="font-semibold text-ink">{won(p.price)}</span>
      )}
      {p.benefitName && <span className="block text-[11px] text-brand">혜택 {p.benefitName}</span>}
      {p.periodSale && <span className={`block text-[11px] ${p.periodSale === "on" ? "text-brand" : "text-sub"}`}>기간할인 {p.periodSale === "on" ? "진행 중" : p.periodSale === "wait" ? "시작 전" : "끝남"}</span>}
    </>
  );
  const stockTone = (p: ProductTableRow) => (p.stockUntracked ? "text-ink" : p.totalStock === 0 ? "font-bold text-[#d93036]" : p.lowStock ? "font-bold text-[#b25e00]" : "text-ink");
  const stockView = (p: ProductTableRow) => (
    <>
      {p.stockUntracked ? "제한 없음" : p.totalStock.toLocaleString()}{" "}
      <span className="font-normal text-sub">
        ({p.variantCount}
        {p.supplyCount > 0 ? ` + 추가 ${p.supplyCount}` : ""})
      </span>
    </>
  );
  const categorySelect = (p: ProductTableRow, d: Draft, cls = "") => (
    <select value={d.categoryId} onChange={(e) => set(p.id, { categoryId: e.target.value })} aria-label={`${p.name} 기본 분류`} className={`${adminInput} ${cls}`}>
      {categories.map((c) => (
        <option key={c.id} value={c.id}>
          {c.label}
        </option>
      ))}
    </select>
  );
  const statusSelect = (p: ProductTableRow, d: Draft, cls = "") => (
    <select value={d.status} onChange={(e) => set(p.id, { status: e.target.value as Draft["status"] })} aria-label={`${p.name} 판매 상태`} className={`${adminInput} ${cls}`}>
      <option value="active">판매</option>
      <option value="soldout">품절</option>
      <option value="hidden">숨김</option>
    </select>
  );
  const thumb = (p: ProductTableRow, size: string) => (
    <Link href={productEditHref(p.id, listQuery)} aria-label={`${p.name} 수정`} className={`${size} shrink-0 overflow-hidden rounded-md`} style={{ background: p.tone }}>
      {/* 쇼핑몰 목록 카드와 같게: 전환 썸네일이 있으면 그것을 차례로, 없으면 대표 이미지 */}
      {p.thumbSlides.length >= 2 ? (
        <ThumbImage url={p.thumbSlides[0]} slides={p.thumbSlides} alt="" sizes="64px" className="h-full w-full object-cover" />
      ) : (
        p.imageUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={thumbSrc(p.imageUrl)} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
        )
      )}
    </Link>
  );
  const rowActions = (p: ProductTableRow) => (
    <div className="flex flex-wrap gap-1">
      <Link href={productEditHref(p.id, listQuery)} className={adminBtn.small}>
        수정
      </Link>
      {editable && (
        <button type="button" disabled={busy} onClick={() => setAsk({ kind: "copy", ids: [p.id] })} className={adminBtn.small} aria-label={`${p.name} 복사`}>
          복사
        </button>
      )}
      <a href={`/product/${p.id}`} target="_blank" rel="noreferrer" className={adminBtn.small} aria-label={`${p.name} 쇼핑몰에서 보기 (새 창)`}>
        보기
      </a>
    </div>
  );

  return (
    <div className="space-y-3">
      <div className="sticky top-[64px] z-10 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-white/95 px-3 py-2.5 shadow-sm backdrop-blur lg:top-2">
        {editable && (
          <>
            <label className="flex items-center gap-1.5 text-[13px] text-sub md:hidden">
              <input type="checkbox" checked={all} onChange={(e) => toggleAll(e.target.checked)} />
              전체
            </label>
            <span className="text-[13px] text-sub">선택 {picked.length}개</span>
            <button type="button" disabled={busy || !picked.length} onClick={save} className={adminBtn.primary}>
              선택수정
            </button>
            <button type="button" disabled={busy || !picked.length} onClick={() => setAsk({ kind: "copy", ids: picked })} className={adminBtn.outline}>
              선택복사
            </button>
            {owner && (
              <button type="button" disabled={busy || !picked.length} onClick={() => setAsk({ kind: "trash", ids: picked })} className={adminBtn.danger}>
                선택삭제
              </button>
            )}
          </>
        )}
        <select
          aria-label="목록 정렬"
          value={PRODUCT_SORTS.some((s) => s?.value === sort) ? sort : "custom"}
          onChange={(e) => router.push(sortHref(e.target.value as ProductSort))}
          className={`${adminInput} ml-auto w-auto max-w-[210px]`}
        >
          {/* 열 제목으로만 고를 수 있는 방향(예: 상품코드 역순)일 때 */}
          {!PRODUCT_SORTS.some((s) => s?.value === sort) && <option value="custom">열 제목 정렬</option>}
          {PRODUCT_SORTS.map((s, i) =>
            s ? (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ) : (
              <hr key={`sep${i}`} />
            ),
          )}
        </select>
        {(note || error) && (
          <div className="flex w-full flex-wrap items-center gap-2" aria-live="polite">
            {note && <span className="text-[13px] font-semibold text-brand">{note}</span>}
            {trashed.length > 0 && (
              <button type="button" disabled={busy} onClick={undoTrash} className={adminBtn.small}>
                되돌리기
              </button>
            )}
            <ErrorNote error={error} />
          </div>
        )}
      </div>

      {/* 넓은 화면: 표 */}
      <div className="hidden overflow-x-auto rounded-xl border border-line bg-white md:block">
        <table className="w-full min-w-[1080px] text-[13px]">
          <thead className="border-b border-line bg-[#fafafa] text-left text-[12px] text-sub">
            <tr>
              {editable && (
                <th scope="col" className="w-10 px-3 py-3">
                  <input type="checkbox" checked={all} aria-label="전체 선택" onChange={(e) => toggleAll(e.target.checked)} />
                </th>
              )}
              <th scope="col" aria-sort={sortDirection(sort, "code")} className="px-4 py-3 font-semibold">
                {head("code", "상품코드")}
              </th>
              <th scope="col" aria-sort={sortDirection(sort, "category")} className="px-4 py-3 font-semibold">
                {head("category", "분류")}
              </th>
              <th scope="col" aria-sort={sortDirection(sort, "name")} className="px-4 py-3 font-semibold">
                {head("name", "상품명")}
              </th>
              <th scope="col" className="px-4 py-3 font-semibold">
                상품유형
              </th>
              <th scope="col" aria-sort={sortDirection(sort, "price")} className="px-4 py-3 text-right font-semibold">
                {head("price", "판매가")}
              </th>
              <th scope="col" aria-sort={sortDirection(sort, "stock")} className="px-4 py-3 text-right font-semibold">
                {head("stock", "재고 (옵션)")}
              </th>
              <th scope="col" aria-sort={sortDirection(sort, "status")} className="px-4 py-3 font-semibold">
                {head("status", "상태")}
              </th>
              <th scope="col" className="px-4 py-3 font-semibold">
                관리
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((p) => {
              const d = drafts[p.id];
              return (
                <tr key={p.id} className={d ? "bg-brand-soft/40" : "hover:bg-[#fafafa]"}>
                  {editable && (
                    <td className="px-3 py-2.5 align-top">
                      <input type="checkbox" checked={!!d} aria-label={`${p.name} 선택`} onChange={(e) => toggle(p, e.target.checked)} className="mt-3" />
                    </td>
                  )}
                  <td className="px-4 py-2.5 font-mono text-[12px] text-sub">
                    {p.code || "-"}
                    <span className="block">#{p.id}</span>
                  </td>
                  <td className="px-4 py-2.5 text-sub">
                    {d ? categorySelect(p, d, "max-w-[160px]") : (p.categoryName ?? p.categoryId)}
                    {p.extraCategoryCount > 0 && <span className="block text-[12px]">+ 추가 {p.extraCategoryCount}곳</span>}
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-3">
                      {thumb(p, "h-11 w-11")}
                      {d ? (
                        <input value={d.name} maxLength={100} onChange={(e) => set(p.id, { name: e.target.value })} aria-label="상품명" className={`${adminInput} min-w-[200px]`} />
                      ) : (
                        <Link href={productEditHref(p.id, listQuery)} className="font-semibold text-ink hover:text-brand">
                          {p.name}
                        </Link>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-2.5">
                    <BadgeToggles productId={p.id} initial={p.badges} options={badges} />
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    {d ? (
                      <div className="ml-auto flex w-32 flex-col gap-1">
                        <input inputMode="numeric" value={d.price} onChange={(e) => set(p.id, { price: digits(e.target.value) })} aria-label="정가" placeholder="정가" className={`${adminInput} text-right`} />
                        <input inputMode="numeric" value={d.salePrice} onChange={(e) => set(p.id, { salePrice: digits(e.target.value) })} aria-label="할인가" placeholder="할인가 (없으면 비움)" className={`${adminInput} text-right`} />
                      </div>
                    ) : (
                      priceView(p)
                    )}
                  </td>
                  <td className={`px-4 py-2.5 text-right ${stockTone(p)}`}>{stockView(p)}</td>
                  <td className="px-4 py-2.5">{d ? statusSelect(p, d, "max-w-[100px]") : <ProductStatusBadge status={p.status} />}</td>
                  <td className="px-4 py-2.5">
                    {rowActions(p)}
                    <span className="mt-1 block text-[11px] text-sub" title={`등록 ${fmtDate(p.createdAt, false)}`}>
                      수정 {fmtDate(p.updatedAt, false)}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 && <p className="py-16 text-center text-[13px] text-sub">조건에 맞는 상품이 없습니다.</p>}
      </div>

      {/* 좁은 화면: 카드 */}
      <ul className="space-y-2 md:hidden">
        {rows.map((p) => {
          const d = drafts[p.id];
          return (
            <li key={p.id} className={`rounded-xl border bg-white p-3 ${d ? "border-brand" : "border-line"}`}>
              <div className="flex gap-3">
                {editable && <input type="checkbox" checked={!!d} aria-label={`${p.name} 선택`} onChange={(e) => toggle(p, e.target.checked)} className="mt-1 h-5 w-5 shrink-0" />}
                {thumb(p, "h-16 w-16")}
                <div className="min-w-0 flex-1 text-[13px]">
                  <Link href={productEditHref(p.id, listQuery)} className="block break-words font-semibold text-ink">
                    {p.name}
                  </Link>
                  <p className="mt-0.5 break-all text-[12px] text-sub">
                    #{p.id}
                    {p.code ? ` · ${p.code}` : ""} · {p.categoryName ?? p.categoryId}
                    {p.extraCategoryCount > 0 ? ` +${p.extraCategoryCount}` : ""}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                    <ProductStatusBadge status={p.status} />
                    <span className={stockTone(p)}>재고 {stockView(p)}</span>
                  </div>
                </div>
                {!d && <div className="shrink-0 text-right text-[13px]">{priceView(p)}</div>}
              </div>
              {d && (
                <div className="mt-3 grid grid-cols-2 gap-2 border-t border-line pt-3">
                  <input value={d.name} maxLength={100} onChange={(e) => set(p.id, { name: e.target.value })} aria-label="상품명" className={`${adminInput} col-span-2`} />
                  {categorySelect(p, d, "col-span-2")}
                  <input inputMode="numeric" value={d.price} onChange={(e) => set(p.id, { price: digits(e.target.value) })} aria-label="정가" placeholder="정가" className={`${adminInput} text-right`} />
                  <input inputMode="numeric" value={d.salePrice} onChange={(e) => set(p.id, { salePrice: digits(e.target.value) })} aria-label="할인가" placeholder="할인가 (없으면 비움)" className={`${adminInput} text-right`} />
                  {statusSelect(p, d, "col-span-2")}
                </div>
              )}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                <BadgeToggles productId={p.id} initial={p.badges} options={badges} />
                {rowActions(p)}
              </div>
            </li>
          );
        })}
        {rows.length === 0 && <li className="rounded-xl border border-line bg-white py-16 text-center text-[13px] text-sub">조건에 맞는 상품이 없습니다.</li>}
      </ul>

      {ask && (
        <Modal
          title={ask.kind === "copy" ? `상품 ${ask.ids.length}개 복사` : `상품 ${ask.ids.length}개 삭제`}
          onClose={() => setAsk(null)}
          footer={
            <>
              <button type="button" onClick={() => setAsk(null)} className={adminBtn.outline}>
                취소
              </button>
              {ask.kind === "copy" ? (
                <button type="button" onClick={() => copy(ask.ids)} className={adminBtn.primary}>
                  복사
                </button>
              ) : (
                <button type="button" onClick={() => remove(ask.ids)} className={adminBtn.danger}>
                  휴지통으로 보내기
                </button>
              )}
            </>
          }
        >
          {ask.kind === "copy" ? (
            <p className="text-[14px] leading-6 text-ink">
              복사본은 &lsquo;숨김&rsquo; 상태, 재고 0으로 만들어집니다. 상품코드·관련상품·후기는 복사하지 않습니다.
            </p>
          ) : (
            <p className="text-[14px] leading-6 text-ink">
              쇼핑몰에서 바로 사라지고, 휴지통에서 복구할 수 있습니다. 주문 이력이 있는 상품은 건너뜁니다.
            </p>
          )}
        </Modal>
      )}
    </div>
  );
}
