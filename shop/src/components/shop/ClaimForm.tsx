"use client";

// 주문 상세의 취소·반품·교환 신청 (고객). 회원 주문 상세·비회원 주문조회·주문 완료 화면이 함께 쓴다.
// 신청할 수 있는 상품과 신청 내역은 /api/orders/[orderNo]/claims 에서 받는다 (본인 확인은 서버가 한다).
// 결제 전 주문의 취소는 신청 없이 바로 된다 (CancelOrderButton). 여기서는 결제한 뒤의 취소와 받은 뒤의 반품·교환만 다룬다.
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { api, ApiError } from "@/lib/client/api";
import { uploadImage } from "@/lib/client/upload";
import {
  CLAIM_IMAGES_MAX,
  CLAIM_REASON_MAX,
  CLAIM_TYPES,
  claimReasonLabel,
  claimReasonText,
  claimStatusLabel,
  claimTypeLabel,
  type ClaimReason,
  type ClaimType,
  type CustomerClaim,
  type OrderClaimView,
} from "@/lib/claims";
import { won } from "@/lib/format";
import { thumbSrc } from "@/lib/image";
import { btn } from "./ui";

const errorText = (e: unknown) => {
  if (e instanceof ApiError) {
    if (e.code === "VALIDATION_ERROR" && Array.isArray(e.details) && e.details[0]?.message) return String(e.details[0].message);
    return e.message;
  }
  return "잠시 후 다시 시도해 주세요.";
};

const day = (s: string) => new Date(s).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" });

/** 신청 종류마다 고를 수 있는 사유 */
const REASONS: Record<ClaimType, ClaimReason[]> = {
  cancel: ["change_of_mind", "delayed", "other"],
  return: ["change_of_mind", "size", "defect", "wrong_item", "other"],
  exchange: ["size", "change_of_mind", "defect", "wrong_item", "other"],
};

const fieldCls =
  "w-full rounded-lg border border-line bg-white px-3 text-[16px] text-ink outline-none transition-colors placeholder:text-[#aaa] focus:border-brand lg:text-[14px]";

/**
 * 주문 상세 맨 아래의 신청 영역.
 * fallback: 신청을 받지 않는 쇼핑몰이거나 신청할 상품·내역이 없을 때 보이는 안내 (고객센터 문의)
 */
export function ClaimSection({ orderNo, fallback }: { orderNo: string; fallback: ReactNode }) {
  const url = `/api/orders/${encodeURIComponent(orderNo)}/claims`;
  const [view, setView] = useState<OrderClaimView | null>(null);
  const [open, setOpen] = useState<ClaimType | null>(null);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    api<{ view: OrderClaimView }>(url)
      .then((r) => {
        if (alive) setView(r.view);
      })
      // 읽지 못하면 고객센터 안내를 그대로 둔다
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [url]);

  if (!view) return <>{fallback}</>;
  const types = CLAIM_TYPES.filter((t) => view.items.some((i) => i.types.includes(t)));
  if (!types.length && !view.claims.length) return <>{fallback}</>;

  return (
    <section aria-labelledby="claim-heading" className="space-y-4">
      <h2 id="claim-heading" className="text-[15px] font-bold text-ink">
        취소·반품·교환
      </h2>

      {view.claims.length > 0 && (
        <ul className="space-y-3">
          {view.claims.map((c) => (
            <ClaimCard
              key={c.id}
              claim={c}
              url={url}
              onChange={(v) => {
                setView(v);
                setDone("신청을 철회했습니다.");
              }}
            />
          ))}
        </ul>
      )}

      {done && (
        <p role="status" className="rounded-lg bg-brand-soft px-4 py-3 text-[13px] font-semibold text-brand">
          {done}
        </p>
      )}

      {open ? (
        <ClaimForm
          key={open}
          url={url}
          type={open}
          view={view}
          onClose={() => setOpen(null)}
          onDone={(v) => {
            setView(v);
            setOpen(null);
            setDone(`${claimTypeLabel[open]} 신청을 접수했습니다. 처리 결과는 이 화면에서 볼 수 있고, 메일 주소를 남기셨으면 메일로도 알려 드립니다.`);
          }}
        />
      ) : (
        types.length > 0 && (
          <div className="rounded-xl bg-[#f8f8fa] px-5 py-4">
            <p className="text-[13px] leading-6 text-sub">
              {types.includes("cancel") && "아직 출고되지 않은 상품은 취소를 신청할 수 있습니다. "}
              {(types.includes("return") || types.includes("exchange")) && `받으신 상품은 배송 완료 후 ${view.returnDays}일 안에 반품·교환을 신청할 수 있습니다. `}
              신청하시면 확인 후 처리해 드립니다.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {types.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    setDone(null);
                    setOpen(t);
                  }}
                  className="inline-flex min-h-11 flex-1 items-center justify-center rounded-lg border border-ink bg-white px-4 text-[14px] font-bold text-ink hover:bg-[#f6f6f6]"
                >
                  {claimTypeLabel[t]} 신청
                </button>
              ))}
            </div>
          </div>
        )
      )}
      {!types.length && <p className="text-[12px] leading-5 text-sub">더 궁금한 점은 고객센터로 문의해 주세요.</p>}
    </section>
  );
}

