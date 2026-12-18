"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useState, useTransition } from "react";
import { api, ApiError } from "@/lib/client/api";
import { ImageListEditor } from "./ImageListEditor";
import { adminBtn, adminInput, Card } from "./ui";

type Block = {
  position: "top" | "bottom";
  label: string;
  hint: string;
  images: string[];
  updatedAt: string | null;
  /** 분류별 화면에서 비워 두었을 때 대신 나가는 이미지 (어느 분류 것인지, 몇 장인지) */
  inherited: { from: string; count: number } | null;
};
type CategoryOption = { id: string; label: string; custom: boolean };

export function DetailBlockEditor({ blocks, categoryId, categories }: { blocks: Block[]; categoryId: string; categories: CategoryOption[] }) {
  const router = useRouter();
  const selectId = useId();
  const [moving, startMove] = useTransition();
  /** 저장하지 않은 칸 (position 목록). 분류를 바꾸기 전에 묻는다 */
  const [dirty, setDirty] = useState<ReadonlySet<string>>(() => new Set());
  const custom = categories.filter((c) => c.custom);

  // 저장하지 않고 창을 닫거나 새로 고치면 브라우저가 한 번 묻는다
  useEffect(() => {
    if (!dirty.size) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function go(id: string) {
    if (id === categoryId) return;
    if (dirty.size && !window.confirm("저장하지 않은 변경이 있습니다. 버리고 다른 분류로 갈까요?")) return;
    startMove(() => router.push(id ? `/admin/detail-blocks?category=${encodeURIComponent(id)}` : "/admin/detail-blocks"));
  }

  return (
    <div className="space-y-5">
      {categories.length > 0 && (
        <Card>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <label htmlFor={selectId} className="shrink-0 text-[13px] font-bold text-ink">
              적용 범위
            </label>
            <select id={selectId} className={`${adminInput} sm:max-w-[360px]`} value={categoryId} disabled={moving} onChange={(e) => go(e.target.value)}>
              <option value="">전체 공통 (모든 상품)</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                  {c.custom ? " · 따로 설정됨" : ""}
                </option>
              ))}
            </select>
            {moving && (
              <span className="text-[12px] text-sub" role="status">
                불러오는 중…
              </span>
            )}
          </div>
          <p className="mt-3 text-[12px] leading-relaxed text-sub">
            분류를 고르면 그 분류(와 하위 분류) 상품에만 쓰는 이미지를 따로 둘 수 있습니다. 따로 두지 않은 분류는 상위 분류의 것, 그것도 없으면 전체 공통 이미지를 씁니다.
          </p>
          {custom.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              <span className="text-[12px] text-sub">따로 설정된 분류</span>
              {custom.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={`${adminBtn.small} ${c.id === categoryId ? "border-ink" : ""}`}
                  aria-pressed={c.id === categoryId}
                  disabled={moving}
                  onClick={() => go(c.id)}
                >
                  {c.label}
                </button>
              ))}
            </div>
          )}
        </Card>
      )}
      <div className="grid gap-5 xl:grid-cols-2">
        {blocks.map((b) => (
          <BlockCard
            key={b.position}
            block={b}
            categoryId={categoryId}
            onDirty={(d) =>
              setDirty((cur) => {
                if (cur.has(b.position) === d) return cur;
                const next = new Set(cur);
                if (d) next.add(b.position);
                else next.delete(b.position);
                return next;
              })
            }
          />
        ))}
      </div>
    </div>
  );
}

function BlockCard({ block, categoryId, onDirty }: { block: Block; categoryId: string; onDirty: (dirty: boolean) => void }) {
  const router = useRouter();
  const [images, setImages] = useState(block.images);
  /** 마지막으로 저장된 목록 (저장 뒤에는 서버 값이 다시 오기 전에도 '바뀐 것 없음'으로 본다) */
  const [base, setBase] = useState(block.images);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const dirty = images.join("\n") !== base.join("\n");

  useEffect(() => {
    onDirty(dirty);
    // onDirty 는 부모가 매번 새로 만들지만 하는 일은 같다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dirty]);

  async function save() {
    setSaving(true);
    setMsg(null);
    try {
      await api(`/api/admin/detail-blocks/${block.position}`, { method: "PUT", body: { images, categoryId } });
      setBase(images);
      setMsg({
        ok: true,
        text: categoryId && !images.length ? "이 분류의 이미지를 비웠습니다. 상위 분류나 전체 공통 이미지를 씁니다." : "저장했습니다. 쇼핑몰 상세페이지에 바로 반영됩니다.",
      });
      router.refresh();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof ApiError ? e.message : "저장하지 못했습니다. 잠시 후 다시 시도해 주세요." });
    } finally {
      setSaving(false);
    }
  }

  const emptyText = !categoryId
    ? "비워 두면 상세페이지에 아무것도 넣지 않습니다."
    : block.inherited
      ? `비워 두면 '${block.inherited.from}' 이미지 ${block.inherited.count}장을 그대로 씁니다.`
      : "비워 두면 이 분류 상품의 상세페이지에 아무것도 넣지 않습니다.";

  return (
    <Card
      title={
        <span>
          {block.label} <span className="font-normal text-sub">· {block.hint}</span>
        </span>
      }
    >
      <ImageListEditor value={images} onChange={setImages} max={10} emptyText={emptyText} />
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" className={adminBtn.brand} disabled={saving || !dirty} onClick={save}>
          {saving ? "저장 중…" : "저장"}
        </button>
        {dirty && !saving && (
          <button
            type="button"
            className={adminBtn.outline}
            onClick={() => {
              setImages(base);
              setMsg(null);
            }}
          >
            되돌리기
          </button>
        )}
        <span role="status" className="text-[12px]">
          {msg ? (
            <span className={msg.ok ? "text-[#1a7f37]" : "text-[#d93036]"}>{msg.text}</span>
          ) : dirty ? (
            <span className="text-[#b25e00]">저장하지 않은 변경이 있습니다.</span>
          ) : block.updatedAt ? (
            <span className="text-sub">마지막 저장 {new Date(block.updatedAt).toLocaleString("ko-KR")}</span>
          ) : null}
        </span>
      </div>
    </Card>
  );
}
