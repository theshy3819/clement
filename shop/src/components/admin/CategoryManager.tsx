"use client";

import { useState, type FormEvent } from "react";
import { api } from "@/lib/client/api";
import { describeAutoRule, type CategoryAutoRule } from "@/lib/category-auto-rule";
import { CategoryAutoRuleEditor } from "./CategoryAutoRuleEditor";
import { adminBtn, adminInput } from "./ui";
import { ErrorNote, useAdminAction } from "./useAdminAction";

export type CategoryNode = {
  id: string;
  name: string;
  parentId: string | null;
  visible: boolean;
  autoRule: CategoryAutoRule | null;
  accent: boolean;
  productCount: number;
  children: CategoryNode[];
};

export function CategoryManager({ tree, badges }: { tree: CategoryNode[]; badges: { id: string; label: string }[] }) {
  /** 자동 규칙을 고치고 있는 분류 */
  const [ruleOf, setRuleOf] = useState<CategoryNode | null>(null);
  const badgeLabel = (id: string) => badges.find((b) => b.id === id)?.label ?? id;
  const { busy, error, run } = useAdminAction();
  const [form, setForm] = useState({ parentId: "", slug: "", name: "" });

  const patch = (id: string, body: object) => run(() => api(`/api/admin/categories/${encodeURIComponent(id)}`, { method: "PATCH", body }));

  async function add(ev: FormEvent) {
    ev.preventDefault();
    const ok = await run(() => api("/api/admin/categories", { body: { ...form, parentId: form.parentId || null } }));
    if (ok) setForm({ ...form, slug: "", name: "" });
  }

  function rename(c: CategoryNode) {
    const name = window.prompt("새 분류 이름", c.name)?.trim();
    if (name && name !== c.name) void patch(c.id, { name });
  }

  /** 다른 대분류 아래로 옮기거나 대분류로 빼기. 주소와 상품은 그대로다 */
  function reparent(c: CategoryNode, to: string) {
    const parentId = to || null;
    if (parentId === c.parentId) return;
    const where = parentId ? `'${tree.find((t) => t.id === parentId)?.name ?? parentId}' 아래 소분류로` : "대분류로";
    if (window.confirm(`'${c.name}' 분류를 ${where} 옮길까요?
주소(/category/${c.id})와 상품은 그대로입니다.`)) void patch(c.id, { parentId });
  }

  function remove(c: CategoryNode) {
    if (window.confirm(`'${c.name}' 분류를 지울까요?`)) void run(() => api(`/api/admin/categories/${encodeURIComponent(c.id)}`, { method: "DELETE" }));
  }

  /** 줄마다 있는 [추가]: 그 분류 아래에 소분류를 넣도록 아래 폼을 맞춰 준다 */
  function addUnder(c: CategoryNode) {
    setForm({ parentId: c.id, slug: "", name: "" });
    document.getElementById("category-add")?.scrollIntoView({ behavior: "smooth", block: "center" });
    document.getElementById("category-add-name")?.focus({ preventScroll: true });
  }

  const row = (c: CategoryNode, depth: number, i: number, siblings: number): React.ReactNode => [
    <tr key={c.id} className={c.visible ? "" : "bg-[#fafafa]"}>
      <td className="px-4 py-2.5 font-mono text-[12px] text-sub">
        <a href={`/category/${c.id}`} target="_blank" rel="noopener noreferrer" className="hover:text-ink hover:underline">
          {c.id}
        </a>
      </td>
      <td className={`px-4 py-2.5 ${depth ? "pl-9" : ""}`}>
        {depth > 0 && <span className="mr-1 text-sub">└</span>}
        <span className={`font-semibold ${c.visible ? "text-ink" : "text-[#aaa]"}`}>{c.name}</span>
      </td>
      <td className="px-4 py-2.5 text-right">
        <a href={`/admin/products?category=${encodeURIComponent(c.id)}`} className="text-ink hover:underline">
          {c.productCount.toLocaleString()}
        </a>
      </td>
      <td className="px-4 py-2.5">
        <button type="button" disabled={busy} onClick={() => setRuleOf(c)} aria-label={`${c.name} 자동 규칙${c.autoRule ? ` (${describeAutoRule(c.autoRule, badgeLabel)})` : " 없음"}`} className={`max-w-[190px] truncate text-left text-[12px] hover:underline ${c.autoRule ? "font-semibold text-ink" : "text-sub"}`}>
          {c.autoRule ? describeAutoRule(c.autoRule, badgeLabel) : "없음"}
          {c.accent && <span className="ml-1.5 rounded bg-[#f0f0f2] px-1 py-0.5 text-[11px] font-semibold text-sub">강조</span>}
        </button>
      </td>
      <td className="px-4 py-2.5 text-center">
        <input type="checkbox" checked={c.visible} disabled={busy} onChange={() => patch(c.id, { visible: !c.visible })} aria-label={`${c.name} 판매가능`} />
      </td>
      <td className="px-4 py-2.5">
        <span className="flex gap-1">
          <button type="button" disabled={busy || i === 0} onClick={() => patch(c.id, { move: "up" })} aria-label={`${c.name} 위로`} className={adminBtn.small}>
            ↑
          </button>
          <button type="button" disabled={busy || i === siblings - 1} onClick={() => patch(c.id, { move: "down" })} aria-label={`${c.name} 아래로`} className={adminBtn.small}>
            ↓
          </button>
        </span>
      </td>
      <td className="px-4 py-2.5">
        <select
          value={c.parentId ?? ""}
          disabled={busy || c.children.length > 0}
          onChange={(e) => reparent(c, e.target.value)}
          aria-label={`${c.name} 상위분류`}
          title={c.children.length > 0 ? "하위 분류가 있어 다른 분류 아래로 옮길 수 없습니다" : "다른 대분류 아래로 옮기거나 대분류로 빼기"}
          className={`${adminBtn.small} max-w-[150px] pr-1`}
        >
          <option value="">{depth ? "대분류로 빼기" : "대분류"}</option>
          {tree
            .filter((t) => t.id !== c.id)
            .map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} 아래
              </option>
            ))}
        </select>
      </td>
      <td className="px-4 py-2.5">
        <span className="flex gap-1">
          {depth === 0 && (
            <button type="button" disabled={busy} onClick={() => addUnder(c)} className={adminBtn.small}>
              추가
            </button>
          )}
          <button type="button" disabled={busy} onClick={() => rename(c)} className={adminBtn.small}>
            수정
          </button>
          <button type="button" disabled={busy} onClick={() => remove(c)} className={`${adminBtn.small} text-[#d93036]`}>
            삭제
          </button>
        </span>
      </td>
    </tr>,
    ...c.children.map((k, j) => row(k, depth + 1, j, c.children.length)),
  ];
  const total = tree.reduce((n, c) => n + 1 + c.children.length, 0);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[13px] text-ink">
          생성된 분류 수 <b>{total.toLocaleString()}개</b>
        </p>
        <button type="button" onClick={() => { setForm({ parentId: "", slug: "", name: "" }); document.getElementById("category-add")?.scrollIntoView({ behavior: "smooth", block: "center" }); document.getElementById("category-add-name")?.focus({ preventScroll: true }); }} className={adminBtn.primary}>
          분류 추가
        </button>
      </div>
      <section className="overflow-x-auto rounded-xl border border-line bg-white">
        <table className="w-full min-w-[1040px] text-[13px]">
          <thead className="border-b border-line bg-[#fafafa] text-left text-[12px] text-sub">
            <tr>
              <th className="px-4 py-3 font-semibold">분류코드</th>
              <th className="px-4 py-3 font-semibold">분류명</th>
              <th className="px-4 py-3 text-right font-semibold">상품수</th>
              <th className="px-4 py-3 font-semibold">자동 규칙</th>
              <th className="px-4 py-3 text-center font-semibold">판매가능</th>
              <th className="px-4 py-3 font-semibold">출력순서</th>
              <th className="px-4 py-3 font-semibold">상위분류</th>
              <th className="px-4 py-3 font-semibold">관리</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">{tree.map((c, i) => row(c, 0, i, tree.length))}</tbody>
        </table>
        {tree.length === 0 && <p className="py-10 text-center text-[13px] text-sub">분류가 없습니다.</p>}
      </section>

      <form id="category-add" onSubmit={add} className="space-y-2 rounded-xl border border-line bg-white p-5">
        <p className="text-[13px] font-semibold text-ink">분류 추가</p>
        <div className="grid gap-2 md:grid-cols-[180px_1fr_1fr_auto]">
          <select value={form.parentId} onChange={(e) => setForm({ ...form, parentId: e.target.value })} aria-label="상위 분류" className={adminInput}>
            <option value="">대분류로 추가</option>
            {tree.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} 아래 소분류
              </option>
            ))}
          </select>
          <input id="category-add-name" aria-label="분류 이름" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="분류 이름 (예: 주방용품)" className={adminInput} />
          <input
            required
            aria-label="주소용 영문"
            value={form.slug}
            onChange={(e) => setForm({ ...form, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") })}
            placeholder="주소용 영문 (예: cross)"
            className={`${adminInput} font-mono`}
          />
          <button disabled={busy} className={adminBtn.primary}>
            추가
          </button>
        </div>
        <p className="text-[12px] text-sub">
          주소는 <span className="font-mono">/category/{form.parentId ? `${form.parentId}-` : ""}{form.slug || "영문"}</span> 가 되며 나중에 바꿀 수 없습니다. 상품이나 하위 분류가 있는 분류는 지울 수 없으니 판매가능 체크를 푸세요.
        </p>
      </form>
      <ErrorNote error={error} />
      {ruleOf && (
        <CategoryAutoRuleEditor
          key={ruleOf.id}
          category={ruleOf}
          badges={badges}
          busy={busy}
          error={error}
          onClose={() => setRuleOf(null)}
          onSave={async (body) => {
            if (await patch(ruleOf.id, body)) setRuleOf(null);
          }}
        />
      )}
    </div>
  );
}
