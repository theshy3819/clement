"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { detailFilterCount, kstDateAgo, SEARCH_FIELDS, type ProductFilter } from "@/lib/admin-product-filter";
import { productListHref, productListQuery } from "@/lib/admin-product-list";
import type { CategoryNode } from "@/lib/admin-category-nodes";
import { CategoryCascade } from "./CategoryCascade";
import { adminBtn, adminInput } from "./ui";

type Props = {
  /** 지금 주소의 검색 조건 */
  value: ProductFilter;
  /** 지금 정렬 (검색해도 풀리지 않게 들고 간다) */
  sort: string;
  /** 분류 트리 (대분류 → 중분류) */
  categoryTree: CategoryNode[];
  /** 쇼핑몰 설정의 상품 종류 · 배지 목록 */
  kinds: { id: string; label: string }[];
  badges: { id: string; label: string }[];
};

/**
 * 상품 목록 검색. 위 두 줄(검색어 · 분류 · 판매 상태 · 상품유형)은 늘 보이고, 나머지는 [상세 검색]으로 편다.
 * 조건은 모두 주소의 쿼리 값이 된다 (lib/admin-product-filter.ts). 빈 칸은 주소에 넣지 않는다.
 */
export function ProductSearch(props: Props) {
  // 펴고 접은 상태는 검색해도 그대로 둔다. 상세 조건이 걸린 주소로 들어오면 펴서 보여 준다
  const [open, setOpen] = useState(() => detailFilterCount(props.value) > 0);
  // 주소의 조건이 바뀌면 칸을 그 값으로 새로 만든다 (다른 화면에 다녀와도 예전에 치던 글이 남지 않게)
  const key = productListQuery(toParams(props.value));
  return <SearchForm key={key} {...props} open={open} onToggle={() => setOpen((v) => !v)} />;
}

/** 조건 → 폼 칸의 글자 */
function toParams(f: ProductFilter): Record<string, string> {
  const n = (v: number | null) => (v === null ? "" : String(v));
  return {
    q: f.q,
    field: f.field,
    category: f.category,
    kind: f.kind,
    status: f.status,
    badge: f.badge,
    date: f.date === "updated" ? "updated" : "",
    from: f.from,
    to: f.to,
    stock: f.stock,
    smin: n(f.stockMin),
    smax: n(f.stockMax),
    low: f.low ? "1" : "",
    soldout: f.soldout,
    pf: f.priceField === "list" ? "list" : "",
    pmin: n(f.priceMin),
    pmax: n(f.priceMax),
  };
}

const PERIODS: { label: string; ago: { days?: number; months?: number } | null }[] = [
  { label: "오늘", ago: {} },
  { label: "3일", ago: { days: 3 } },
  { label: "7일", ago: { days: 7 } },
  { label: "1개월", ago: { months: 1 } },
  { label: "3개월", ago: { months: 3 } },
  { label: "1년", ago: { months: 12 } },
  { label: "전체", ago: null },
];

