"use client";

import { useRouter } from "next/navigation";
import { cloneElement, isValidElement, useEffect, useId, useState, type ReactElement, type ReactNode } from "react";
import { api } from "@/lib/client/api";
import { describeRule } from "@/lib/coupon-calc";
import { adminBtn, adminInput } from "./ui";
import { ErrorNote, useAdminAction } from "./useAdminAction";

export type CouponFormValue = {
  name: string;
  description: string;
  active: boolean;
  /** shipping = 배송비 무료 (그 주문의 기본 배송비를 받지 않는다. 할인 값 없음) */
  kind: "amount" | "percent" | "shipping";
  value: string;
  maxDiscount: string;
  truncUnit: string;
  issueType: "target" | "cond" | "down" | "regular" | "code";
  targetMode: "all" | "members";
  targets: { id: number; name: string; email: string }[];
  cond: "join" | "order" | "delivered" | "first" | "qty" | "review";
  condQty: string;
  downMode: "member" | "inactive";
  inactiveDays: string;
  reissue: boolean;
  regMonths: string;
  regDay: string;
  regHour: string;
  regMinute: string;
  regQty: string;
  showAt: string;
  code: string;
  issueLimit: string;
  issueUntil: string;
  periodMode: "fixed" | "days";
  startsAt: string;
  endsAt: string;
  validDays: string;
  scope: "order" | "item";
  productMode: "all" | "items" | "exclude";
  products: { id: number; name: string }[];
  categoryMode: "all" | "in" | "ex";
  categoryIds: string[];
  minMode: "none" | "order" | "item";
  minOrder: string;
  calcBase: "before" | "after";
  sameLimit: string;
  payMethods: string[];
};

export const EMPTY_COUPON: CouponFormValue = {
  name: "",
  description: "",
  active: true,
  kind: "amount",
  value: "",
  maxDiscount: "",
  truncUnit: "10",
  issueType: "down",
  targetMode: "all",
  targets: [],
  cond: "join",
  condQty: "2",
  downMode: "member",
  inactiveDays: "90",
  reissue: false,
  regMonths: "1",
  regDay: "1",
  regHour: "8",
  regMinute: "0",
  regQty: "1",
  showAt: "",
  code: "",
  issueLimit: "",
  issueUntil: "",
  periodMode: "days",
  startsAt: "",
  endsAt: "",
  validDays: "30",
  scope: "order",
  productMode: "all",
  products: [],
  categoryMode: "all",
  categoryIds: [],
  minMode: "none",
  minOrder: "",
  calcBase: "before",
  sameLimit: "1",
  payMethods: [],
};

const ISSUE = [
  ["down", "고객 다운로드", "쿠폰존에서 고객이 직접 받습니다."],
  ["target", "대상자 지정", "저장할 때(또는 예약한 시각에) 고른 회원에게 한 번 줍니다."],
  ["cond", "조건부 자동", "가입·결제·배송완료 같은 일이 생기면 자동으로 줍니다 (가입은 바로, 나머지는 10분마다)."],
  ["regular", "정기 자동", "정해진 날마다 모든 회원에게 줍니다."],
  ["code", "코드 입력", "고객이 마이페이지에서 코드를 입력해 받습니다."],
] as const;
const COND = [
  ["join", "회원가입"],
  ["order", "결제 완료 (주문마다)"],
  ["delivered", "배송 완료 (주문마다)"],
  ["first", "첫 구매 (한 번)"],
  ["qty", "한 주문 구매 수량"],
  ["review", "후기 작성 (후기마다)"],
] as const;
const PAY = [
  ["card", "카드결제"],
  ["bank", "무통장입금"],
] as const;
/** 선택 결제 어댑터의 수단. 이미 이 수단으로 제한해 둔 쿠폰에서만 보인다 (기본 화면에는 나오지 않는다) */
const PAY_GATE = [
  ["card_simple", "간편 카드결제"],
  ["card_manual", "일반 카드결제"],
] as const;

const digits = (v: string) => v.replace(/\D/g, "");

