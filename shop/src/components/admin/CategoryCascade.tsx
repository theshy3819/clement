"use client";

import { useState } from "react";
import type { CategoryNode } from "@/lib/admin-category-nodes";
import { adminInput } from "./ui";

/**
 * 분류 고르기 (대분류를 고르면 그 아래 중분류를 고른다).
 * 고른 값은 name 이름의 숨은 칸으로 폼에 실린다: 중분류를 골랐으면 중분류, 아니면 대분류, 둘 다 안 골랐으면 빈 값.
 */
export function CategoryCascade({
  tree,
  name,
  defaultValue,
  allLabel = "- 대분류 선택 -",
  required = false,
}: {
  tree: CategoryNode[];
  name: string;
  defaultValue: string;
  /** 대분류를 안 고른 상태의 글자 (예: 전체 카테고리) */
  allLabel?: string;
  /** 대분류를 꼭 골라야 하면 true (빈 칸을 두지 않는다) */
  required?: boolean;
}) {
  const parentOf = (id: string) => tree.find((c) => c.id === id || c.children.some((s) => s.id === id));
  const start = parentOf(defaultValue);
  const [main, setMain] = useState(start?.id ?? (required ? (tree[0]?.id ?? "") : ""));
  const [sub, setSub] = useState(start && start.id !== defaultValue ? defaultValue : "");
  const children = tree.find((c) => c.id === main)?.children ?? [];

  return (
    <>
      <input type="hidden" name={name} value={sub || main} />
      <select
        aria-label="대분류"
        value={main}
        onChange={(e) => {
          setMain(e.target.value);
          setSub("");
        }}
        className={`${adminInput} max-w-[200px]`}
      >
        {!required && <option value="">{allLabel}</option>}
        {tree.map((c) => (
          <option key={c.id} value={c.id}>
            {c.label}
          </option>
        ))}
      </select>
      <select aria-label="중분류" value={sub} disabled={children.length === 0} onChange={(e) => setSub(e.target.value)} className={`${adminInput} max-w-[200px]`}>
        <option value="">{children.length ? "- 중분류 선택 -" : "- 중분류 없음 -"}</option>
        {children.map((s) => (
          <option key={s.id} value={s.id}>
            {s.label}
          </option>
        ))}
      </select>
    </>
  );
}
