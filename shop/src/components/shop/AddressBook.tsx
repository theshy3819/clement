"use client";

import { useRef, useState, type FormEvent } from "react";
import { ApiError, api } from "@/lib/client/api";
import { searchAddress } from "@/lib/client/postcode";
import { formatPhone, phoneOk } from "@/lib/checkout";
import type { CustomerAddress } from "@/lib/server/customer/addresses";
import { Field, btn, inputCls } from "./ui";

type Form = { label: string; recipientName: string; recipientPhone: string; zipcode: string; address1: string; address2: string; deliveryMemo: string; isDefault: boolean };
type FormErrors = Partial<Record<"label" | "recipientName" | "recipientPhone" | "address1" | "address2" | "deliveryMemo", string>>;

const EMPTY: Form = { label: "", recipientName: "", recipientPhone: "", zipcode: "", address1: "", address2: "", deliveryMemo: "", isDefault: false };

/** 서버 검증 오류의 칸 이름 → 화면의 칸 (우편번호 오류는 주소 칸에 보인다) */
const SERVER_FIELD: Record<string, keyof FormErrors> = {
  label: "label",
  recipientName: "recipientName",
  recipientPhone: "recipientPhone",
  zipcode: "address1",
  address1: "address1",
  address2: "address2",
  deliveryMemo: "deliveryMemo",
};

function validate(f: Form): FormErrors {
  const e: FormErrors = {};
  if (!f.recipientName.trim()) e.recipientName = "받는 분 이름을 입력해 주세요.";
  if (!phoneOk(f.recipientPhone)) e.recipientPhone = "연락처를 확인해 주세요.";
  if (!/^\d{5}$/.test(f.zipcode) || !f.address1.trim()) e.address1 = "주소 검색으로 주소를 입력해 주세요.";
  return e;
}

const smallBtn = "inline-flex min-h-9 items-center rounded-md px-2.5 text-[13px] font-semibold text-sub hover:text-ink disabled:cursor-not-allowed disabled:opacity-50";