function Row({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  const id = useId();
  // 입력칸 하나만 든 줄은 왼쪽 제목을 그 칸의 이름으로 잇는다 (스크린리더가 칸 이름을 읽도록)
  const single = isValidElement(children) && typeof children.type === "string" && ["input", "select", "textarea"].includes(children.type) && !(children.props as Record<string, unknown>)["aria-label"];
  return (
    <div className="grid gap-2 border-b border-line py-3.5 last:border-0 md:grid-cols-[160px_1fr]">
      <p id={id} className="pt-2 text-[13px] font-semibold text-ink">
        {label}
      </p>
      <div className="space-y-2">
        {single ? cloneElement(children as ReactElement<Record<string, unknown>>, { "aria-labelledby": id }) : children}
        {hint && <p className="text-[12px] text-sub">{hint}</p>}
      </div>
    </div>
  );
}

function Radios<T extends string>({ name, value, options, onChange }: { name: string; value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-2" role="radiogroup">
      {options.map(([v, l]) => (
        <label key={v} className="flex items-center gap-1.5 text-[13px] text-ink">
          <input type="radio" name={name} checked={value === v} onChange={() => onChange(v)} />
          {l}
        </label>
      ))}
    </div>
  );
}

function Box({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-line bg-white px-5 py-2">
      <h2 className="border-b border-line py-3 text-[14px] font-bold text-ink">{title}</h2>
      {children}
    </section>
  );
}

/** 상품·회원 검색해서 고르기 */
function Picker<T extends { id: number; name: string }>({
  type,
  picked,
  onChange,
  render,
}: {
  type: "product" | "customer";
  picked: T[];
  onChange: (v: T[]) => void;
  render: (x: T) => string;
}) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<T[]>([]);
  useEffect(() => {
    const t = q.trim();
    if (!t) return;
    let alive = true;
    const timer = setTimeout(() => {
      api<{ results: T[] }>(`/api/admin/coupons/search?type=${type}&q=${encodeURIComponent(t)}`)
        .then((r) => alive && setResults(r.results))
        .catch(() => {});
    }, 250);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [q, type]);
  const ids = new Set(picked.map((p) => p.id));
  return (
    <div className="space-y-2">
      <input value={q} onChange={(e) => setQ(e.target.value)} aria-label={type === "product" ? "상품 검색" : "회원 검색"} placeholder={type === "product" ? "상품명·상품코드·번호로 검색" : "이름·이메일·휴대폰으로 검색"} className={adminInput} />
      {q.trim() && results.length > 0 && (
        <ul className="max-h-48 overflow-y-auto rounded-lg border border-line">
          {results.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                disabled={ids.has(r.id)}
                onClick={() => onChange([...picked, r])}
                className="block w-full px-3 py-1.5 text-left text-[13px] hover:bg-[#f5f5f7] disabled:text-[#aaa]"
              >
                {render(r)} {ids.has(r.id) && "· 고름"}
              </button>
            </li>
          ))}
        </ul>
      )}
      {picked.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {picked.map((p) => (
            <li key={p.id} className="flex items-center gap-1 rounded-full bg-[#f0f0f2] px-2.5 py-1 text-[12px] text-ink">
              {render(p)}
              <button type="button" aria-label={`${p.name} 빼기`} onClick={() => onChange(picked.filter((x) => x.id !== p.id))} className="text-sub hover:text-ink">
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function CouponForm({
  id,
  initial,
  categories,
  targetDone,
}: {
  id?: number;
  initial: CouponFormValue;
  categories: { id: string; label: string }[];
  /** 대상자 지정 발급을 이미 했는지 (대상·시각은 못 바꿈) */
  targetDone?: boolean;
}) {
  const router = useRouter();
  const { busy, error, run } = useAdminAction();
  const [f, setF] = useState(initial);
  const set = <K extends keyof CouponFormValue>(k: K, v: CouponFormValue[K]) => setF((x) => ({ ...x, [k]: v }));
  const editing = id !== undefined;
  const n = (v: string) => Number(v) || 0;

  async function save() {
    const body = {
      ...f,
      value: f.kind === "shipping" ? 0 : n(f.value),
      scope: f.kind === "shipping" ? "order" : f.scope,
      maxDiscount: n(f.maxDiscount),
      truncUnit: n(f.truncUnit) || 1,
      condQty: n(f.condQty),
      inactiveDays: n(f.inactiveDays),
      regMonths: n(f.regMonths),
      regDay: n(f.regDay),
      regHour: n(f.regHour),
      regMinute: n(f.regMinute),
      regQty: n(f.regQty),
      issueLimit: f.issueLimit ? n(f.issueLimit) : null,
      validDays: n(f.validDays),
      minOrder: n(f.minOrder),
      sameLimit: n(f.sameLimit) || 1,
      targetCustomerIds: f.targets.map((t) => t.id),
      productIds: f.products.map((p) => p.id),
      issueUntil: f.issueUntil ? `${f.issueUntil}T23:59` : "",
    };
    const ok = await run(() => api(editing ? `/api/admin/coupons/${id}` : "/api/admin/coupons", { method: editing ? "PUT" : "POST", body }));
    if (ok) router.push("/admin/coupons");
  }

  const shippingKind = f.kind === "shipping";
  const preview = shippingKind || n(f.value) > 0 ? describeRule({ kind: f.kind, value: n(f.value), maxDiscount: n(f.maxDiscount), minMode: f.minMode, minOrder: n(f.minOrder), scope: f.scope }) : null;
  const dateRange = f.issueType === "target" || f.issueType === "down";

  return (
    <div className="space-y-4 pb-24">
      <Box title="기본">
        <Row label="쿠폰 이름">
          <input value={f.name} maxLength={60} onChange={(e) => set("name", e.target.value)} placeholder="예: 겨울 시즌 10% 할인" className={adminInput} />
        </Row>
        <Row label="설명" hint="쿠폰존에 쿠폰 이름 아래로 보입니다.">
          <input value={f.description} maxLength={200} onChange={(e) => set("description", e.target.value)} className={adminInput} />
        </Row>
        <Row label="발급" hint="끄면 새로 발급·다운로드하지 않습니다. 이미 받은 쿠폰은 기간 안에 쓸 수 있습니다.">
          <label className="flex items-center gap-2 text-[13px]">
            <input type="checkbox" checked={f.active} onChange={(e) => set("active", e.target.checked)} /> 발급 중
          </label>
        </Row>
      </Box>

      <Box title="할인">
        <Row label="할인 방식">
          <div className="flex flex-wrap items-center gap-2">
            <select value={f.kind} onChange={(e) => set("kind", e.target.value as CouponFormValue["kind"])} aria-label="할인 방식" className={`${adminInput} w-36`}>
              <option value="amount">정액 (원)</option>
              <option value="percent">정률 (%)</option>
              <option value="shipping">배송비 무료</option>
            </select>
            {!shippingKind && (
              <>
                <input inputMode="numeric" value={f.value} onChange={(e) => set("value", digits(e.target.value))} aria-label="할인 값" placeholder={f.kind === "amount" ? "5000" : "10"} className={`${adminInput} w-32`} />
                <span className="text-[13px] text-sub">{f.kind === "amount" ? "원" : "%"}</span>
              </>
            )}
          </div>
          {shippingKind && (
            <p className="mt-2 text-[12px] leading-5 text-sub">
              이 쿠폰을 쓴 주문은 기본 배송비를 받지 않습니다. 상품에 따로 붙는 개별 배송비와 도서산간 추가배송비는 그대로 받습니다. 주문서 쿠폰으로만 쓸 수 있고, 배송비가 없는 주문(무료배송 기준을 넘긴 주문 등)에는 쓸 수 없습니다.
            </p>
          )}
        </Row>
        {f.kind === "percent" && (
          <Row label="최대 할인 · 절사" hint="최대 할인액을 비우면 제한이 없습니다. 할인액은 절사 단위 아래를 버립니다.">
            <div className="flex flex-wrap items-center gap-2">
              <input inputMode="numeric" value={f.maxDiscount} onChange={(e) => set("maxDiscount", digits(e.target.value))} aria-label="최대 할인액" placeholder="최대 할인액" className={`${adminInput} w-40`} />
              <span className="text-[13px] text-sub">원 ·</span>
              <select value={f.truncUnit} onChange={(e) => set("truncUnit", e.target.value)} aria-label="절사 단위" className={`${adminInput} w-32`}>
                {["1", "10", "100", "1000"].map((u) => (
                  <option key={u} value={u}>
                    {u}원 단위
                  </option>
                ))}
              </select>
            </div>
          </Row>
        )}
        {!shippingKind && (
          <Row label="할인 기준" hint="기간 할인·할인가가 있는 상품에서 정률 쿠폰을 어느 금액에 매길지. 어느 쪽이든 실제 결제할 금액보다 많이 깎지 않습니다.">
            <Radios name="calcBase" value={f.calcBase} onChange={(v) => set("calcBase", v)} options={[["before", "할인 전 정가"], ["after", "지금 판매가"]] as const} />
          </Row>
        )}
        {preview && <p className="py-3 text-[13px] font-semibold text-brand">{preview}</p>}
      </Box>

      <Box title="발급 방식">
        <Row label="방식" hint={editing ? "발급 방식은 만든 뒤 바꿀 수 없습니다." : ISSUE.find((x) => x[0] === f.issueType)?.[2]}>
          <select value={f.issueType} disabled={editing} onChange={(e) => set("issueType", e.target.value as CouponFormValue["issueType"])} aria-label="발급 방식" className={adminInput}>
            {ISSUE.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </Row>

        {f.issueType === "target" && (
          <Row label="받을 회원" hint={targetDone ? "이미 발급했습니다. 대상은 바꿀 수 없습니다." : "탈퇴 회원은 빠집니다."}>
            <fieldset disabled={targetDone} className="space-y-2">
              <Radios name="targetMode" value={f.targetMode} onChange={(v) => set("targetMode", v)} options={[["all", "모든 회원"], ["members", "고른 회원"]] as const} />
              {f.targetMode === "members" && <Picker type="customer" picked={f.targets} onChange={(v) => set("targets", v)} render={(c) => `${c.name} (${c.email})`} />}
            </fieldset>
          </Row>
        )}

        {f.issueType === "cond" && (
          <Row label="조건" hint="쿠폰을 만든 뒤에 생긴 일만 봅니다. 같은 주문·후기로 두 번 주지 않습니다.">
            <div className="flex flex-wrap items-center gap-2">
              <select value={f.cond} disabled={editing} onChange={(e) => set("cond", e.target.value as CouponFormValue["cond"])} aria-label="발급 조건" className={`${adminInput} w-56`}>
                {COND.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
              {f.cond === "qty" && (
                <>
                  <input inputMode="numeric" value={f.condQty} onChange={(e) => set("condQty", digits(e.target.value))} aria-label="구매 수량" className={`${adminInput} w-20`} />
                  <span className="text-[13px] text-sub">개 이상 결제하면</span>
                </>
              )}
            </div>
          </Row>
        )}

        {f.issueType === "down" && (
          <>
            <Row label="받을 수 있는 회원">
              <div className="flex flex-wrap items-center gap-2">
                <Radios name="downMode" value={f.downMode} onChange={(v) => set("downMode", v)} options={[["member", "모든 회원"], ["inactive", "최근 구매 없는 회원"]] as const} />
                {f.downMode === "inactive" && (
                  <>
                    <input inputMode="numeric" value={f.inactiveDays} onChange={(e) => set("inactiveDays", digits(e.target.value))} aria-label="구매 없는 기간" className={`${adminInput} w-20`} />
                    <span className="text-[13px] text-sub">일 동안</span>
                  </>
                )}
              </div>
            </Row>
            <Row label="다시 받기">
              <label className="flex items-center gap-2 text-[13px]">
                <input type="checkbox" checked={f.reissue} onChange={(e) => set("reissue", e.target.checked)} /> 받은 쿠폰을 다 쓰면 다시 받을 수 있음
              </label>
            </Row>
          </>
        )}

        {f.issueType === "regular" && (
          <Row label="발급 일정" hint="한국 시간. 그달에 없는 날(31일 등)은 말일에 줍니다. 모든 회원에게 줍니다.">
            <div className="flex flex-wrap items-center gap-1.5 text-[13px] text-sub">
              <input inputMode="numeric" value={f.regMonths} onChange={(e) => set("regMonths", digits(e.target.value))} aria-label="몇 개월마다" className={`${adminInput} w-16`} />
              개월마다
              <input inputMode="numeric" value={f.regDay} onChange={(e) => set("regDay", digits(e.target.value))} aria-label="일" className={`${adminInput} w-16`} />일
              <input inputMode="numeric" value={f.regHour} onChange={(e) => set("regHour", digits(e.target.value))} aria-label="시" className={`${adminInput} w-16`} />시
              <input inputMode="numeric" value={f.regMinute} onChange={(e) => set("regMinute", digits(e.target.value))} aria-label="분" className={`${adminInput} w-16`} />분에
              <input inputMode="numeric" value={f.regQty} onChange={(e) => set("regQty", digits(e.target.value))} aria-label="장수" className={`${adminInput} w-16`} />장씩
            </div>
          </Row>
        )}

        {f.issueType === "code" && (
          <Row label="쿠폰 코드" hint="영문 대문자·숫자 4~30자. 고객 한 명은 한 번만 등록할 수 있습니다.">
            <input value={f.code} onChange={(e) => set("code", e.target.value.toUpperCase())} placeholder="WINTER2026" className={`${adminInput} w-60 font-mono`} />
          </Row>
        )}

        {dateRange && (
          <Row label={f.issueType === "target" ? "발급 예약" : "노출 시작"} hint={f.issueType === "target" ? "비우면 저장하는 즉시 발급합니다." : "비우면 바로 쿠폰존에 보입니다."}>
            <input type="datetime-local" disabled={targetDone} value={f.showAt} onChange={(e) => set("showAt", e.target.value)} className={`${adminInput} w-60`} />
          </Row>
        )}

        {(f.issueType === "down" || f.issueType === "code") && (
          <Row label="총 발급 한도" hint="비우면 제한이 없습니다 (선착순).">
            <input inputMode="numeric" value={f.issueLimit} onChange={(e) => set("issueLimit", digits(e.target.value))} placeholder="제한 없음" className={`${adminInput} w-40`} />
          </Row>
        )}
      </Box>

      <Box title="사용 기간">
        <Row label="기간" hint={f.periodMode === "fixed" ? "기간을 고치면 이미 받은 안 쓴 쿠폰에도 적용됩니다. 기간이 끝나면 더 발급하지 않습니다." : undefined}>
          <Radios name="periodMode" value={f.periodMode} onChange={(v) => set("periodMode", v)} options={[["days", "받은 날부터"], ["fixed", "고정 기간"]] as const} />
          {f.periodMode === "days" ? (
            <div className="flex flex-wrap items-center gap-2 text-[13px] text-sub">
              <input inputMode="numeric" value={f.validDays} onChange={(e) => set("validDays", digits(e.target.value))} aria-label="사용 일수" className={`${adminInput} w-20`} />일 동안 ·
              발급 마감
              <input type="date" value={f.issueUntil} onChange={(e) => set("issueUntil", e.target.value)} aria-label="발급 마감일" className={`${adminInput} w-44`} />
              <span>(비우면 계속)</span>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2 text-[13px] text-sub">
              <input type="datetime-local" value={f.startsAt} onChange={(e) => set("startsAt", e.target.value)} aria-label="사용 시작" className={`${adminInput} w-60`} />~
              <input type="datetime-local" value={f.endsAt} onChange={(e) => set("endsAt", e.target.value)} aria-label="사용 끝" className={`${adminInput} w-60`} />
            </div>
          )}
        </Row>
      </Box>

      <Box title="사용 조건">
        <Row label="적용" hint="주문서 쿠폰은 주문 하나에 한 장, 상품 쿠폰은 상품마다 한 장 쓸 수 있습니다. 함께 쓸 수 있습니다.">
          {shippingKind ? (
            <p className="text-[13px] text-ink">주문서 쿠폰 (배송비 무료 쿠폰은 주문 하나에 한 장)</p>
          ) : (
            <Radios name="scope" value={f.scope} onChange={(v) => set("scope", v)} options={[["order", "주문서 쿠폰"], ["item", "상품 쿠폰"]] as const} />
          )}
        </Row>
        <Row label="상품 범위">
          <Radios name="productMode" value={f.productMode} onChange={(v) => set("productMode", v)} options={[["all", "전체 상품"], ["items", "고른 상품만"], ["exclude", "고른 상품 빼고"]] as const} />
          {f.productMode !== "all" && <Picker type="product" picked={f.products} onChange={(v) => set("products", v)} render={(p) => `${p.name} #${p.id}`} />}
        </Row>
        <Row label="분류 범위" hint="상위 분류를 고르면 하위 분류도 포함합니다. 추가 분류도 봅니다.">
          <Radios name="categoryMode" value={f.categoryMode} onChange={(v) => set("categoryMode", v)} options={[["all", "전체 분류"], ["in", "고른 분류만"], ["ex", "고른 분류 빼고"]] as const} />
          {f.categoryMode !== "all" && (
            <div className="grid max-h-56 gap-1 overflow-y-auto rounded-lg border border-line p-3 sm:grid-cols-2">
              {categories.map((c) => (
                <label key={c.id} className="flex items-center gap-2 text-[13px]">
                  <input
                    type="checkbox"
                    checked={f.categoryIds.includes(c.id)}
                    onChange={(e) => set("categoryIds", e.target.checked ? [...f.categoryIds, c.id] : f.categoryIds.filter((x) => x !== c.id))}
                  />
                  {c.label}
                </label>
              ))}
            </div>
          )}
        </Row>
        <Row label="최소 금액">
          <div className="flex flex-wrap items-center gap-2">
            <select value={f.minMode} onChange={(e) => set("minMode", e.target.value as CouponFormValue["minMode"])} aria-label="최소 금액 기준" className={`${adminInput} w-56`}>
              <option value="none">제한 없음</option>
              <option value="order">주문 상품 전체 금액</option>
              <option value="item">쿠폰 적용 상품 금액</option>
            </select>
            {f.minMode !== "none" && (
              <>
                <input inputMode="numeric" value={f.minOrder} onChange={(e) => set("minOrder", digits(e.target.value))} aria-label="최소 금액" className={`${adminInput} w-36`} />
                <span className="text-[13px] text-sub">원 이상</span>
              </>
            )}
          </div>
        </Row>
        <Row label="한 주문에 같은 쿠폰">
          <div className="flex items-center gap-2 text-[13px] text-sub">
            <input inputMode="numeric" value={f.sameLimit} onChange={(e) => set("sameLimit", digits(e.target.value))} aria-label="같은 쿠폰 장수" className={`${adminInput} w-20`} />장까지
          </div>
        </Row>
        <Row label="결제수단" hint="하나도 안 고르면 모든 결제수단에 쓸 수 있습니다.">
          <div className="flex flex-wrap gap-4">
            {[...PAY, ...PAY_GATE.filter(([v]) => f.payMethods.includes(v))].map(([v, l]) => (
              <label key={v} className="flex items-center gap-1.5 text-[13px]">
                <input type="checkbox" checked={f.payMethods.includes(v)} onChange={(e) => set("payMethods", e.target.checked ? [...f.payMethods, v] : f.payMethods.filter((x) => x !== v))} />
                {l}
              </label>
            ))}
          </div>
        </Row>
      </Box>

      <div className="sticky bottom-0 z-10 -mx-1 flex items-center justify-end gap-2 border-t border-line bg-[#f7f7f8]/95 px-1 py-3 backdrop-blur">
        <div className="mr-auto max-w-xl">
          <ErrorNote error={error} />
        </div>
        <button type="button" onClick={() => router.push("/admin/coupons")} className={adminBtn.outline}>
          취소
        </button>
        <button type="button" disabled={busy} onClick={save} className={adminBtn.primary}>
          {busy ? "저장 중…" : editing ? "저장" : "쿠폰 만들기"}
        </button>
      </div>
    </div>
  );
}
