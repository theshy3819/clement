"use client";

// 고객 화면 상품 목록(분류 · 검색 · 브랜드)의 정렬·필터 줄. 상태는 주소의 쿼리 값이다 (lib/product-list.ts).
// 넓은 화면은 목록 위에 필터 칸이 한 줄로 펼쳐져 있고, 좁은 화면(휴대폰)은 [필터] 버튼으로 아래에서 올라오는 창을 연다.
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { won } from "@/lib/format";
import { activeFilterCount, clearFilters, listStateHref, parsePrice, STORE_SORTS, type ProductListState, type StoreSort } from "@/lib/product-list";

type BadgeOption = { id: string; text: string };

type Props = {
  /** 지금 주소의 정렬·필터 (서버가 읽어 넘긴다) */
  state: ProductListState;
  /** 조건에 맞는 전체 상품 수 */
  total: number;
  /** 고를 수 있는 배지 (쇼핑몰 설정의 배지 목록). 비어 있으면 배지 필터를 숨긴다 */
  badges: BadgeOption[];
  /** 정렬·필터를 바꿔도 남길 주소 값 (검색어 q 등) */
  keep?: Record<string, string>;
  /** 건수 앞에 붙일 말 (예: ‘머그’ 검색 결과). 없으면 '총' */
  lead?: ReactNode;
  /** 목록과 쪽 번호. 정렬·필터를 바꾸는 동안 흐리게 보인다 */
  children: ReactNode;
};

type Draft = { min: string; max: string; inStock: boolean; badge: string };

const draftOf = (s: ProductListState): Draft => ({
  min: s.priceMin === null ? "" : String(s.priceMin),
  max: s.priceMax === null ? "" : String(s.priceMax),
  inStock: s.inStock,
  badge: s.badge,
});

const digits = (v: string) => v.replace(/\D/g, "").slice(0, 9);

/** 가격 범위를 한 줄로: 1만원 이상 · 5만원 이하 · 1만원 ~ 5만원 */
const priceText = (min: number | null, max: number | null) => (min !== null && max !== null ? `${won(min)} ~ ${won(max)}` : min !== null ? `${won(min)} 이상` : max !== null ? `${won(max)} 이하` : "");

const chip = "inline-flex min-h-9 items-center border px-3 text-[13px] font-semibold transition-colors";
const chipOn = "border-ink bg-ink text-white";
const chipOff = "border-line text-sub hover:border-ink hover:text-ink";