/** 마이페이지 배송지 관리: 목록 · 추가 · 수정 · 삭제 · 기본 배송지 지정 */
export function AddressBook({ initial, max }: { initial: CustomerAddress[]; max: number }) {
  const [list, setList] = useState(initial);
  /** 열려 있는 입력 폼: "new" 또는 고치는 주소의 id */
  const [editing, setEditing] = useState<"new" | number | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [errors, setErrors] = useState<FormErrors>({});
  const [formMessage, setFormMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [addressBusy, setAddressBusy] = useState(false);
  /** 삭제를 한 번 더 묻는 중인 주소 */
  const [confirming, setConfirming] = useState<number | null>(null);
  /** 요청을 보내는 중인 주소 (기본 지정·삭제) */
  const [busyId, setBusyId] = useState<number | null>(null);
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  const full = list.length >= max;
  const reload = () => api<{ addresses: CustomerAddress[] }>("/api/me/addresses").then((r) => setList(r.addresses));

  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setErrors((e) => ({ ...e, [k === "zipcode" ? "address1" : k]: undefined }));
  };

  const open = (target: "new" | CustomerAddress) => {
    setNotice(null);
    setConfirming(null);
    setErrors({});
    setFormMessage("");
    if (target === "new") {
      setForm({ ...EMPTY, isDefault: list.length === 0 });
      setEditing("new");
    } else {
      setForm({
        label: target.label,
        recipientName: target.recipientName,
        recipientPhone: formatPhone(target.recipientPhone),
        zipcode: target.zipcode,
        address1: target.address1,
        address2: target.address2,
        deliveryMemo: target.deliveryMemo,
        isDefault: target.isDefault,
      });
      setEditing(target.id);
    }
    window.setTimeout(() => formRef.current?.querySelector<HTMLInputElement>('[name="label"]')?.focus());
  };

  const pickAddress = async () => {
    setAddressBusy(true);
    try {
      const r = await searchAddress();
      if (r) {
        set("zipcode", r.zipcode);
        set("address1", r.address);
        window.setTimeout(() => formRef.current?.querySelector<HTMLInputElement>('[name="address2"]')?.focus());
      }
    } catch (e) {
      setErrors((x) => ({ ...x, address1: e instanceof Error ? `${e.message} 잠시 뒤 다시 눌러 주세요.` : "주소 검색을 열지 못했습니다. 잠시 뒤 다시 눌러 주세요." }));
    } finally {
      setAddressBusy(false);
    }
  };

  const onSubmit = async (ev: FormEvent) => {
    ev.preventDefault();
    if (saving || editing === null) return;
    setFormMessage("");
    const found = validate(form);
    setErrors(found);
    const first = (["recipientName", "recipientPhone", "address1"] as const).find((k) => found[k]);
    if (first) {
      const el = formRef.current?.querySelector<HTMLElement>(first === "address1" ? "[data-address-search]" : `[name="${first}"]`);
      el?.focus();
      return;
    }
    setSaving(true);
    try {
      if (editing === "new") await api("/api/me/addresses", { body: form });
      else await api(`/api/me/addresses/${editing}`, { method: "PATCH", body: form });
      await reload().catch(() => {});
      setNotice({ text: editing === "new" ? "배송지를 저장했습니다." : "배송지를 고쳤습니다." });
      setEditing(null);
    } catch (e) {
      if (e instanceof ApiError && e.code === "VALIDATION_ERROR" && Array.isArray(e.details)) {
        const next: FormErrors = {};
        for (const issue of e.details as { path?: unknown[]; message?: string }[]) {
          const field = SERVER_FIELD[String(issue.path?.[0] ?? "")];
          if (field && !next[field]) next[field] = issue.message ?? "입력한 내용을 확인해 주세요.";
        }
        setErrors(next);
      }
      setFormMessage(e instanceof ApiError ? e.message : "저장하지 못했습니다. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.");
    } finally {
      setSaving(false);
    }
  };

  /** 목록의 주소 하나에 하는 일 (기본 지정·삭제). 끝나면 목록을 다시 읽는다 */
  const act = async (id: number, run: () => Promise<unknown>, done: string) => {
    setBusyId(id);
    setNotice(null);
    try {
      await run();
      setNotice({ text: done });
    } catch (e) {
      setNotice({ text: e instanceof ApiError ? e.message : "처리하지 못했습니다. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.", error: true });
    } finally {
      await reload().catch(() => {});
      setBusyId(null);
      setConfirming(null);
    }
  };

  const editor = (
    <form ref={formRef} onSubmit={onSubmit} noValidate aria-label={editing === "new" ? "배송지 추가" : "배송지 수정"} className="space-y-4 rounded-xl border border-line p-4 sm:p-5">
      <h2 className="text-[15px] font-bold text-ink">{editing === "new" ? "새 배송지" : "배송지 수정"}</h2>
      <Field label="배송지 이름 (선택)" error={errors.label}>
        <input name="label" maxLength={20} placeholder="예: 집, 회사" autoComplete="off" className={inputCls} value={form.label} onChange={(e) => set("label", e.target.value)} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="받는 분" required error={errors.recipientName}>
          <input name="recipientName" autoComplete="name" maxLength={30} className={inputCls} value={form.recipientName} onChange={(e) => set("recipientName", e.target.value)} />
        </Field>
        <Field label="연락처" required error={errors.recipientPhone}>
          <input
            name="recipientPhone"
            type="tel"
            inputMode="numeric"
            autoComplete="tel"
            placeholder="010-0000-0000"
            className={inputCls}
            value={form.recipientPhone}
            onChange={(e) => set("recipientPhone", formatPhone(e.target.value))}
          />
        </Field>
      </div>
      <Field label="주소" required error={errors.address1 ?? errors.address2}>
        <div className="flex gap-2">
          <input name="zipcode" aria-label="우편번호" readOnly tabIndex={-1} placeholder="우편번호" className={`${inputCls} min-w-0 flex-1 bg-[#f8f8fa] sm:w-32 sm:flex-none`} value={form.zipcode} />
          <button type="button" data-address-search disabled={addressBusy} className={`${btn.outline} h-11 shrink-0 px-4 text-[13px]`} onClick={pickAddress}>
            {addressBusy ? "여는 중…" : form.zipcode ? "주소 다시 검색" : "주소 검색"}
          </button>
        </div>
        <input name="address1" aria-label="기본 주소" readOnly tabIndex={-1} placeholder="주소 검색을 눌러 주세요" className={`${inputCls} mt-2 bg-[#f8f8fa]`} value={form.address1} />
        <input
          name="address2"
          aria-label="상세 주소"
          placeholder="상세 주소 (동·호수)"
          autoComplete="address-line2"
          maxLength={200}
          className={`${inputCls} mt-2`}
          value={form.address2}
          onChange={(e) => set("address2", e.target.value)}
        />
      </Field>
      <Field label="배송 메모 (선택)" error={errors.deliveryMemo}>
        <input name="deliveryMemo" maxLength={200} placeholder="예: 문 앞에 놔주세요" className={inputCls} value={form.deliveryMemo} onChange={(e) => set("deliveryMemo", e.target.value)} />
      </Field>
      <label className="flex min-h-9 cursor-pointer items-center gap-2 text-[13px] text-ink">
        <input
          type="checkbox"
          name="isDefault"
          checked={form.isDefault}
          // 이미 기본 배송지인 주소와 첫 주소는 풀 수 없다 (기본 배송지는 늘 하나 있어야 한다)
          disabled={editing === "new" ? list.length === 0 : !!list.find((a) => a.id === editing)?.isDefault}
          onChange={(e) => set("isDefault", e.target.checked)}
          className="h-4 w-4 accent-brand"
        />
        기본 배송지로 지정
      </label>
      {formMessage && (
        <p role="alert" className="rounded-lg bg-[#fff0f0] px-3 py-2.5 text-[13px] leading-5 text-[#d93036]">
          {formMessage}
        </p>
      )}
      <div className="flex gap-2">
        <button type="submit" disabled={saving} aria-busy={saving} className={`${btn.brand} h-11 flex-1 text-[14px] sm:flex-none sm:px-8`}>
          {saving ? "저장하는 중…" : "저장"}
        </button>
        <button type="button" disabled={saving} className={`${btn.outline} h-11 flex-1 text-[14px] sm:flex-none sm:px-8`} onClick={() => setEditing(null)}>
          취소
        </button>
      </div>
    </form>
  );

  return (
    <div className="space-y-5 pb-16">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-sub">
          저장한 배송지 <span className="font-semibold text-ink">{list.length}</span> / {max}곳
        </p>
        {editing === null && (
          <button type="button" disabled={full} className={`${btn.primary} h-10 px-4 text-[13px]`} onClick={() => open("new")}>
            배송지 추가
          </button>
        )}
      </div>
      {full && editing === null && <p className="text-[12px] leading-5 text-sub">배송지는 {max}곳까지 저장할 수 있습니다. 새로 넣으려면 쓰지 않는 배송지를 지워 주세요.</p>}

      <p role={notice?.error ? "alert" : "status"} className={notice ? `rounded-lg px-3 py-2.5 text-[13px] leading-5 ${notice.error ? "bg-[#fff0f0] text-[#d93036]" : "bg-brand-soft text-brand"}` : "sr-only"}>
        {notice?.text}
      </p>

      {editing === "new" && editor}

      {list.length === 0 ? (
        editing === null && (
          <div className="border-y border-line py-14 text-center">
            <p className="text-[15px] font-bold text-ink">저장한 배송지가 없어요</p>
            <p className="mt-1.5 text-[13px] text-sub">자주 받는 곳을 저장해 두면 주문할 때 바로 고를 수 있어요.</p>
          </div>
        )
      ) : (
        <ul className="space-y-3">
          {list.map((a) =>
            editing === a.id ? (
              <li key={a.id}>{editor}</li>
            ) : (
              <li key={a.id} className={`rounded-xl border p-4 sm:p-5 ${a.isDefault ? "border-ink" : "border-line"}`}>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <p className="min-w-0 break-words text-[15px] font-bold text-ink">{a.label || a.recipientName}</p>
                  {a.isDefault && <span className="shrink-0 rounded bg-brand-soft px-1.5 py-0.5 text-[11px] font-bold text-brand">기본 배송지</span>}
                </div>
                <p className="mt-1.5 break-words text-[13px] text-sub">
                  {a.recipientName} · {formatPhone(a.recipientPhone)}
                </p>
                <p className="mt-1 break-words text-[14px] leading-6 text-ink">
                  ({a.zipcode}) {a.address1} {a.address2}
                </p>
                {a.deliveryMemo && <p className="mt-1 break-words text-[13px] text-sub">배송 메모: {a.deliveryMemo}</p>}

                {confirming === a.id ? (
                  <div role="group" aria-label="배송지 삭제 확인" className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-[#f8f8fa] px-3 py-2.5">
                    <p className="min-w-0 flex-1 text-[13px] text-ink">이 배송지를 삭제할까요?</p>
                    <button
                      type="button"
                      disabled={busyId === a.id}
                      className={`${btn.primary} h-9 px-4 text-[13px]`}
                      onClick={() => act(a.id, () => api(`/api/me/addresses/${a.id}`, { method: "DELETE" }), "배송지를 삭제했습니다.")}
                    >
                      {busyId === a.id ? "삭제 중…" : "삭제"}
                    </button>
                    <button type="button" disabled={busyId === a.id} className={`${btn.outline} h-9 px-4 text-[13px]`} onClick={() => setConfirming(null)}>
                      취소
                    </button>
                  </div>
                ) : (
                  <div className="-ml-2.5 mt-2 flex flex-wrap items-center gap-x-1">
                    {!a.isDefault && (
                      <button
                        type="button"
                        disabled={busyId !== null}
                        className={smallBtn}
                        aria-label={`${a.label || a.recipientName} 기본 배송지로 지정`}
                        onClick={() => act(a.id, () => api(`/api/me/addresses/${a.id}`, { method: "PATCH", body: { isDefault: true } }), "기본 배송지를 바꿨습니다.")}
                      >
                        기본으로 지정
                      </button>
                    )}
                    <button type="button" disabled={busyId !== null} className={smallBtn} aria-label={`${a.label || a.recipientName} 수정`} onClick={() => open(a)}>
                      수정
                    </button>
                    <button
                      type="button"
                      disabled={busyId !== null}
                      className={smallBtn}
                      aria-label={`${a.label || a.recipientName} 삭제`}
                      onClick={() => {
                        setNotice(null);
                        setConfirming(a.id);
                      }}
                    >
                      삭제
                    </button>
                  </div>
                )}
              </li>
            ),
          )}
        </ul>
      )}
    </div>
  );
}
