"use client";

// 상품 등록·수정의 옵션 편집
// - 선택옵션: 옵션명 + 항목(하나씩 Enter, 쉼표로 여러 개) 최대 6단. 줄은 '품목추가' 로만 늘어난다 (최대 3,000줄).
//   [선택한 옵션 품목추가]: 체크한 항목의 조합만 (체크가 없는 단은 그 단의 모든 항목). [모든 옵션 품목추가]: 빠진 조합 전부.
//   이미 있는 줄은 값·순서를 그대로 두고, 새 줄은 맨 아래에 붙는다. 새 줄은 재고 0 (품절) · 통보 100 · 재고 사용 · 노출이라
//   재고를 넣어야 팔린다. 지운 조합(저장 전에 지운 것, 예전에 저장하며 지운 것)은 [모든 옵션 품목추가] 로 되살아나지 않는다.
//   옵션 단계를 더하거나 빼면 [모든 옵션 품목추가] 로 줄을 새로 만든다.
// - 추가옵션: 추가옵션명 + 항목 → 줄마다 가격(그 자체 판매가)·재고. 본상품과 함께만 살 수 있다.
//   선택옵션과 같은 방식: 항목을 체크해 [선택한 추가옵션 품목추가], 또는 [모든 추가옵션 품목추가]. 새 줄은 맨 아래, 가격 0 · 재고 0.
//   추가옵션명을 고치면 그 이름의 줄도 따라 바뀐다. 지운 추가옵션은 [모든 추가옵션 품목추가] 로 되살아나지 않는다.
// - 옵션 줄은 하나씩(또는 골라서 여러 개) 삭제할 수 있다. 항목은 항목 칸에 남아서 나중에 체크해 다시 품목추가할 수 있다.
//   저장하면 그 줄은 미노출 + '지운 줄' 표시(deletedAt)로 남는다 (주문 내역 때문에 DB 행은 지우지 않는다. lib/server/admin/products.ts).
//   지운 줄은 수정 화면에 다시 나오지 않고, 같은 조합을 다시 품목추가하면 그 행을 되살려 쓴다 (재고는 화면에 적은 값).
// - 옵션 목록에는 추가금액(+/−)·재고(사용/사용안함)·노출만 둔다. 통보수량·SKU 는 목록에서 빼고 저장돼 있던 값을 그대로 돌려보낸다
//   (통보수량은 재고 관리 화면에서 고친다).

import { useRef, useState } from "react";
import { won } from "@/lib/format";
import { variantUnitPrice } from "@/lib/price-rules";
import { adminBtn, adminInput } from "./ui";

export const MAX_OPTION_LEVELS = 6;
export const MAX_COMBINATIONS = 3000;
/** 품목추가로 생긴 새 줄의 재고. 9999 처럼 큰 수로 넣으면 재고를 고치기 전까지 무제한으로 팔려서 0 (품절) 으로 넣는다 */
const NEW_STOCK = 0;
const NEW_NOTIFY = 100;
const SEP = "\u001e";

type Line = { key: number; name: string; items: string };

export type OptionRow = {
  key: number;
  values: string[];
  priceDelta: string;
  stock: string;
  baseStock?: number;
  /** 가용재고 (창고재고 − 주문이 잡은 수량). 수정 화면에서만 */
  available?: number;
  notifyQty: string;
  /** 재고 사용. false 면 재고를 따지지 않는다 (품절 안 됨, 창고재고 안 줄어듦) */
  trackStock: boolean;
  /** 노출. false 면 쇼핑몰에서 고를 수 없다 */
  active: boolean;
  sku: string;
  /** 이번에 품목추가로 생긴 줄 (재고를 넣으라고 표시) */
  fresh?: boolean;
};

export type SupplyRow = Omit<OptionRow, "values" | "priceDelta"> & { subject: string; item: string; price: string };

export type OptionState = {
  lines: Line[];
  rows: OptionRow[];
  /** 지운 조합 (항목들을 SEP 로 이은 것). [모든 옵션 품목추가] 가 되살리지 않는다 */
  removed: string[];
};
export type SupplyState = {
  lines: Line[];
  rows: SupplyRow[];
  /** 지운 추가옵션 (추가옵션명 SEP 항목). [모든 추가옵션 품목추가] 가 되살리지 않는다 */
  removed: string[];
};

/** 저장돼 있던 옵션 (수정 화면) */
export type InitialVariant = {
  values: string[];
  priceDelta: number;
  stock: number;
  available?: number;
  notifyQty: number;
  trackStock?: boolean;
  active: boolean;
  sku: string | null;
};
export type InitialSupply = Omit<InitialVariant, "values" | "priceDelta"> & { subject: string; item: string; price: number };

let seq = 0;
const nextKey = () => ++seq;
const splitItems = (s: string) => [...new Set(s.split(",").map((x) => x.trim()).filter(Boolean))];
const unique = <T,>(xs: T[]) => [...new Set(xs)];
const filledLines = (lines: Line[]) => lines.filter((l) => l.name.trim() && splitItems(l.items).length);
/** 입력 칸 글자를 정수로 (비었거나 부호만 있으면 0) */
const toInt = (s: string) => {
  const n = parseInt(s, 10);
  return Number.isFinite(n) ? n : 0;
};
/** 새로 생긴 줄의 기본값 */
const newRowDefaults = () => ({ stock: String(NEW_STOCK), notifyQty: String(NEW_NOTIFY), trackStock: true, active: true, sku: "" });
const levelsOf = (lines: Line[]) => filledLines(lines).map((l) => splitItems(l.items));
const comboKey = (values: string[]) => values.join(SEP);
/** 옵션 줄이 지금 옵션 단계 수와 맞는지. 단계를 더하거나 빼면 줄을 새로 만들어야 한다 */
const shapeOk = (lines: Line[], rows: OptionRow[]) => {
  const n = filledLines(lines).length;
  return rows.every((r) => r.values.length === n);
};

// ---- 선택옵션 ----

/**
 * removedOptions: 예전에 지운 옵션 조합 (수정 화면). [모든 옵션 품목추가] 가 되살리지 않게.
 * 미노출로만 둔 줄(지운 것이 아닌 줄)은 미노출 줄로 다시 나온다.
 */