export function ProductListControls({ state, total, badges, keep = {}, lead, children }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const sheet = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const count = activeFilterCount(state);

  const go = (next: ProductListState) => startTransition(() => router.push(listStateHref(pathname, next, keep), { scroll: false }));
  const hrefOf = (next: ProductListState) => listStateHref(pathname, next, keep);

  // 창은 <dialog> 의 showModal() 로 연다: 포커스가 창 안에 갇히고 Esc 로 닫힌다
  useEffect(() => {
    const d = sheet.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  const close = () => {
    setOpen(false);
    opener.current?.focus();
  };

  function apply(d: Draft) {
    let priceMin = parsePrice(d.min);
    let priceMax = parsePrice(d.max);
    if (priceMin === 0) priceMin = null;
    if (priceMin !== null && priceMax !== null && priceMin > priceMax) [priceMin, priceMax] = [priceMax, priceMin];
    setOpen(false);
    // 필터를 바꾸면 1쪽부터
    go({ ...state, priceMin, priceMax, inStock: d.inStock, badge: d.badge, page: 1 });
  }

  const badgeText = badges.find((b) => b.id === state.badge)?.text ?? state.badge;

  return (
    <>
      <div className="mb-4 border-b border-line pb-3">
        <div className="flex items-center justify-between gap-3">
          <p className="min-w-0 text-[13px] text-sub" aria-live="polite">
            {lead ?? "총"} <b className="text-ink">{total.toLocaleString()}</b>개
          </p>
          <div className="flex shrink-0 items-center gap-3">
            <button
              ref={opener}
              type="button"
              onClick={() => setOpen(true)}
              aria-haspopup="dialog"
              className="inline-flex min-h-9 items-center gap-1 border border-line px-3 text-[13px] font-semibold text-ink lg:hidden"
            >
              필터
              {count > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-ink px-1 text-[11px] text-white">{count}</span>}
            </button>
            <select
              aria-label="정렬"
              value={state.sort}
              onChange={(e) => go({ ...state, sort: e.target.value as StoreSort, page: 1 })}
              className="min-h-9 bg-transparent text-[13px] font-semibold text-ink outline-none"
            >
              {STORE_SORTS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* 넓은 화면: 필터 칸을 펼쳐 둔다 */}
        <div className="mt-3 hidden lg:block">
          <FilterFields key={JSON.stringify(draftOf(state))} initial={draftOf(state)} badges={badges} onApply={apply} layout="bar" />
        </div>

        {count > 0 && (
          <ul aria-label="적용한 필터" className="mt-3 flex flex-wrap items-center gap-2">
            {(state.priceMin !== null || state.priceMax !== null) && (
              <li>
                <FilterTag label={priceText(state.priceMin, state.priceMax)} href={hrefOf({ ...state, priceMin: null, priceMax: null, page: 1 })} />
              </li>
            )}
            {state.inStock && (
              <li>
                <FilterTag label="품절 제외" href={hrefOf({ ...state, inStock: false, page: 1 })} />
              </li>
            )}
            {state.badge && (
              <li>
                <FilterTag label={badgeText} href={hrefOf({ ...state, badge: "", page: 1 })} />
              </li>
            )}
            <li>
              <Link href={hrefOf(clearFilters(state))} scroll={false} className="text-[12px] text-sub underline underline-offset-2 hover:text-ink">
                필터 초기화
              </Link>
            </li>
          </ul>
        )}
      </div>

      <div aria-busy={pending} className={`transition-opacity ${pending ? "pointer-events-none opacity-50" : ""}`}>
        {children}
      </div>

      {/* 좁은 화면: 아래에서 올라오는 필터 창 */}
      <dialog
        ref={sheet}
        aria-label="필터"
        onCancel={(e) => {
          e.preventDefault();
          close();
        }}
        onClick={(e) => {
          if (e.target === sheet.current) close();
        }}
        className="fixed inset-x-0 bottom-0 top-auto m-0 max-h-[85dvh] w-full max-w-none overflow-hidden rounded-t-2xl bg-white p-0 text-ink backdrop:bg-black/45"
      >
        {open && (
          <div className="flex max-h-[85dvh] flex-col">
            <div className="flex items-center justify-between border-b border-line px-5 py-4">
              <h2 className="text-[16px] font-bold">필터</h2>
              <button type="button" onClick={close} aria-label="필터 닫기" className="-mr-2 grid h-11 w-11 place-items-center text-[22px] text-sub">
                <span aria-hidden>×</span>
              </button>
            </div>
            <FilterFields initial={draftOf(state)} badges={badges} onApply={apply} layout="sheet" />
          </div>
        )}
      </dialog>
    </>
  );
}

/** 적용한 필터 하나 (누르면 그 필터만 푼다) */
function FilterTag({ label, href }: { label: string; href: string }) {
  return (
    <Link href={href} scroll={false} aria-label={`${label} 필터 해제`} className="inline-flex min-h-8 items-center gap-1.5 rounded-full bg-[#f4f4f5] px-3 text-[12px] font-semibold text-ink hover:bg-[#e9e9ec]">
      {label}
      <span aria-hidden className="text-sub">
        ×
      </span>
    </Link>
  );
}

/** 필터 칸 (가격 범위 · 품절 제외 · 배지). bar: 넓은 화면의 한 줄, sheet: 휴대폰 창 안 */
function FilterFields({ initial, badges, onApply, layout }: { initial: Draft; badges: BadgeOption[]; onApply: (d: Draft) => void; layout: "bar" | "sheet" }) {
  const [d, setD] = useState(initial);
  const id = useId();
  const sheetLayout = layout === "sheet";
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onApply(d);
  };
  // 휴대폰에서 입력 칸을 누를 때 화면이 확대되지 않게 16px
  const priceInput = `h-11 w-full min-w-0 border border-line px-3 text-right outline-none focus:border-ink ${sheetLayout ? "text-[16px]" : "h-9 text-[13px]"}`;
  const legend = "mb-2 text-[13px] font-bold text-ink";

  const price = (
    <fieldset className={sheetLayout ? "" : "flex items-center gap-2"}>
      <legend className={sheetLayout ? legend : "sr-only"}>가격</legend>
      {!sheetLayout && (
        <span aria-hidden className="shrink-0 text-[13px] font-bold text-ink">
          가격
        </span>
      )}
      <div className={`flex items-center gap-2 ${sheetLayout ? "" : "w-[250px]"}`}>
        <input id={`${id}-min`} inputMode="numeric" value={d.min} onChange={(e) => setD({ ...d, min: digits(e.target.value) })} placeholder="최소" aria-label="최소 가격 (원)" className={priceInput} />
        <span aria-hidden className="text-sub">
          ~
        </span>
        <input id={`${id}-max`} inputMode="numeric" value={d.max} onChange={(e) => setD({ ...d, max: digits(e.target.value) })} placeholder="최대" aria-label="최대 가격 (원)" className={priceInput} />
        <span aria-hidden className="shrink-0 text-[13px] text-sub">
          원
        </span>
      </div>
    </fieldset>
  );

  const stock = (
    <label className={`flex cursor-pointer items-center gap-2 text-ink ${sheetLayout ? "min-h-11 text-[15px]" : "text-[13px]"}`}>
      <input type="checkbox" checked={d.inStock} onChange={(e) => setD({ ...d, inStock: e.target.checked })} className="h-4 w-4 accent-[var(--color-ink,#111)]" />
      품절 상품 제외
    </label>
  );

  const badge = badges.length > 0 && (
    <fieldset className={sheetLayout ? "" : "flex min-w-0 items-center gap-2"}>
      <legend className={sheetLayout ? legend : "sr-only"}>배지</legend>
      <div className="flex flex-wrap gap-1.5">
        {[{ id: "", text: "전체" }, ...badges].map((b) => (
          <label key={b.id} className={`${chip} cursor-pointer has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 ${d.badge === b.id ? chipOn : chipOff} ${sheetLayout ? "min-h-11" : ""}`}>
            <input type="radio" name={`${id}-badge`} value={b.id} checked={d.badge === b.id} onChange={() => setD({ ...d, badge: b.id })} className="sr-only" />
            {b.text}
          </label>
        ))}
      </div>
    </fieldset>
  );

  if (!sheetLayout) {
    return (
      <form onSubmit={submit} className="flex flex-wrap items-center gap-x-6 gap-y-3">
        {price}
        {stock}
        {badge}
        <button className="ml-auto inline-flex h-9 items-center border border-ink px-4 text-[13px] font-semibold text-ink hover:bg-ink hover:text-white">적용</button>
      </form>
    );
  }
  return (
    <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-5">
        {price}
        {stock}
        {badge}
      </div>
      <div className="flex gap-2 border-t border-line px-5 pb-[max(12px,env(safe-area-inset-bottom))] pt-3">
        <button type="button" onClick={() => onApply({ min: "", max: "", inStock: false, badge: "" })} className="inline-flex h-12 flex-1 items-center justify-center border border-line text-[15px] font-bold text-ink">
          초기화
        </button>
        <button className="inline-flex h-12 flex-[2] items-center justify-center bg-ink text-[15px] font-bold text-white">적용</button>
      </div>
    </form>
  );
}