function SearchForm({ value, sort, categoryTree, kinds, badges, open, onToggle }: Props & { open: boolean; onToggle: () => void }) {
  const router = useRouter();
  const v = toParams(value);
  const [field, setField] = useState(value.field);
  const [from, setFrom] = useState(value.from);
  const [to, setTo] = useState(value.to);
  const active = detailFilterCount(value);
  const hint = SEARCH_FIELDS.find((f) => f.value === field)?.hint ?? "";

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const params = new URLSearchParams();
    for (const [k, val] of new FormData(e.currentTarget)) if (typeof val === "string" && val.trim()) params.set(k, val.trim());
    router.push(productListHref(productListQuery(params)));
  }

  return (
    <form onSubmit={submit} className="overflow-hidden rounded-xl border border-line bg-white text-[13px] text-ink">
      {sort && <input type="hidden" name="sort" value={sort} />}

      <Row label="검색어">
        <select name="field" aria-label="검색 분류" value={field} onChange={(e) => setField(e.target.value as ProductFilter["field"])} className={`${adminInput} max-w-[150px]`}>
          {SEARCH_FIELDS.map((f) => (
            <option key={f.value} value={f.value}>
              {f.label}
            </option>
          ))}
        </select>
        <input name="q" aria-label="검색어" defaultValue={v.q} placeholder={hint} className={`${adminInput} min-w-[180px] flex-1`} />
      </Row>

      <Row label="분류 · 상태">
        <CategoryCascade tree={categoryTree} name="category" defaultValue={v.category} allLabel="전체 카테고리" />
        <select name="status" aria-label="판매 상태" defaultValue={v.status} className={`${adminInput} max-w-[120px]`}>
          <option value="">전체 상태</option>
          <option value="active">판매중</option>
          <option value="soldout">품절</option>
          <option value="hidden">숨김</option>
        </select>
        <select name="badge" aria-label="상품유형" defaultValue={v.badge} className={`${adminInput} max-w-[140px]`}>
          <option value="">전체 상품유형</option>
          {badges.map((b) => (
            <option key={b.id} value={b.id}>
              {b.label}
            </option>
          ))}
        </select>
      </Row>

      {/* 접어도 값은 남아 검색에 쓰인다 (버튼에 켜진 조건 수를 보여 준다) */}
      <div className={open ? "" : "hidden"}>
        {/* 종류가 하나뿐인 상점에는 고를 것이 없다 */}
        {kinds.length > 1 && (
          <Row label="상품 종류">
            <Radios name="kind" value={v.kind} options={[["", "전체"], ...kinds.map((k) => [k.id, k.label] as [string, string])]} />
          </Row>
        )}

        <Row label="기간">
          <select name="date" aria-label="기간을 볼 날짜" defaultValue={v.date} className={`${adminInput} max-w-[130px]`}>
            <option value="">상품 등록일</option>
            <option value="updated">최근 수정일</option>
          </select>
          <div className="flex flex-wrap gap-1">
            {PERIODS.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => {
                  setFrom(p.ago ? kstDateAgo(p.ago) : "");
                  setTo(p.ago ? kstDateAgo({}) : "");
                }}
                className={adminBtn.small}
              >
                {p.label}
              </button>
            ))}
          </div>
          <span className="flex items-center gap-1.5">
            <input type="date" name="from" aria-label="시작일" value={from} onChange={(e) => setFrom(e.target.value)} className={`${adminInput} max-w-[150px]`} />
            ~
            <input type="date" name="to" aria-label="종료일" value={to} onChange={(e) => setTo(e.target.value)} className={`${adminInput} max-w-[150px]`} />
          </span>
        </Row>

        <Row label="재고 사용">
          <Radios
            name="stock"
            value={v.stock}
            options={[
              ["", "전체"],
              ["on", "사용함"],
              ["off", "사용안함"],
            ]}
          />
        </Row>

        <Row label="재고 수량">
          <Range min="smin" max="smax" minValue={v.smin} maxValue={v.smax} unit="개" label="재고 수량" />
          <label className="flex items-center gap-1.5">
            <input type="checkbox" name="low" value="1" defaultChecked={value.low} /> 재고 부족만
          </label>
        </Row>

        <Row label="품절 상태">
          <Radios
            name="soldout"
            value={v.soldout}
            options={[
              ["", "전체"],
              ["y", "품절"],
              ["n", "품절 아님"],
            ]}
          />
          <span className="text-[12px] text-sub">판매 상태가 품절이거나 재고가 0인 상품이 품절입니다.</span>
        </Row>

        <Row label="상품 가격">
          <select name="pf" aria-label="가격 종류" defaultValue={v.pf} className={`${adminInput} max-w-[100px]`}>
            <option value="">판매가</option>
            <option value="list">정가</option>
          </select>
          <Range min="pmin" max="pmax" minValue={v.pmin} maxValue={v.pmax} unit="원" label="상품 가격" wide />
        </Row>
      </div>

      <div className="flex flex-wrap items-center gap-2 px-4 py-3">
        <button className={adminBtn.primary}>검색</button>
        <button type="button" onClick={() => router.push(productListHref(productListQuery({ sort })))} className={adminBtn.outline}>
          초기화
        </button>
        <button type="button" onClick={onToggle} aria-expanded={open} className={`${adminBtn.outline} ml-auto`}>
          상세 검색 {open ? "접기" : "펴기"}
          {!open && active > 0 && <span className="rounded-full bg-brand px-1.5 text-[11px] font-bold text-on-brand">{active}</span>}
        </button>
      </div>
    </form>
  );
}

/** 검색 조건 한 줄: 왼쪽 이름, 오른쪽 칸 */
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col border-b border-line sm:flex-row">
      <div className="shrink-0 bg-[#fafafa] px-4 pt-2.5 text-[13px] font-semibold text-ink sm:w-[110px] sm:py-4">{label}</div>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5">{children}</div>
    </div>
  );
}

function Radios({ name, value, options }: { name: string; value: string; options: [string, string][] }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1.5">
      {options.map(([val, label]) => (
        <label key={val} className="flex items-center gap-1.5">
          <input type="radio" name={name} value={val} defaultChecked={value === val} /> {label}
        </label>
      ))}
    </div>
  );
}

function Range({ min, max, minValue, maxValue, unit, label, wide }: { min: string; max: string; minValue: string; maxValue: string; unit: string; label: string; wide?: boolean }) {
  const cls = `${adminInput} ${wide ? "max-w-[120px]" : "max-w-[84px]"} text-right`;
  return (
    <span className="flex items-center gap-1.5">
      <input name={min} aria-label={`${label} 최소`} defaultValue={minValue} inputMode="numeric" placeholder="최소" className={cls} />
      {unit} ~
      <input name={max} aria-label={`${label} 최대`} defaultValue={maxValue} inputMode="numeric" placeholder="최대" className={cls} />
      {unit}
    </span>
  );
}
