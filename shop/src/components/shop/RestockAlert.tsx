"use client";

// 상품 상세의 재입고 알림 (구매 상자 아래)
// - 품절된 옵션(상품 전체가 품절이면 모든 옵션)에 신청한다. 다시 살 수 있게 되면 이메일로 한 번 알린다.
// - 회원은 계정 이메일로 바로 신청, 비회원은 이메일을 적는다 (알린 뒤 며칠 지나면 서버에서 지운다).
// - 비회원이 신청한 옵션은 이 탭에서만 기억한다 (sessionStorage). 취소할 때 그 이메일을 함께 보낸다.

import { useEffect, useState } from "react";
import { ApiError, api } from "@/lib/client/api";
import type { ProductDetail } from "@/lib/commerce";
import { btn, inputCls } from "./ui";

type Info = { member: { email: string } | null };
/** 옵션 번호 → 알림을 받을 이메일 */
type Subs = Record<string, string>;

const GUEST_KEY = "restock-guest";

function readGuest(): Subs {
  try {
    const v: unknown = JSON.parse(sessionStorage.getItem(GUEST_KEY) ?? "{}");
    return v && typeof v === "object" ? (v as Subs) : {};
  } catch {
    return {};
  }
}

function writeGuest(change: (m: Subs) => void) {
  try {
    const m = readGuest();
    change(m);
    sessionStorage.setItem(GUEST_KEY, JSON.stringify(m));
  } catch {
    // 저장소를 못 쓰는 브라우저에서는 이 화면에서만 기억한다
  }
}

export function RestockAlert({ product }: { product: Pick<ProductDetail, "id" | "soldOut" | "optionSubjects" | "variants"> }) {
  const hasOptions = product.optionSubjects.length > 0;
  const targets = product.variants.filter((v) => product.soldOut || v.stock <= 0);
  const [info, setInfo] = useState<Info | null>(null);
  const [subs, setSubs] = useState<Subs>({});
  const [sel, setSel] = useState("");
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const any = targets.length > 0;

  useEffect(() => {
    if (!any) return;
    let alive = true;
    api<Info & { variantIds: number[] }>(`/api/restock?productId=${product.id}`)
      .then((r) => {
        if (!alive) return;
        setInfo({ member: r.member });
        setSubs(r.member ? Object.fromEntries(r.variantIds.map((id) => [String(id), r.member!.email])) : readGuest());
      })
      .catch(() => alive && setInfo({ member: null }));
    return () => {
      alive = false;
    };
  }, [product.id, any]);

  if (!any) return null;

  const variantId = targets.length === 1 ? targets[0].id : sel;
  const subscribed = variantId ? subs[variantId] : undefined;
  const member = info?.member ?? null;
  /** 이메일을 적어야 하는가 (비회원, 이메일 없는 회원) */
  const needEmail = !member?.email;
  const label = (v: (typeof targets)[number]) => (hasOptions ? v.values.join(" / ") : "");

  async function subscribe() {
    setError(null);
    if (!variantId) return setError("알림 받을 옵션을 골라 주세요.");
    if (needEmail && !open) return setOpen(true);
    if (needEmail && !/^\S+@\S+\.\S+$/.test(email.trim())) return setError("이메일 주소를 확인해 주세요.");
    setBusy(true);
    try {
      const r = await api<{ contact: string }>("/api/restock", { body: { variantId: Number(variantId), ...(needEmail ? { email: email.trim() } : {}) } });
      setSubs((m) => ({ ...m, [variantId]: r.contact }));
      if (!member) writeGuest((m) => (m[variantId] = r.contact));
      setOpen(false);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "잠시 후 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  }

  async function cancel() {
    if (!variantId || !subscribed) return;
    setError(null);
    setBusy(true);
    try {
      await api("/api/restock", { method: "DELETE", body: { variantId: Number(variantId), ...(member ? {} : { email: subscribed }) } });
      setSubs((m) => {
        const next = { ...m };
        delete next[variantId];
        return next;
      });
      if (!member) writeGuest((m) => delete m[variantId]);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "잠시 후 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="재입고 알림" className="mt-4 rounded-lg border border-line px-4 py-4">
      <p className="text-[13px] font-semibold text-ink">재입고 알림</p>
      <p className="mt-0.5 text-[12px] leading-5 text-sub">{product.soldOut ? "상품이" : "품절된 옵션이"} 다시 들어오면 이메일로 한 번 알려 드려요.</p>

      {targets.length > 1 ? (
        <select
          aria-label="알림 받을 옵션"
          value={sel}
          onChange={(e) => {
            setSel(e.target.value);
            setError(null);
          }}
          className="mt-3 h-11 w-full rounded-lg border border-line bg-white px-3 text-[14px] text-ink focus:border-brand focus:outline-none"
        >
          <option value="">알림 받을 옵션 선택</option>
          {targets.map((v) => (
            <option key={v.id} value={v.id}>
              {label(v)}
              {subs[v.id] ? " · 신청함" : ""}
            </option>
          ))}
        </select>
      ) : (
        hasOptions && <p className="mt-3 break-words text-[13px] text-ink">{label(targets[0])}</p>
      )}

      {subscribed ? (
        <div role="status" className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-lg bg-brand-soft px-3 py-2.5 text-[13px]">
          <span className="min-w-0 break-all text-ink">
            <b className="text-brand">알림 신청 완료</b> · {subscribed}
          </span>
          <button type="button" onClick={cancel} disabled={busy} className="min-h-9 shrink-0 font-semibold text-sub underline underline-offset-4 hover:text-ink disabled:text-[#bbb]">
            {busy ? "취소 중…" : "알림 취소"}
          </button>
        </div>
      ) : (
        <>
          {needEmail && open && (
            <div className="mt-3">
              <input
                type="email"
                inputMode="email"
                autoComplete="email"
                aria-label="알림 받을 이메일"
                placeholder="이메일 주소"
                maxLength={254}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && !busy && subscribe()}
                className={inputCls}
              />
              <p className="mt-1.5 text-[12px] leading-5 text-sub">이메일은 재입고 알림에만 쓰고 알린 뒤 지웁니다.</p>
            </div>
          )}
          {!needEmail && <p className="mt-3 break-all text-[12px] text-sub">{member!.email} 주소로 알려 드립니다.</p>}
          <button type="button" onClick={subscribe} disabled={busy || !info} className={`${btn.outline} mt-3 h-11 w-full text-[14px]`}>
            {busy ? "신청 중…" : needEmail && open ? "알림 신청" : "재입고 알림 받기"}
          </button>
        </>
      )}

      {error && (
        <p role="alert" className="mt-2 text-[13px] text-[#e5484d]">
          {error}
        </p>
      )}
    </section>
  );
}