export function initOptionState(subjects: string[], variants: InitialVariant[], removedOptions: string[][] = []): OptionState {
  if (!subjects.length) {
    const v = variants[0];
    const rows = [
      {
        key: nextKey(),
        values: [],
        priceDelta: "0",
        stock: String(v?.stock ?? 0),
        baseStock: v?.stock,
        available: v?.available,
        notifyQty: String(v?.notifyQty ?? 3),
        trackStock: v?.trackStock ?? true,
        active: true,
        sku: v?.sku ?? "",
      },
    ];
    return { lines: [], rows, removed: [] };
  }
  const usable = variants.filter((v) => v.values.length === subjects.length);
  // 항목 목록은 남아 있는 조합(미노출 포함)에서 뽑는다. 지운 조합은 서버가 보내지 않는다
  const lines = subjects.map((name, i) => ({ key: nextKey(), name, items: unique(usable.map((v) => v.values[i])).join(", ") }));
  const rows = usable.map((v) => ({
    key: nextKey(),
    values: v.values,
    priceDelta: String(v.priceDelta),
    stock: String(v.stock),
    baseStock: v.stock,
    available: v.available,
    notifyQty: String(v.notifyQty),
    trackStock: v.trackStock ?? true,
    active: v.active,
    sku: v.sku ?? "",
  }));
  const have = new Set(rows.map((r) => comboKey(r.values)));
  const removed = unique(removedOptions.filter((v) => v.length === subjects.length).map(comboKey)).filter((k) => !have.has(k));
  return { lines, rows, removed };
}

/** 단마다 고른 항목으로 조합을 만든다 (마지막 옵션부터 바뀌는 순서) */
function combinations(levels: string[][]): string[][] {
  return levels.reduce<string[][]>((acc, items) => acc.flatMap((prefix) => items.map((v) => [...prefix, v])), [[]]);
}