const tone = (c: CustomerClaim) =>
  c.status === "rejected" ? "bg-[#fff0f0] text-[#d93036]" : c.status === "withdrawn" ? "bg-[#eee] text-sub" : c.status === "completed" ? "bg-[#e9f8ef] text-[#18794e]" : "bg-brand-soft text-brand";

/** 신청 한 건: 상태·쇼핑몰의 답. 처리 전이면 철회할 수 있다 */
function ClaimCard({ claim: c, url, onChange }: { claim: CustomerClaim; url: string; onChange: (v: OrderClaimView) => void }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function withdraw() {
    setBusy(true);
    setError(null);
    try {
      const { view } = await api<{ view: OrderClaimView }>(url, { method: "PATCH", body: { action: "withdraw", claimId: c.id } });
      onChange(view);
    } catch (e) {
      setError(errorText(e));
      setAsking(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="rounded-xl border border-line px-4 py-4 text-[13px]">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`rounded-full px-2.5 py-0.5 text-[12px] font-bold ${tone(c)}`}>{claimStatusLabel(c.type, c.status)}</span>
        <span className="font-semibold text-ink">{claimTypeLabel[c.type]} 신청</span>
        <span className="text-sub">{day(c.createdAt)}</span>
      </div>
      <ul className="mt-2 space-y-0.5 text-ink">
        {c.items.map((i) => (
          <li key={i.orderItemId} className="break-words">
            {i.productName}
            <span className="text-sub">
              {i.optionName && ` · ${i.optionName}`} · {i.quantity}개
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-2 break-words text-sub">
        사유: {claimReasonText(c.reasonCode)}
        {c.reason && <span className="mt-0.5 block whitespace-pre-line text-ink">{c.reason}</span>}
      </p>
      {c.images.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          {c.images.map((src, n) => (
            <a key={src} href={src} target="_blank" rel="noreferrer" aria-label={`첨부 사진 ${n + 1} 크게 보기`} className="block h-16 w-16 overflow-hidden rounded-lg bg-[#f2f2f2]">
              {/* eslint-disable-next-line @next/next/no-img-element -- 고객이 올린 사진 */}
              <img src={thumbSrc(src)} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
            </a>
          ))}
        </div>
      )}
      {(c.answer || c.refundAmount > 0 || c.returnFee > 0) && (
        <div className="mt-3 rounded-lg bg-[#f7f7f8] p-3.5">
          <p className="text-[12px] font-bold text-ink">
            쇼핑몰 안내 {c.handledAt && <span className="ml-1 font-normal text-[#999]">{day(c.handledAt)}</span>}
          </p>
          {c.answer && <p className="mt-1 whitespace-pre-line break-words leading-6 text-sub">{c.answer}</p>}
          {(c.refundAmount > 0 || c.returnFee > 0) && (
            <p className="mt-1 text-sub">
              {[c.refundAmount > 0 && `환불 금액 ${won(c.refundAmount)}`, c.returnFee > 0 && `${c.type === "exchange" ? "교환" : "반품"} 배송비 ${won(c.returnFee)}`].filter(Boolean).join(" · ")}
            </p>
          )}
        </div>
      )}
      {c.status === "requested" &&
        (asking ? (
          <div role="group" aria-label="신청 철회 확인" className="mt-3 rounded-lg border border-line p-3">
            <p className="font-semibold text-ink">이 신청을 철회할까요?</p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button type="button" disabled={busy} onClick={() => setAsking(false)} className="min-h-11 rounded-lg border border-line bg-white px-3 text-[13px] font-semibold text-ink">
                그대로 두기
              </button>
              <button type="button" disabled={busy} onClick={withdraw} className="min-h-11 rounded-lg bg-ink px-3 text-[13px] font-bold text-white disabled:bg-[#c8c8c8]">
                {busy ? "철회하는 중…" : "신청 철회"}
              </button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => setAsking(true)} className="mt-3 inline-flex min-h-9 items-center rounded-md border border-line px-3 text-[12px] font-semibold text-ink hover:border-ink">
            신청 철회
          </button>
        ))}
      {error && (
        <p role="alert" className="mt-2 text-[#d93036]">
          {error}
        </p>
      )}
    </li>
  );
}

/** 신청서: 상품·수량, 사유, 내용, 사진 */
export function ClaimForm({ url, type, view, onDone, onClose }: { url: string; type: ClaimType; view: OrderClaimView; onDone: (view: OrderClaimView) => void; onClose: () => void }) {
  const id = useId();
  const items = view.items.filter((i) => i.types.includes(type));
  /** 고른 상품 → 수량 */
  const [picked, setPicked] = useState<Record<number, number>>(() => (items.length === 1 ? { [items[0].id]: items[0].quantity } : {}));
  const [reasonCode, setReasonCode] = useState<ClaimReason | "">("");
  const [reason, setReason] = useState("");
  const [images, setImages] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const headRef = useRef<HTMLHeadingElement>(null);
  const label = claimTypeLabel[type];
  /** 사진을 붙일 수 있는 신청인가 (취소는 받기 전이라 사진이 필요 없다) */
  const photos = type !== "cancel";
  const needText = type === "exchange" || reasonCode === "other";

  // 신청서가 열리면 제목으로 눈길을 옮긴다 (키보드·화면 읽기 프로그램)
  useEffect(() => {
    headRef.current?.focus();
  }, []);

  async function addPhotos(files: FileList | null) {
    if (!files?.length) return;
    setError(null);
    setUploading(true);
    try {
      for (const f of [...files].slice(0, CLAIM_IMAGES_MAX - images.length)) {
        const src = await uploadImage(f, "/api/me/uploads");
        setImages((prev) => [...prev, src]);
      }
    } catch (e) {
      setError(errorText(e));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const lines = Object.entries(picked).map(([k, quantity]) => ({ orderItemId: Number(k), quantity }));
    if (!lines.length) return setError(`${label} 신청할 상품을 골라 주세요.`);
    if (!reasonCode) return setError("신청 사유를 골라 주세요.");
    if (needText && !reason.trim()) return setError(type === "exchange" ? "바꿔 받을 옵션(색상·사이즈 등)을 적어 주세요." : "사유를 적어 주세요.");
    setError(null);
    setBusy(true);
    try {
      const { view: next } = await api<{ view: OrderClaimView }>(url, { body: { type, reasonCode, reason, images, items: lines } });
      onDone(next);
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate aria-labelledby={`${id}-title`} className="space-y-4 rounded-xl border border-line p-4 sm:p-5">
      <h3 id={`${id}-title`} ref={headRef} tabIndex={-1} className="text-[15px] font-bold text-ink outline-none">
        {label} 신청
      </h3>

      <fieldset>
        <legend className="mb-1.5 text-[13px] font-semibold text-ink">{label} 신청할 상품</legend>
        <ul className="divide-y divide-line border-y border-line">
          {items.map((i) => {
            const on = picked[i.id] != null;
            const name = i.productName + (i.optionName ? ` (${i.optionName})` : "");
            return (
              <li key={i.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
                <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-[13px]">
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={(e) =>
                      setPicked((p) => {
                        const next = { ...p };
                        if (e.target.checked) next[i.id] = i.quantity;
                        else delete next[i.id];
                        return next;
                      })
                    }
                    className="h-5 w-5 shrink-0 accent-brand"
                  />
                  <span className="min-w-0 break-words">
                    <span className="font-semibold text-ink">{i.productName}</span>
                    <span className="block text-sub">
                      {i.optionName && `${i.optionName} · `}주문 {i.quantity}개
                    </span>
                  </span>
                </label>
                {on && i.quantity > 1 && (
                  <select
                    aria-label={`${name} 신청 수량`}
                    value={picked[i.id]}
                    onChange={(e) => setPicked((p) => ({ ...p, [i.id]: Number(e.target.value) }))}
                    className={`${fieldCls} h-11 w-24 shrink-0`}
                  >
                    {Array.from({ length: i.quantity }, (_, n) => n + 1).map((n) => (
                      <option key={n} value={n}>
                        {n}개
                      </option>
                    ))}
                  </select>
                )}
              </li>
            );
          })}
        </ul>
      </fieldset>

      <div>
        <label htmlFor={`${id}-code`} className="mb-1.5 block text-[13px] font-semibold text-ink">
          신청 사유
        </label>
        <select id={`${id}-code`} value={reasonCode} onChange={(e) => setReasonCode(e.target.value as ClaimReason | "")} className={`${fieldCls} h-11`}>
          <option value="">사유를 골라 주세요</option>
          {REASONS[type].map((r) => (
            <option key={r} value={r}>
              {claimReasonLabel[r]}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label htmlFor={`${id}-text`} className="mb-1.5 block text-[13px] font-semibold text-ink">
          {type === "exchange" ? "바꿔 받을 옵션과 자세한 내용" : "자세한 내용"}
          {!needText && <span className="ml-1 font-normal text-[#999]">(선택)</span>}
        </label>
        <textarea
          id={`${id}-text`}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={4}
          maxLength={CLAIM_REASON_MAX}
          placeholder={type === "exchange" ? "예: 블랙 M → 블랙 L 로 바꿔 주세요." : type === "return" ? "상품 상태나 반품하시는 까닭을 적어 주세요." : "취소하시는 까닭을 적어 주세요."}
          className={`${fieldCls} py-2.5 leading-6`}
        />
        <span className="block text-right text-[12px] text-[#999]">
          {reason.trim().length}/{CLAIM_REASON_MAX}
        </span>
      </div>

      {photos &&
        (view.canUpload ? (
          <div>
            <span className="mb-1.5 block text-[13px] font-semibold text-ink">
              사진{" "}
              <span className="font-normal text-[#999]">
                ({images.length}/{CLAIM_IMAGES_MAX}) 불량·오배송은 사진을 붙여 주시면 빨리 확인됩니다
              </span>
            </span>
            <div className="flex flex-wrap gap-2">
              {images.map((src, n) => (
                <div key={src} className="relative h-20 w-20 overflow-hidden rounded-lg bg-[#f2f2f2]">
                  {/* eslint-disable-next-line @next/next/no-img-element -- 업로드 미리보기 */}
                  <img src={thumbSrc(src)} alt="" className="h-full w-full object-cover" />
                  <button
                    type="button"
                    onClick={() => setImages((prev) => prev.filter((x) => x !== src))}
                    aria-label={`사진 ${n + 1} 빼기`}
                    className="absolute right-0 top-0 grid h-8 w-8 place-items-center rounded-bl-lg bg-black/60 text-[14px] leading-none text-white"
                  >
                    ×
                  </button>
                </div>
              ))}
              {images.length < CLAIM_IMAGES_MAX && (
                <label className="grid h-20 w-20 cursor-pointer place-items-center rounded-lg border border-dashed border-[#bbb] bg-white text-[12px] text-sub focus-within:border-brand">
                  {uploading ? "올리는 중…" : "+ 사진"}
                  <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple disabled={uploading} onChange={(e) => addPhotos(e.target.files)} className="sr-only" />
                </label>
              )}
            </div>
          </div>
        ) : (
          <p className="text-[12px] leading-5 text-sub">사진은 로그인한 회원만 붙일 수 있습니다. 사진이 필요하면 신청 후 고객센터로 보내 주세요.</p>
        ))}

      {error && (
        <p role="alert" className="rounded-lg bg-[#fff0f0] px-3 py-2.5 text-[13px] leading-5 text-[#d93036]">
          {error}
        </p>
      )}

      <div className="grid grid-cols-2 gap-2">
        <button type="button" disabled={busy} onClick={onClose} className={`${btn.outline} w-full`}>
          닫기
        </button>
        <button type="submit" disabled={busy || uploading} aria-busy={busy} className={`${btn.primary} w-full`}>
          {busy ? "접수하는 중…" : `${label} 신청하기`}
        </button>
      </div>
    </form>
  );
}