/** 옵션명·항목 입력이 올바른지. 틀리면 알릴 문구 */
function linesError(lines: Line[]): string | null {
  const filled = filledLines(lines);
  if (!filled.length) return "옵션1 의 옵션명과 항목을 입력하세요.";
  const names = filled.map((l) => l.name.trim());
  if (new Set(names).size !== names.length) return "옵션명이 중복되었습니다.";
  if (filled.some((l) => splitItems(l.items).some((v) => v.length > 40 || /["'<>]/.test(v)))) return "항목은 40자까지, 따옴표·<> 없이 입력하세요.";
  return null;
}

export function optionPayload(s: OptionState): { optionSubjects: string[]; variants: Record<string, unknown>[] } | string {
  const filled = filledLines(s.lines);
  if (!filled.length && s.rows.some((r) => r.values.length)) return "옵션1 의 옵션명과 항목을 입력하세요.";
  if (filled.length) {
    const bad = linesError(s.lines);
    if (bad) return bad;
    if (!s.rows.length) return "옵션 줄이 없습니다. [모든 옵션 품목추가] 를 눌러 주세요.";
    if (!shapeOk(s.lines, s.rows)) return "옵션 단계가 바뀌었습니다. [모든 옵션 품목추가] 를 눌러 옵션 줄을 새로 만들어 주세요.";
    const levels = levelsOf(s.lines);
    const orphan = s.rows.find((r) => r.values.some((v, i) => !levels[i].includes(v)));
    if (orphan) return `항목에 없는 옵션 줄이 있습니다 (${orphan.values.join(" / ")}). 그 줄을 삭제하거나 항목을 다시 넣어 주세요.`;
  }
  return {
    optionSubjects: filled.map((l) => l.name.trim()),
    variants: s.rows.map((r) => ({
      values: r.values,
      priceDelta: toInt(r.priceDelta),
      stock: toInt(r.stock),
      baseStock: r.baseStock,
      notifyQty: toInt(r.notifyQty),
      trackStock: r.trackStock,
      active: r.active,
      sku: r.sku.trim(),
    })),
  };
}

export function OptionEditor({
  value,
  onChange,
  price,
  sellingPrice,
}: {
  value: OptionState;
  onChange: (s: OptionState) => void;
  /** 정가 · 지금 판매가 (추가금 미리보기용) */
  price: number;
  sellingPrice: number;
}) {
  const [msg, setMsg] = useState<string | null>(null);
  /** 품목추가할 항목 체크 (옵션 단 key → 항목) */
  const [checked, setChecked] = useState<Record<number, string[]>>({});
  const useOptions = value.lines.length > 0;
  const filledCount = filledLines(value.lines).length;
  const isBase = value.rows.every((r) => !r.values.length);
  /** 옵션 단계가 바뀌어 줄을 새로 만들어야 함 (옵션 없던 상품의 기본 줄만 있을 때는 아님) */
  const reshape = filledCount > 0 && !isBase && !shapeOk(value.lines, value.rows);
  const anyChecked = filledLines(value.lines).some((l) => (checked[l.key] ?? []).some((x) => splitItems(l.items).includes(x)));
  // 줄이 하나도 없는 항목 (품목추가를 아직 안 한 항목)
  const levels = levelsOf(value.lines);
  const unused = reshape || isBase ? [] : levels.flatMap((items, i) => items.filter((it) => !value.rows.some((r) => r.values[i] === it)));
  /** 항목을 빼면 그 항목을 쓰는 줄도 같이 지운다 (물어본 뒤). 단계 수가 바뀌는 변경은 그대로 받고 줄은 [모든 옵션 품목추가] 때 새로 만든다 */
  function setLines(lines: Line[]) {
    setMsg(null);
    const n = filledLines(lines).length;
    if (n && n === filledCount && !isBase && shapeOk(value.lines, value.rows)) {
      const next = levelsOf(lines);
      const orphans = value.rows.filter((r) => r.values.some((v, i) => !next[i].includes(v)));
      if (orphans.length) {
        const rows = value.rows.filter((r) => !orphans.includes(r));
        if (!rows.length) return setMsg("옵션 줄을 모두 지울 수는 없습니다. 옵션을 쓰지 않으려면 '옵션 사용' 을 끄세요.");
        if (!window.confirm(`이 항목을 쓰는 옵션 줄 ${orphans.length.toLocaleString()}개도 함께 삭제됩니다. 계속할까요? (상품을 저장해야 반영됩니다)`)) return;
        onChange({ lines, rows, removed: unique([...value.removed, ...orphans.map((r) => comboKey(r.values))]) });
        return;
      }
    }
    onChange({ ...value, lines });
  }
  const setRow = (key: number, patch: Partial<OptionRow>) => onChange({ ...value, rows: value.rows.map((r) => (r.key === key ? { ...r, ...patch } : r)) });

  function toggle(on: boolean) {
    setMsg(null);
    if (on) {
      onChange({ ...value, lines: [{ key: nextKey(), name: "", items: "" }] });
      return;
    }
    if (value.rows.length > 1 && !window.confirm("옵션을 쓰지 않으면 옵션 줄이 모두 빠집니다. (저장하면 예전 옵션은 삭제됩니다)")) return;
    const first = value.rows.find((r) => !r.values.length);
    onChange({
      lines: [],
      rows: [first ?? { key: nextKey(), values: [], priceDelta: "0", stock: "0", notifyQty: "3", trackStock: true, active: true, sku: "" }],
      removed: [],
    });
  }

  /** 고른 옵션 줄만 뺀다. 항목은 남겨 두어 나중에 다시 품목추가할 수 있다 */
  function removeRows(keys: number[]) {
    setMsg(null);
    const gone = value.rows.filter((r) => keys.includes(r.key));
    const rows = value.rows.filter((r) => !keys.includes(r.key));
    if (!rows.length) return setMsg("옵션 줄을 모두 지울 수는 없습니다. 옵션을 쓰지 않으려면 '옵션 사용' 을 끄세요.");
    if (!rows.some((r) => r.active)) return setMsg("노출된 옵션이 1개 이상 남아야 합니다.");
    const removed = unique([...value.removed, ...gone.filter((r) => r.values.length).map((r) => comboKey(r.values))]);
    onChange({ ...value, rows, removed });
    setMsg(`옵션 ${gone.length.toLocaleString()}줄을 삭제했습니다. 상품을 저장하면 반영됩니다.`);
  }

  /**
   * 품목추가. 이미 있는 줄은 그대로 두고 없는 조합만 맨 아래에 붙인다.
   * picked: 체크한 항목의 조합만 (체크가 없는 단은 그 단의 모든 항목). 지운 조합도 체크해서 넣으면 되살린다.
   * all: 빠진 조합 전부. 지운 조합은 넣지 않는다. 옵션 단계가 바뀌었으면 줄을 새로 만든다.
   */
  function addRows(mode: "picked" | "all") {
    setMsg(null);
    const bad = linesError(value.lines);
    if (bad) return setMsg(bad);
    const filled = filledLines(value.lines);
    let choose = levels;
    if (mode === "picked") {
      const picks = filled.map((l, i) => (checked[l.key] ?? []).filter((x) => levels[i].includes(x)));
      if (picks.every((p) => !p.length)) return setMsg("추가할 항목을 체크하세요.");
      if (reshape) return setMsg("옵션 단계가 바뀌었습니다. 먼저 [모든 옵션 품목추가] 로 옵션 줄을 새로 만들어 주세요.");
      choose = picks.map((p, i) => (p.length ? p : levels[i]));
    }
    const total = choose.reduce((n, l) => n * l.length, 1);
    if (total > MAX_COMBINATIONS) return setMsg(`조합이 ${total.toLocaleString()}개입니다. ${MAX_COMBINATIONS.toLocaleString()}개까지 만들 수 있습니다.`);
    if (reshape && !window.confirm(`옵션 단계가 바뀌어 지금 옵션 줄 ${value.rows.length.toLocaleString()}개를 지우고 새로 만듭니다. 새 줄은 재고 0 입니다. 계속할까요?`)) return;
    const keep = reshape || isBase ? [] : value.rows;
    const have = new Set(keep.map((r) => comboKey(r.values)));
    const skip = new Set(mode === "all" && !reshape ? value.removed : []);
    let skipped = 0;
    const added: OptionRow[] = combinations(choose)
      .filter((values) => {
        const k = comboKey(values);
        if (have.has(k)) return false;
        if (skip.has(k)) {
          skipped += 1;
          return false;
        }
        return true;
      })
      .map((values) => ({ key: nextKey(), values, priceDelta: "0", ...newRowDefaults(), fresh: true }));
    if (keep.length + added.length > MAX_COMBINATIONS) return setMsg(`옵션 줄은 ${MAX_COMBINATIONS.toLocaleString()}줄까지 만들 수 있습니다.`);
    if (!added.length) {
      return setMsg(
        skipped
          ? `추가할 새 조합이 없습니다. 지운 조합 ${skipped.toLocaleString()}개는 넣지 않았습니다. 다시 넣으려면 항목을 체크하고 [선택한 옵션 품목추가] 를 누르세요.`
          : "추가할 새 조합이 없습니다. 이미 모두 있습니다.",
      );
    }
    const addedKeys = new Set(added.map((r) => comboKey(r.values)));
    onChange({ ...value, rows: [...keep, ...added], removed: reshape ? [] : value.removed.filter((k) => !addedKeys.has(k)) });
    setChecked({});
    setMsg(
      `옵션 ${added.length.toLocaleString()}줄을 맨 아래에 추가했습니다. 새 줄은 재고 0 (품절) 이니 재고를 입력하세요.` +
        (skipped ? ` 지운 조합 ${skipped.toLocaleString()}개는 넣지 않았습니다.` : ""),
    );
  }

  if (!useOptions) {
    const r = value.rows[0];
    return (
      <div className="space-y-3">
        <UseToggle on={false} onChange={toggle} label="옵션 사용 (색상·크기 등)" />
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="grid gap-1.5 text-[13px] font-semibold text-ink">
            <span>재고 (창고){r.trackStock && r.available != null ? ` · 가용 ${r.available}` : ""}</span>
            <StockInput r={r} label="재고" onChange={(patch) => setRow(r.key, patch)} />
          </div>
          <Field label="재고 통보수량">
            <NumInput label="재고 통보수량" value={r.notifyQty} onChange={(v) => setRow(r.key, { notifyQty: v })} />
          </Field>
          <Field label="SKU (선택)">
            <input aria-label="SKU" value={r.sku} onChange={(e) => setRow(r.key, { sku: e.target.value })} maxLength={60} className={adminInput} />
          </Field>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <UseToggle on onChange={toggle} label="옵션 사용 (색상·크기 등)" />
      <LinesEditor
        lines={value.lines}
        onChange={setLines}
        max={MAX_OPTION_LEVELS}
        namePlaceholder={(i) => (i === 0 ? "예: 색상" : i === 1 ? "예: 크기" : "옵션명")}
        itemsPlaceholder={(i) => (i === 0 ? "예: 화이트" : i === 1 ? "예: 대" : "항목")}
        label={(i) => `옵션${i + 1}`}
        addLabel="+ 옵션 단계 추가"
        picked={checked}
        onPick={(key, items) => setChecked((c) => ({ ...c, [key]: items }))}
      />
      <div className="space-y-1.5 rounded-lg border border-line bg-[#fafafb] p-3">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => addRows("picked")} className={anyChecked ? adminBtn.primary : adminBtn.outline}>
            선택한 옵션 품목추가
          </button>
          <button type="button" onClick={() => addRows("all")} className={reshape || isBase ? adminBtn.primary : adminBtn.outline}>
            모든 옵션 품목추가
          </button>
          {reshape && <span className="text-[12px] font-semibold text-[#b25e00]">옵션 단계가 바뀌었습니다. [모든 옵션 품목추가] 로 옵션 줄을 새로 만들어 주세요.</span>}
        </div>
        <p className="text-[12px] text-sub">
          항목을 체크하고 [선택한 옵션 품목추가] 를 누르면 그 항목의 조합만 맨 아래에 추가됩니다. 체크하지 않은 옵션 단은 모든 항목으로 조합합니다. 이미 있는 줄은 값과 순서를 그대로
          둡니다.
        </p>
        {unused.length > 0 && <p className="text-[12px] text-[#b25e00]">옵션 줄이 없는 항목: {unused.join(", ")}</p>}
        {msg && <p className="text-[12px] font-semibold text-ink">{msg}</p>}
      </div>

      {value.rows.length > 0 && (
        <>
          <BulkApply
            fields={[
              ["priceDelta", "추가금액", true],
              ["stock", "재고", false],
            ]}
            onApply={(patch) => onChange({ ...value, rows: value.rows.map((r) => ({ ...r, ...patch })) })}
          />
          <RowsTable
            head={["옵션", "추가금액", "재고 (창고)", "노출"]}
            rows={value.rows}
            onDelete={removeRows}
            rowLabel={(r) => r.values.join(" / ")}
            render={(r, i) => (
              <>
                <td className="py-1 pr-2 text-ink">
                  {r.values.join(" / ")}
                  {r.fresh && <span className="ml-1.5 rounded bg-[#ffe58f] px-1 py-0.5 text-[11px] font-bold text-[#7a5b00]">새 품목</span>}
                  {toInt(r.priceDelta) !== 0 && price > 0 && (
                    <span className="block text-[11px] text-sub">판매가 {won(variantUnitPrice("option", price, sellingPrice, toInt(r.priceDelta)))}</span>
                  )}
                </td>
                <td className="w-[200px] py-1 pr-2">
                  <SignedInput label={`추가금액 ${i + 1}`} value={r.priceDelta} onChange={(v) => setRow(r.key, { priceDelta: v })} />
                </td>
                <StockCell r={r} label={`재고 ${i + 1}`} onChange={(patch) => setRow(r.key, patch)} />
                <ShowCell on={r.active} label={`노출 ${i + 1}`} onChange={(v) => setRow(r.key, { active: v })} />
              </>
            )}
          />
        </>
      )}
    </div>
  );
}

// ---- 추가옵션 ----

const supplyKey = (subject: string, item: string) => `${subject}${SEP}${item}`;

/**
 * removedSupplies: 예전에 지운 추가옵션 [추가옵션명, 항목] (수정 화면). [모든 추가옵션 품목추가] 가 되살리지 않게.
 * 미노출로만 둔 줄은 미노출 줄로 다시 나온다.
 */
export function initSupplyState(supplies: InitialSupply[], removedSupplies: string[][] = []): SupplyState {
  const subjects = unique(supplies.map((s) => s.subject));
  const lines = subjects.map((name) => ({ key: nextKey(), name, items: unique(supplies.filter((s) => s.subject === name).map((s) => s.item)).join(", ") }));
  const rows = supplies.map((s) => ({
      key: nextKey(),
      subject: s.subject,
      item: s.item,
      price: String(s.price),
      stock: String(s.stock),
      baseStock: s.stock,
      available: s.available,
      notifyQty: String(s.notifyQty),
      trackStock: s.trackStock ?? true,
      active: s.active,
      sku: s.sku ?? "",
    }));
  const have = new Set(rows.map((r) => supplyKey(r.subject, r.item)));
  const removed = unique(removedSupplies.filter((v) => v.length === 2).map(([subject, item]) => supplyKey(subject, item))).filter((k) => !have.has(k));
  return { lines, rows, removed };
}

/** 추가옵션명·항목 입력이 올바른지. 틀리면 알릴 문구 */
function supplyLinesError(lines: Line[]): string | null {
  const filled = filledLines(lines);
  const names = filled.map((l) => l.name.trim());
  if (new Set(names).size !== names.length) return "추가옵션명이 중복되었습니다.";
  if (filled.some((l) => splitItems(l.items).some((v) => v.length > 40 || /["'<>]/.test(v)))) return "항목은 40자까지, 따옴표·<> 없이 입력하세요.";
  return null;
}

/** 줄의 추가옵션명·항목이 위 입력 칸에 있는지 */
const supplyListed = (lines: Line[], r: SupplyRow) => lines.some((l) => l.name.trim() === r.subject && splitItems(l.items).includes(r.item));

export function supplyPayload(s: SupplyState): Record<string, unknown>[] | string {
  const bad = supplyLinesError(s.lines);
  if (bad) return bad;
  const filled = filledLines(s.lines);
  const orphan = s.rows.find((r) => !supplyListed(filled, r));
  if (orphan) {
    return orphan.subject
      ? `추가옵션명·항목에 없는 줄이 있습니다 (${orphan.subject}: ${orphan.item}). 그 줄을 삭제하거나 이름·항목을 다시 넣어 주세요.`
      : "추가옵션명을 입력하세요.";
  }
  return s.rows.map((r) => ({
    subject: r.subject,
    item: r.item,
    price: toInt(r.price),
    stock: toInt(r.stock),
    baseStock: r.baseStock,
    notifyQty: toInt(r.notifyQty),
    trackStock: r.trackStock,
    active: r.active,
    sku: r.sku.trim(),
  }));
}

export function SupplyEditor({ value, onChange }: { value: SupplyState; onChange: (s: SupplyState) => void }) {
  const [msg, setMsg] = useState<string | null>(null);
  /** 품목추가할 항목 체크 (추가옵션 줄 key → 항목) */
  const [checked, setChecked] = useState<Record<number, string[]>>({});
  const setRow = (key: number, patch: Partial<SupplyRow>) => onChange({ ...value, rows: value.rows.map((r) => (r.key === key ? { ...r, ...patch } : r)) });
  const filled = filledLines(value.lines);
  const anyChecked = filled.some((l) => (checked[l.key] ?? []).some((x) => splitItems(l.items).includes(x)));
  // 줄이 하나도 없는 항목 (품목추가를 아직 안 한 항목)
  const unused = filled.flatMap((l) =>
    splitItems(l.items)
      .filter((it) => !value.rows.some((r) => r.subject === l.name.trim() && r.item === it))
      .map((it) => `${l.name.trim()}: ${it}`),
  );

  /**
   * 추가옵션명을 고치면 그 이름의 줄도 따라 바꾼다.
   * 항목·추가옵션을 빼서 쓸 곳이 없어지는 줄은 물어본 뒤 함께 지운다.
   */
  function setLines(lines: Line[]) {
    setMsg(null);
    let rows = value.rows;
    let removed = value.removed;
    for (const l of lines) {
      const old = value.lines.find((o) => o.key === l.key);
      if (!old) continue;
      const from = old.name.trim();
      const to = l.name.trim();
      // 같은 이름의 다른 줄이 있으면 어느 줄을 고친 것인지 몰라서 따라 바꾸지 않는다
      if (from !== to && !value.lines.some((o) => o.key !== l.key && o.name.trim() === from)) {
        // 이름이 바뀐 줄은 저장할 때 다른 DB 행이 된다. 처음 연 행의 재고(baseStock)와 견주지 않고 화면에 적은 재고를 그대로 쓰게 한다
        rows = rows.map((r) => (r.subject === from ? { ...r, subject: to, baseStock: undefined } : r));
        // 지운 추가옵션도 새 이름으로 따라가야 [모든 추가옵션 품목추가] 가 되살리지 않는다
        removed = removed.map((k) => (k.startsWith(`${from}${SEP}`) ? supplyKey(to, k.slice(from.length + SEP.length)) : k));
      }
    }
    const orphans = rows.filter((r) => !supplyListed(lines, r));
    if (orphans.length) {
      if (!window.confirm(`이 항목을 쓰는 추가옵션 줄 ${orphans.length.toLocaleString()}개도 함께 삭제됩니다. 계속할까요? (상품을 저장해야 반영됩니다)`)) return;
      const gone = orphans.map((r) => supplyKey(r.subject, r.item));
      onChange({ lines, rows: rows.filter((r) => !orphans.includes(r)), removed: unique([...removed, ...gone]) });
      return;
    }
    onChange({ lines, rows, removed: unique(removed) });
  }

  /** 고른 추가옵션 줄만 뺀다. 항목은 남겨 두어 나중에 다시 품목추가할 수 있다 */
  function removeRows(keys: number[]) {
    setMsg(null);
    const gone = value.rows.filter((r) => keys.includes(r.key));
    const removed = unique([...value.removed, ...gone.map((r) => supplyKey(r.subject, r.item))]);
    onChange({ ...value, rows: value.rows.filter((r) => !keys.includes(r.key)), removed });
    setMsg(`추가옵션 ${gone.length.toLocaleString()}줄을 삭제했습니다. 상품을 저장하면 반영됩니다.`);
  }

  /**
   * 품목추가. 이미 있는 줄은 그대로 두고 없는 줄만 맨 아래에 붙인다.
   * picked: 체크한 항목만 (지운 추가옵션도 체크해서 넣으면 되살린다). all: 빠진 항목 전부, 지운 추가옵션은 빼고.
   */
  function addRows(mode: "picked" | "all") {
    setMsg(null);
    const bad = supplyLinesError(value.lines);
    if (bad) return setMsg(bad);
    if (!filled.length) return setMsg("추가옵션명과 항목을 입력하세요.");
    if (mode === "picked" && !anyChecked) return setMsg("추가할 항목을 체크하세요.");
    const pick = (l: Line) => (mode === "all" ? splitItems(l.items) : (checked[l.key] ?? []).filter((x) => splitItems(l.items).includes(x)));
    const have = new Set(value.rows.map((r) => supplyKey(r.subject, r.item)));
    const skip = new Set(mode === "all" ? value.removed : []);
    let skipped = 0;
    const added: SupplyRow[] = filled
      .flatMap((l) => pick(l).map((item) => ({ subject: l.name.trim(), item })))
      .filter(({ subject, item }) => {
        const k = supplyKey(subject, item);
        if (have.has(k)) return false;
        if (skip.has(k)) {
          skipped += 1;
          return false;
        }
        return true;
      })
      .map(({ subject, item }) => ({ key: nextKey(), subject, item, price: "0", ...newRowDefaults(), fresh: true }));
    if (value.rows.length + added.length > 300) return setMsg("추가옵션은 300줄까지 만들 수 있습니다.");
    if (!added.length) {
      return setMsg(
        skipped
          ? `추가할 새 줄이 없습니다. 지운 추가옵션 ${skipped.toLocaleString()}개는 넣지 않았습니다. 다시 넣으려면 항목을 체크하고 [선택한 추가옵션 품목추가] 를 누르세요.`
          : "추가할 새 줄이 없습니다. 이미 모두 있습니다.",
      );
    }
    const addedKeys = new Set(added.map((r) => supplyKey(r.subject, r.item)));
    onChange({ ...value, rows: [...value.rows, ...added], removed: value.removed.filter((k) => !addedKeys.has(k)) });
    setChecked({});
    setMsg(
      `추가옵션 ${added.length.toLocaleString()}줄을 맨 아래에 추가했습니다. 새 줄은 가격 0원 · 재고 0 (품절) 이니 가격과 재고를 입력하세요.` +
        (skipped ? ` 지운 추가옵션 ${skipped.toLocaleString()}개는 넣지 않았습니다.` : ""),
    );
  }

  return (
    <div className="space-y-4">
      {value.lines.length === 0 ? (
        <button type="button" onClick={() => onChange({ ...value, lines: [{ key: nextKey(), name: "", items: "" }] })} className={adminBtn.outline}>
          + 추가옵션 만들기
        </button>
      ) : (
        <LinesEditor
          lines={value.lines}
          onChange={setLines}
          max={10}
          namePlaceholder={() => "예: 더스트백"}
          itemsPlaceholder={() => "예: 추가"}
          label={(i) => `추가옵션${i + 1}`}
          addLabel="+ 추가옵션 추가"
          allowEmpty
          picked={checked}
          onPick={(key, items) => setChecked((c) => ({ ...c, [key]: items }))}
        />
      )}
      {(value.lines.length > 0 || value.rows.length > 0) && (
        <div className="space-y-1.5 rounded-lg border border-line bg-[#fafafb] p-3">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => addRows("picked")} className={anyChecked ? adminBtn.primary : adminBtn.outline}>
              선택한 추가옵션 품목추가
            </button>
            <button type="button" onClick={() => addRows("all")} className={!value.rows.length && filled.length ? adminBtn.primary : adminBtn.outline}>
              모든 추가옵션 품목추가
            </button>
          </div>
          <p className="text-[12px] text-sub">
            항목을 체크하고 [선택한 추가옵션 품목추가] 를 누르면 그 항목만 맨 아래에 추가됩니다. 이미 있는 줄은 값과 순서를 그대로 둡니다.
          </p>
          {unused.length > 0 && <p className="text-[12px] text-[#b25e00]">추가옵션 줄이 없는 항목: {unused.join(", ")}</p>}
          {msg && <p className="text-[12px] font-semibold text-ink">{msg}</p>}
        </div>
      )}
      {value.rows.length > 0 && (
        <>
          <BulkApply
            fields={[
              ["price", "가격", false],
              ["stock", "재고", false],
            ]}
            onApply={(patch) => onChange({ ...value, rows: value.rows.map((r) => ({ ...r, ...patch })) })}
          />
          <RowsTable
            head={["추가옵션", "가격", "재고 (창고)", "노출"]}
            rows={value.rows}
            onDelete={removeRows}
            rowLabel={(r) => `${r.subject}: ${r.item}`}
            render={(r, i) => (
              <>
                <td className="py-1 pr-2 text-ink">
                  <span className="text-sub">{r.subject}:</span> {r.item}
                  {r.fresh && <span className="ml-1.5 rounded bg-[#ffe58f] px-1 py-0.5 text-[11px] font-bold text-[#7a5b00]">새 품목</span>}
                </td>
                <td className="w-[200px] py-1 pr-2">
                  <NumInput label={`추가옵션 가격 ${i + 1}`} value={r.price} onChange={(v) => setRow(r.key, { price: v })} />
                </td>
                <StockCell r={r} label={`추가옵션 재고 ${i + 1}`} onChange={(patch) => setRow(r.key, patch)} />
                <ShowCell on={r.active} label={`추가옵션 노출 ${i + 1}`} onChange={(v) => setRow(r.key, { active: v })} />
              </>
            )}
          />
        </>
      )}
    </div>
  );
}

// ---- 공용 조각 ----

function UseToggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex items-center gap-2 text-[13px] font-semibold text-ink">
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

function LinesEditor({
  lines,
  onChange,
  max,
  label,
  namePlaceholder,
  itemsPlaceholder,
  addLabel,
  allowEmpty,
  picked,
  onPick,
}: {
  lines: Line[];
  onChange: (l: Line[]) => void;
  max: number;
  label: (i: number) => string;
  namePlaceholder: (i: number) => string;
  itemsPlaceholder: (i: number) => string;
  addLabel: string;
  allowEmpty?: boolean;
  /** 품목추가할 항목 체크 (선택옵션만). 없으면 체크 칸을 그리지 않는다 */
  picked?: Record<number, string[]>;
  onPick?: (key: number, items: string[]) => void;
}) {
  const set = (key: number, patch: Partial<Line>) => onChange(lines.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  return (
    <div className="space-y-2">
      {lines.map((l, i) => (
        <div key={l.key} className="grid grid-cols-[52px_minmax(0,1fr)_40px] items-start gap-2 sm:grid-cols-[64px_160px_minmax(0,1fr)_40px]">
          <span className="flex h-10 items-center text-[12px] font-semibold text-sub">{label(i)}</span>
          <input
            aria-label={`${label(i)} 이름`}
            value={l.name}
            onChange={(e) => set(l.key, { name: e.target.value })}
            onKeyDown={(e) => {
              // Enter 는 상품 저장이 아니라 항목 칸으로 넘어간다
              if (e.key !== "Enter") return;
              e.preventDefault();
              const next = e.currentTarget.parentElement?.querySelector<HTMLInputElement>("[data-items-input]");
              // 한글 조합 중이면 조합이 끝난 뒤에 옮긴다
              if (e.nativeEvent.isComposing) setTimeout(() => next?.focus());
              else next?.focus();
            }}
            maxLength={40}
            placeholder={namePlaceholder(i)}
            className={adminInput}
          />
          <div className="order-last col-span-3 min-w-0 sm:order-none sm:col-span-1">
            <ItemsInput
              label={`${label(i)} 항목`}
              value={l.items}
              onChange={(items) => set(l.key, { items })}
              placeholder={itemsPlaceholder(i)}
              picked={picked?.[l.key] ?? []}
              onPick={onPick && ((items) => onPick(l.key, items))}
            />
          </div>
          <button
            type="button"
            disabled={!allowEmpty && lines.length === 1}
            onClick={() => onChange(lines.filter((x) => x.key !== l.key))}
            aria-label={`${label(i)} 삭제`}
            className="h-10 w-10 rounded-lg text-[18px] text-sub hover:bg-[#f4f4f5] disabled:opacity-30"
          >
            ×
          </button>
        </div>
      ))}
      <p className="text-[12px] text-sub">항목은 하나씩 적고 Enter 를 누르면 추가됩니다. 쉼표(,)로 여러 개를 한 번에 넣을 수도 있습니다.</p>
      {lines.length < max && (
        <button type="button" onClick={() => onChange([...lines, { key: nextKey(), name: "", items: "" }])} className="text-[12px] font-semibold text-sub hover:text-ink">
          {addLabel}
        </button>
      )}
    </div>
  );
}

/**
 * 옵션 항목 입력: 적고 Enter(또는 쉼표)를 누르면 항목이 하나씩 쌓인다. 값은 예전처럼 "화이트, 아이보리" 글자로 주고받는다.
 * 한글은 조합 중에 Enter 가 먼저 오기도 해서, 그때는 조합이 끝난 뒤에 넣는다 (마지막 글자가 한 번 더 들어가는 것을 막음).
 */
function ItemsInput({
  label,
  value,
  onChange,
  placeholder,
  picked = [],
  onPick,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  /** 체크한 항목 (품목추가용). onPick 이 있을 때만 체크 칸을 그린다 */
  picked?: string[];
  onPick?: (items: string[]) => void;
}) {
  const [draft, setDraft] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const waiting = useRef(false);
  const items = splitItems(value);

  /** 글자를 항목으로 넣는다 (쉼표가 있으면 여러 개). 남길 글자가 있으면 입력 칸에 둔다 */
  function add(text: string, rest = "") {
    const next = unique([...items, ...splitItems(text)]);
    if (next.length !== items.length) onChange(next.join(", "));
    setDraft(rest);
  }

  return (
    <div
      onClick={(e) => e.target === e.currentTarget && input.current?.focus()}
      className="flex min-h-10 w-full cursor-text flex-wrap items-center gap-1.5 rounded-lg border border-line bg-white px-2 py-1.5 transition-colors focus-within:border-ink"
    >
      {onPick && items.length > 1 && (
        <label className="mr-1 inline-flex h-7 cursor-pointer items-center gap-1 text-[12px] font-semibold text-sub">
          <input
            type="checkbox"
            aria-label={`${label} 전체 체크`}
            checked={items.every((x) => picked.includes(x))}
            onChange={(e) => onPick(e.target.checked ? items : [])}
          />
          전체
        </label>
      )}
      {items.map((it) => (
        <span
          key={it}
          className={`inline-flex h-7 items-center gap-0.5 rounded-md pl-2 pr-0.5 text-[12px] font-semibold ${
            picked.includes(it) ? "bg-[#ece9ff] text-brand" : "bg-[#f1f1f4] text-ink"
          }`}
        >
          {onPick ? (
            <label className="inline-flex cursor-pointer items-center gap-1">
              <input
                type="checkbox"
                aria-label={`${label} ${it} 체크`}
                checked={picked.includes(it)}
                onChange={(e) => onPick(e.target.checked ? unique([...picked, it]) : picked.filter((x) => x !== it))}
                className="h-3.5 w-3.5"
              />
              {it}
            </label>
          ) : (
            it
          )}
          <button
            type="button"
            aria-label={`${it} 삭제`}
            onClick={() => onChange(items.filter((x) => x !== it).join(", "))}
            className="flex h-6 w-5 items-center justify-center rounded text-[14px] font-normal text-sub hover:text-[#d93036]"
          >
            ×
          </button>
        </span>
      ))}
      <input
        ref={input}
        data-items-input
        aria-label={label}
        value={draft}
        onChange={(e) => {
          const v = e.target.value;
          const cut = v.lastIndexOf(",");
          if (cut < 0) setDraft(v);
          else add(v.slice(0, cut), v.slice(cut + 1).trimStart());
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault(); // 상품 저장으로 넘어가지 않게
            if (e.nativeEvent.isComposing) waiting.current = true;
            else add(e.currentTarget.value);
          } else if (e.key === "Backspace" && !draft && items.length) {
            onChange(items.slice(0, -1).join(", "));
          }
        }}
        onCompositionEnd={() => {
          if (!waiting.current) return;
          waiting.current = false;
          setTimeout(() => input.current && add(input.current.value));
        }}
        onBlur={() => {
          waiting.current = false;
          if (draft.trim()) add(draft);
        }}
        maxLength={200}
        placeholder={items.length ? "항목 입력 후 Enter" : `${placeholder} 입력 후 Enter`}
        className="h-7 min-w-[140px] flex-1 bg-transparent px-1 text-[13px] text-ink outline-none placeholder:text-[#aaa]"
      />
    </div>
  );
}

type BulkKey = "priceDelta" | "price" | "stock";

/** 값을 넣은 칸만 모든 줄에 넣는다 ('일괄적용') */
function BulkApply({ fields, onApply }: { fields: [BulkKey, string, boolean][]; onApply: (patch: Record<string, string | boolean>) => void }) {
  const [vals, setVals] = useState<Record<string, string>>({});
  const [track, setTrack] = useState<"" | "on" | "off">("");
  const [show, setShow] = useState<"" | "on" | "off">("");
  const setVal = (k: string, v: string) => setVals((cur) => ({ ...cur, [k]: v }));
  return (
    <div className="flex flex-wrap items-end gap-2 rounded-lg bg-[#f8f8fa] p-3 text-[12px]">
      <span className="self-center font-semibold text-ink">일괄 적용</span>
      {fields.map(([k, label, signed]) => (
        <div key={k} className="grid gap-1 text-sub">
          {label}
          {signed ? (
            <SignedInput label={`일괄 ${label}`} value={vals[k] ?? ""} onChange={(v) => setVal(k, v)} placeholder="그대로" small />
          ) : (
            <input
              aria-label={`일괄 ${label}`}
              value={vals[k] ?? ""}
              onChange={(e) => setVal(k, e.target.value.replace(/\D/g, ""))}
              inputMode="numeric"
              placeholder="그대로"
              className={`${adminInput} h-9 max-w-24`}
            />
          )}
        </div>
      ))}
      <label className="grid gap-1 text-sub">
        재고 사용
        <select aria-label="일괄 재고 사용" value={track} onChange={(e) => setTrack(e.target.value as typeof track)} className={`${adminInput} h-9 max-w-24`}>
          <option value="">그대로</option>
          <option value="on">사용</option>
          <option value="off">사용안함</option>
        </select>
      </label>
      <label className="grid gap-1 text-sub">
        노출
        <select aria-label="일괄 노출" value={show} onChange={(e) => setShow(e.target.value as typeof show)} className={`${adminInput} h-9 max-w-24`}>
          <option value="">그대로</option>
          <option value="on">노출</option>
          <option value="off">미노출</option>
        </select>
      </label>
      <button
        type="button"
        onClick={() => {
          const patch: Record<string, string | boolean> = {};
          for (const [k] of fields) if (/\d/.test(vals[k] ?? "")) patch[k] = vals[k];
          if (track) patch.trackStock = track === "on";
          if (show) patch.active = show === "on";
          if (!Object.keys(patch).length) return;
          onApply(patch);
          setVals({});
          setTrack("");
          setShow("");
        }}
        className={`${adminBtn.small} h-9`}
      >
        모든 줄에 적용
      </button>
    </div>
  );
}

function RowsTable<R extends { key: number; active: boolean; fresh?: boolean }>({
  head,
  rows,
  render,
  onDelete,
  rowLabel,
}: {
  head: string[];
  rows: R[];
  render: (r: R, i: number) => React.ReactNode;
  /** 줄 삭제 (체크한 줄 또는 그 줄 하나) */
  onDelete: (keys: number[]) => void;
  rowLabel: (r: R) => string;
}) {
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const hidden = rows.filter((r) => !r.active).length;
  // 다시 생성하거나 지운 줄은 고른 목록에서 뺀다
  const live = new Set([...picked].filter((k) => rows.some((r) => r.key === k)));
  const toggle = (key: number, on: boolean) =>
    setPicked(() => {
      const n = new Set(live);
      if (on) n.add(key);
      else n.delete(key);
      return n;
    });
  const remove = (keys: number[]) => {
    onDelete(keys);
    setPicked(new Set());
  };
  return (
    <div className="max-h-[520px] overflow-auto rounded-lg border border-line">
      <table className="w-full min-w-[760px] text-[13px]">
        <thead className="sticky top-0 z-10 bg-white text-left text-[12px] text-sub shadow-[0_1px_0_#eee]">
          <tr>
            <th className="w-8 px-2 py-2">
              <input
                type="checkbox"
                aria-label="모든 줄 선택"
                checked={rows.length > 0 && live.size === rows.length}
                onChange={(e) => setPicked(e.target.checked ? new Set(rows.map((r) => r.key)) : new Set())}
              />
            </th>
            {head.map((h) => (
              <th key={h} className="px-2 py-2 font-semibold">
                {h}
              </th>
            ))}
            <th className="w-12 px-2 py-2 font-semibold">삭제</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr
              key={r.key}
              className={`[&>td:nth-child(2)]:pl-2 ${r.active ? (r.fresh ? "bg-[#fffbe6]" : "") : "bg-[#fafafa] [&>td:nth-child(2)]:text-[#aaa] [&>td:nth-child(2)]:line-through"}`}
            >
              <td className="px-2 py-1">
                <input type="checkbox" aria-label={`${rowLabel(r)} 선택`} checked={live.has(r.key)} onChange={(e) => toggle(r.key, e.target.checked)} />
              </td>
              {render(r, i)}
              <td className="px-2 py-1">
                <button
                  type="button"
                  onClick={() => remove([r.key])}
                  aria-label={`${rowLabel(r)} 삭제`}
                  className="h-8 w-8 rounded-md text-[16px] text-sub hover:bg-[#fff0f0] hover:text-[#d93036]"
                >
                  ×
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex flex-wrap items-center gap-2 border-t border-line px-3 py-2 text-[12px] text-sub">
        <span>
          {rows.length.toLocaleString()}줄{hidden ? ` · 미노출 ${hidden.toLocaleString()}줄` : ""}
        </span>
        {live.size > 0 && (
          <button
            type="button"
            onClick={() => window.confirm(`고른 ${live.size.toLocaleString()}줄을 삭제할까요? 상품을 저장해야 반영됩니다.`) && remove([...live])}
            className="rounded-md border border-[#f3c4c6] bg-white px-2.5 py-1 font-semibold text-[#d93036] hover:bg-[#fff5f5]"
          >
            선택 삭제 ({live.size.toLocaleString()})
          </button>
        )}
        <span className="ml-auto">삭제한 줄은 상품을 저장해야 반영됩니다. 잠시 숨기려면 &lsquo;미노출&rsquo; 을 쓰세요.</span>
      </div>
    </div>
  );
}

type StockPatch = { stock?: string; trackStock?: boolean };

/** 재고 사용/사용안함 + 재고 수량. 사용안함이면 수량 칸 대신 '제한 없음' */
function StockInput({ r, label, onChange }: { r: { stock: string; trackStock: boolean }; label: string; onChange: (p: StockPatch) => void }) {
  return (
    <span className="flex items-center gap-1.5">
      <Seg
        label={`${label} 사용`}
        value={r.trackStock}
        onChange={(v) => onChange({ trackStock: v })}
        options={[
          [true, "사용"],
          [false, "사용안함"],
        ]}
      />
      {r.trackStock ? (
        <NumInput label={label} value={r.stock} onChange={(v) => onChange({ stock: v })} danger={r.stock === "0"} />
      ) : (
        <span className="flex h-10 w-full min-w-[72px] items-center rounded-lg border border-dashed border-line bg-[#f8f8fa] px-3 text-[12px] font-normal text-sub">제한 없음</span>
      )}
    </span>
  );
}

function StockCell({ r, label, onChange }: { r: { stock: string; trackStock: boolean; available?: number }; label: string; onChange: (p: StockPatch) => void }) {
  return (
    <td className="w-[250px] py-1 pr-2">
      <StockInput r={r} label={label} onChange={onChange} />
      {r.trackStock && r.available != null && <span className="block text-right text-[11px] text-sub">가용 {r.available}</span>}
    </td>
  );
}

function ShowCell({ on, label, onChange }: { on: boolean; label: string; onChange: (v: boolean) => void }) {
  return (
    <td className="w-[130px] py-1 pr-2">
      <Seg
        label={label}
        value={on}
        onChange={onChange}
        options={[
          [true, "노출"],
          [false, "미노출"],
        ]}
      />
    </td>
  );
}

/** 둘 중 하나를 고르는 버튼 묶음. 고른 쪽이 채워진다 (첫 번째가 '켜짐' 쪽) */
export function Seg<T extends boolean | string>({
  label,
  value,
  onChange,
  options,
  small,
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: [T, string][];
  small?: boolean;
}) {
  return (
    <span role="group" aria-label={label} className={`inline-flex shrink-0 overflow-hidden rounded-lg border border-line bg-white text-[12px] font-semibold ${small ? "h-9" : "h-10"}`}>
      {options.map(([v, text], i) => (
        <button
          key={text}
          type="button"
          aria-pressed={value === v}
          onClick={() => value !== v && onChange(v)}
          className={`h-full whitespace-nowrap px-2.5 transition-colors ${value === v ? (i === 0 ? "bg-ink text-white" : "bg-[#8b8b93] text-white") : "text-sub hover:bg-[#f4f4f5] hover:text-ink"}`}
        >
          {text}
        </button>
      ))}
    </span>
  );
}

/** 추가금액: + / − 를 고르고 금액을 적는다. 값은 "-3000" 같은 글자. 금액 칸에 − 나 + 를 쳐도 부호가 바뀐다 */
function SignedInput({ label, value, onChange, placeholder, small }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; small?: boolean }) {
  const minus = value.startsWith("-");
  const digits = value.replace(/\D/g, "");
  const join = (neg: boolean, d: string) => `${neg ? "-" : ""}${d}`;
  return (
    <span className="flex items-center gap-1.5">
      <Seg<string>
        label={`${label} 부호`}
        value={minus ? "-" : "+"}
        onChange={(v) => onChange(join(v === "-", digits))}
        small={small}
        options={[
          ["+", "+"],
          ["-", "−"],
        ]}
      />
      <input
        aria-label={label}
        value={digits}
        onChange={(e) => {
          const raw = e.target.value.trim();
          onChange(join(raw.startsWith("-") ? true : raw.startsWith("+") ? false : minus, raw.replace(/\D/g, "")));
        }}
        inputMode="numeric"
        placeholder={placeholder}
        className={`${adminInput} ${small ? "h-9 max-w-24" : ""} ${minus && digits && digits !== "0" ? "text-[#d93036]" : ""}`}
      />
    </span>
  );
}

function NumInput({ label, value, onChange, danger }: { label: string; value: string; onChange: (v: string) => void; danger?: boolean }) {
  return (
    <input
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))}
      inputMode="numeric"
      className={`${adminInput} ${danger ? "border-[#f3c4c6] text-[#d93036]" : ""}`}
    />
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="grid gap-1.5 text-[13px] font-semibold text-ink">
      {label}
      {children}
    </label>
  );
}
