"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/client/api";
import { Stars } from "@/components/review/Stars";
import { kstYmd } from "@/lib/review-date";
import { DEFAULT_REVIEW_FILTER, fillReplyTemplate, REPLY_MAX, REVIEW_BULK_MAX, reviewFilterHref } from "@/lib/review-filter";
import type { AdminReviewCard } from "@/lib/server/reviews";
import { thumbSrc } from "@/lib/image";
import { SearchPick } from "./SearchPick";
import { adminBtn, adminInput, fmtDate } from "./ui";

type Card = AdminReviewCard;
type Patch = { status?: "visible" | "hidden"; best?: boolean; pin?: -1 | 0 | 1; reply?: string; date?: string; productId?: number };
type BulkAction = "show" | "hide" | "best" | "unbest" | "delete";
type Result = { cards?: Card[]; deleted?: number[]; points?: { customerId: number; productId: number; points: number }[] };

/** 후기 적립금은 (회원, 실제로 구매한 상품)마다 한 번이다 */
const pairKey = (customerId: number | null, productId: number) => `${customerId}:${productId}`;

/** 저장 결과를 화면 카드에 반영: 바뀐 카드 바꾸기, 휴지통에 넣은 카드 빼기, 같은 회원·구매 상품 카드의 적립금 칸 맞추기 */
function merge(prev: Card[], r: Result): Card[] {
  const byId = new Map((r.cards ?? []).map((c) => [c.id, c]));
  const points = new Map<string, number>();
  for (const c of r.cards ?? []) if (c.customerId) points.set(pairKey(c.customerId, c.pointProductId), c.points);
  for (const p of r.points ?? []) points.set(pairKey(p.customerId, p.productId), p.points);
  const gone = new Set(r.deleted ?? []);
  return prev
    .filter((c) => !gone.has(c.id))
    .map((c) => {
      const next = byId.get(c.id) ?? c;
      const k = pairKey(next.customerId, next.pointProductId);
      return next.customerId && points.has(k) && points.get(k) !== next.points ? { ...next, points: points.get(k)! } : next;
    });
}

const errorText = (e: unknown) =>
  e instanceof ApiError
    ? e.code === "VALIDATION_ERROR" && Array.isArray(e.details) && e.details[0]?.message
      ? String(e.details[0].message)
      : e.message
    : "처리하지 못했습니다.";

/** 옮겨진 후기의 원래 상품: '상품명 #번호' */
const movedFromLabel = (p: { id: number; name: string }) => (p.name ? `'${p.name}' #${p.id}` : `상품 #${p.id}`);

/** 어떤 관리자에게 어떤 링크를 보여 줄지 (메뉴 권한) */
type Links = { member: boolean; product: boolean };

/**
 * 관리자 구매 후기 카드 목록 (후기 한 건 = 카드 한 장).
 * 모든 버튼은 API 로 바로 저장하고, 응답으로 받은 카드만 바꾼다 (목록을 다시 불러오지 않는다).
 * 별점과 내용은 고객이 남긴 그대로 둔다 (고치는 곳이 없다). 삭제는 휴지통으로 보낸다.
 */
export function ReviewCards({ initial, editable, links }: { initial: Card[]; editable: boolean; links: Links }) {
  const [cards, setCards] = useState(initial);
  const [picked, setPicked] = useState<number[]>([]);
  const [busy, setBusy] = useState<number[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [toast, setToast] = useState<{ msg: string; error?: boolean } | null>(null);
  const [lightbox, setLightbox] = useState<{ images: string[]; index: number } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // 사진 창이 다시 그려질 때마다 닫기 버튼으로 초점이 돌아가지 않게 같은 함수를 넘긴다
  const [closeLightbox] = useState(() => () => setLightbox(null));

  const say = (msg: string, error = false) => {
    setToast({ msg, error });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), error ? 4000 : 2200);
  };
  useEffect(() => () => clearTimeout(toastTimer.current), []);

  async function patch(id: number, body: Patch, ok: string) {
    setBusy((b) => [...b, id]);
    try {
      const r = await api<{ card: Card | null }>(`/api/admin/reviews/${id}`, { method: "PATCH", body });
      if (r.card) setCards((prev) => merge(prev, { cards: [r.card!] }));
      say(ok);
      return true;
    } catch (e) {
      say(errorText(e), true);
      return false;
    } finally {
      setBusy((b) => b.filter((x) => x !== id));
    }
  }

  async function bulk(action: BulkAction, ids: number[]) {
    if (!ids.length) return;
    if (ids.length > REVIEW_BULK_MAX) return say(`한 번에 ${REVIEW_BULK_MAX}개까지 처리할 수 있습니다.`, true);
    if (action === "delete" && !window.confirm(`후기 ${ids.length}개를 휴지통으로 보낼까요? 관리자 > 휴지통에서 복구할 수 있습니다.\n회원이 받은 후기 적립금은 회수됩니다.`)) return;
    if (action === "hide" && !window.confirm(`후기 ${ids.length}개를 숨길까요?\n회원이 받은 후기 적립금은 회수됩니다. (다시 노출하면 다시 드립니다)`)) return;
    setBulkBusy(true);
    setBusy((b) => [...b, ...ids]);
    try {
      const r = await api<Result & { n: number }>("/api/admin/reviews/bulk", { body: { ids, action } });
      setCards((prev) => merge(prev, r));
      setPicked((p) => p.filter((id) => !ids.includes(id)));
      const verb = { show: "노출했습니다", hide: "숨겼습니다", best: "베스트로 지정했습니다", unbest: "베스트를 해제했습니다", delete: "휴지통으로 보냈습니다" }[action];
      say(ids.length === 1 ? `후기를 ${verb}.` : `${ids.length}개 중 ${r.n}개를 ${verb}.`);
    } catch (e) {
      say(errorText(e), true);
    } finally {
      setBulkBusy(false);
      setBusy((b) => b.filter((x) => !ids.includes(x)));
    }
  }

  const all = cards.length > 0 && cards.every((c) => picked.includes(c.id));
  const toggle = (id: number) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  return (
    <div className="space-y-3">
      {editable && cards.length > 0 && (
        // 관리자 고정 머리줄(모바일 64px) 아래에 붙는 선택 처리 줄
        <div className="sticky top-[64px] z-10 flex flex-wrap items-center gap-1.5 rounded-xl border border-line bg-white/95 px-4 py-2.5 shadow-sm backdrop-blur lg:top-2">
          <label className="flex items-center gap-2 text-[13px] font-semibold text-ink">
            <input type="checkbox" checked={all} onChange={() => setPicked(all ? [] : cards.map((c) => c.id))} aria-label="이 쪽의 후기 모두 선택" />
            모두 선택
          </label>
          <span className="mr-auto text-[12px] text-sub" aria-live="polite">
            {picked.length}건 선택
          </span>
          <button type="button" disabled={bulkBusy || !picked.length} onClick={() => bulk("show", picked)} className={adminBtn.small}>
            승인·노출
          </button>
          <button type="button" disabled={bulkBusy || !picked.length} onClick={() => bulk("hide", picked)} className={adminBtn.small}>
            숨김
          </button>
          <button type="button" disabled={bulkBusy || !picked.length} onClick={() => bulk("best", picked)} className={adminBtn.small}>
            베스트 지정
          </button>
          <button type="button" disabled={bulkBusy || !picked.length} onClick={() => bulk("unbest", picked)} className={adminBtn.small}>
            베스트 해제
          </button>
          <button type="button" disabled={bulkBusy || !picked.length} onClick={() => bulk("delete", picked)} className={`${adminBtn.small} text-[#d93036]`}>
            삭제
          </button>
        </div>
      )}

      {cards.length === 0 ? (
        <p className="rounded-xl border border-line bg-white py-16 text-center text-[13px] text-sub">조건에 맞는 후기가 없습니다.</p>
      ) : (
        <ul className="space-y-3">
          {cards.map((c) => (
            <ReviewCardItem
              key={c.id}
              c={c}
              editable={editable}
              links={links}
              busy={busy.includes(c.id)}
              picked={picked.includes(c.id)}
              onPick={() => toggle(c.id)}
              onPatch={(body, ok) => patch(c.id, body, ok)}
              onDelete={() => bulk("delete", [c.id])}
              onHide={() => bulk("hide", [c.id])}
              onImage={(index) => setLightbox({ images: c.images, index })}
            />
          ))}
        </ul>
      )}

      {lightbox && <Lightbox images={lightbox.images} start={lightbox.index} onClose={closeLightbox} />}
      {toast && (
        <p
          role={toast.error ? "alert" : "status"}
          className={`fixed bottom-6 left-1/2 z-50 max-w-[90vw] -translate-x-1/2 rounded-full px-5 py-2.5 text-[13px] font-semibold text-white shadow-lg ${toast.error ? "bg-[#d93036]" : "bg-ink/90"}`}
        >
          {toast.msg}
        </p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- 카드 한 장

type ItemProps = {
  c: Card;
  editable: boolean;
  links: Links;
  busy: boolean;
  picked: boolean;
  onPick: () => void;
  onPatch: (body: Patch, ok: string) => Promise<boolean>;
  onDelete: () => void;
  onHide: () => void;
  onImage: (index: number) => void;
};

const tag = "rounded px-1.5 py-0.5 text-[11px] font-bold";

function ReviewCardItem({ c, editable, links, busy, picked, onPick, onPatch, onDelete, onHide, onImage }: ItemProps) {
  const [editing, setEditing] = useState(false);
  const faded = c.status !== "visible";
  const photo = c.images.length > 0;
  const historyHref = c.customerId ? reviewFilterHref(DEFAULT_REVIEW_FILTER, { customer: c.customerId }) : reviewFilterHref(DEFAULT_REVIEW_FILTER, { author: c.authorName });
  const togglePin = (to: 1 | -1) => onPatch({ pin: c.pin === to ? 0 : to }, c.pin === to ? "고정을 풀었습니다." : to === 1 ? "최상단에 고정했습니다." : "최하단에 배치했습니다.");
  const chars = [...c.content].length;

  return (
    <li
      className={`grid grid-cols-1 gap-4 rounded-xl border bg-white p-4 sm:grid-cols-[200px_minmax(0,1fr)] xl:grid-cols-[200px_minmax(0,1fr)_210px] ${picked ? "border-brand ring-1 ring-brand" : "border-line"}`}
      aria-busy={busy || undefined}
    >
      {/* 왼쪽: 선택 · 상품 */}
      <div className="flex gap-3 sm:block">
        {editable && <input type="checkbox" checked={picked} onChange={onPick} aria-label={`후기 #${c.id} 선택`} className="mt-1 sm:mb-2 sm:mt-0" />}
        <div className="flex min-w-0 gap-3 sm:block">
          {c.productImage ? (
            // eslint-disable-next-line @next/next/no-img-element -- 관리자 목록 썸네일
            <img src={thumbSrc(c.productImage)} alt="" loading="lazy" decoding="async" className="h-16 w-16 shrink-0 rounded-lg border border-line object-cover" />
          ) : (
            <span className="block h-16 w-16 shrink-0 rounded-lg border border-line bg-[#f4f4f5]" />
          )}
          <div className="min-w-0 sm:mt-2">
            <p className="break-all font-mono text-[11px] text-sub">{c.productCode || `#${c.productId}`}</p>
            <p className="mt-0.5 line-clamp-3 break-all text-[13px] font-semibold leading-5 text-ink" title={c.productName}>
              {c.productName}
            </p>
            {c.optionName && c.optionName !== "기본" && <p className="mt-0.5 truncate text-[12px] text-sub">{c.optionName}</p>}
            {c.productStatus !== "active" && <span className={`${tag} mt-1 inline-block bg-[#fff0f0] text-[#d93036]`}>{c.productStatus === "soldout" ? "품절" : "판매 안 함"}</span>}
            <p className="mt-1.5 flex flex-wrap gap-x-2.5 gap-y-1 text-[12px]">
              {links.product && (
                <Link href={`/admin/products/${c.productId}`} className="text-brand hover:underline">
                  상품 수정
                </Link>
              )}
              {c.customerId && links.member && (
                <Link href={`/admin/members/${c.customerId}#orders`} title="이 회원의 주문 내역 보기" className="text-brand hover:underline">
                  주문 보기
                </Link>
              )}
            </p>
          </div>
        </div>
      </div>

      {/* 가운데: 후기 */}
      <div className={`min-w-0 transition-opacity ${faded ? "opacity-55 focus-within:opacity-100 hover:opacity-100" : ""}`}>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]">
          <span className={`${tag} ${photo ? "bg-brand-soft text-brand" : "bg-[#f0f0f2] text-sub"}`}>{photo ? "사진" : "글"}</span>
          <b className="break-all text-ink">{c.authorName}</b>
          <span className="break-all text-[12px] text-sub">{c.customerId ? (c.memberWithdrawn ? "탈퇴 회원" : (c.memberLogin ?? `회원 #${c.customerId}`)) : "비회원"}</span>
          <Stars rating={c.rating} />
          <span className="text-[12px] text-sub">{fmtDate(c.createdAt)}</span>
          <CardMenu editable={editable} productId={c.productId} onEdit={() => setEditing((v) => !v)} onDelete={onDelete} />
        </div>

        {(c.isNew || c.best || c.pin !== 0 || c.status !== "visible" || c.source === "imported" || c.movedFrom) && (
          <div className="mt-2 flex flex-wrap gap-1">
            {c.isNew && <span className={`${tag} bg-[#e8f7ee] text-[#18794e]`}>NEW</span>}
            {c.best && <span className={`${tag} bg-brand text-white`}>BEST</span>}
            {c.pin === 1 && <span className={`${tag} bg-ink text-white`}>최상단 고정</span>}
            {c.pin === -1 && <span className={`${tag} bg-[#f0f0f2] text-ink`}>최하단 배치</span>}
            {c.status === "hidden" && <span className={`${tag} bg-[#fff0f0] text-[#d93036]`}>숨김</span>}
            {c.status === "pending" && <span className={`${tag} bg-[#fff4e5] text-[#b25e00]`}>승인 대기</span>}
            {c.source === "imported" && <span className={`${tag} border border-line text-sub`}>이전 쇼핑몰</span>}
            {c.movedFrom && (
              <span title={`${movedFromLabel(c.movedFrom)}에서 옮겨진 후기입니다. 이 상품의 구매 인증 후기로 집계되지 않습니다.`} className={`${tag} border border-line text-sub`}>
                옮겨짐
              </span>
            )}
          </div>
        )}

        {photo && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {c.images.map((src, i) => (
              <button
                key={src}
                type="button"
                onClick={() => onImage(i)}
                aria-label={`사진 ${i + 1} 크게 보기`}
                className="h-[84px] w-[84px] overflow-hidden rounded-md bg-[#f2f2f2] outline-offset-2 hover:opacity-90"
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- 회원 업로드 사진 */}
                <img src={thumbSrc(src)} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
              </button>
            ))}
          </div>
        )}

        <ReviewText text={c.content} />

        {editing && editable && <ReviewEdit key={`${c.productId}:${c.createdAt}`} c={c} busy={busy} onPatch={onPatch} onDone={() => setEditing(false)} />}

        <ReplyBox c={c} editable={editable} busy={busy} onSave={(reply, ok) => onPatch({ reply }, ok)} />

        <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-line pt-3">
          {editable && (
            <>
              <ToggleButton on={c.pin === 1} disabled={busy} onClick={() => togglePin(1)}>
                ⤒ 최상단 고정
              </ToggleButton>
              <ToggleButton on={c.pin === -1} disabled={busy} onClick={() => togglePin(-1)}>
                ⤓ 최하단 배치
              </ToggleButton>
              <ToggleButton on={c.best} disabled={busy} onClick={() => onPatch({ best: !c.best }, c.best ? "베스트를 해제했습니다." : "베스트로 지정했습니다.")}>
                ★ 베스트
              </ToggleButton>
            </>
          )}
          <span className="ml-auto text-[12px] text-sub">
            총 {chars.toLocaleString()}자 · 사진 {c.images.length}장
          </span>
        </div>
      </div>

      {/* 오른쪽: 번호 · 노출 상태 · 적립금 */}
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2 border-t border-line pt-3 sm:col-span-2 xl:col-span-1 xl:block xl:space-y-2.5 xl:border-l xl:border-t-0 xl:pl-4 xl:pt-0">
        <p className="text-[12px] text-sub">
          후기 번호 <b className="font-mono text-ink">#{c.id}</b>
        </p>
        <StatusButton status={c.status} disabled={!editable || busy} onClick={() => (c.status === "visible" ? onHide() : onPatch({ status: "visible" }, "후기를 노출했습니다."))} />
        <p className="text-[13px] font-semibold text-ink" title="같은 회원·같은 구매 상품의 후기 적립금은 한 번만 줍니다">
          {!c.customerId ? (
            <span className="font-normal text-sub">비회원 · 적립 없음</span>
          ) : c.points > 0 ? (
            `적립금 ${c.points.toLocaleString()}원 지급`
          ) : (
            <span className="font-normal text-sub">지급한 적립금 없음</span>
          )}
        </p>
        <p className="flex flex-wrap gap-x-2.5 gap-y-1 text-[12px]">
          {c.customerId && links.member && (
            <Link href={`/admin/members/${c.customerId}`} className="text-brand hover:underline">
              회원 정보
            </Link>
          )}
          <Link href={historyHref} className="text-brand hover:underline">
            작성 기록
          </Link>
        </p>
      </div>
    </li>
  );
}

function ToggleButton({ on, disabled, onClick, children }: { on: boolean; disabled: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex h-8 items-center rounded-md border px-2.5 text-[12px] font-semibold transition-colors disabled:opacity-50 ${on ? "border-brand bg-brand text-white" : "border-line bg-white text-ink hover:border-ink"}`}
    >
      {children}
    </button>
  );
}

function StatusButton({ status, disabled, onClick }: { status: Card["status"]; disabled: boolean; onClick: () => void }) {
  const look =
    status === "visible"
      ? { cls: "border-[#18794e] bg-[#e8f7ee] text-[#18794e] hover:bg-[#d9f2e3]", label: "노출 중 ✓" }
      : status === "pending"
        ? { cls: "border-[#b25e00] bg-[#fff4e5] text-[#b25e00] hover:bg-[#ffead0]", label: "승인 대기 — 승인·노출" }
        : { cls: "border-[#d93036] bg-[#fff0f0] text-[#d93036] hover:bg-[#ffe3e3]", label: "숨김 — 다시 노출" };
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      title={status === "visible" ? "누르면 숨깁니다" : "누르면 노출합니다"}
      className={`inline-flex h-9 w-full max-w-[200px] items-center justify-center rounded-lg border text-[13px] font-bold transition-colors disabled:cursor-default ${look.cls}`}
    >
      {look.label}
    </button>
  );
}

/** 바깥을 누르거나 Esc 를 누르면 닫히는 작은 메뉴 */
function useDismiss(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const on = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) close();
    };
    document.addEventListener("mousedown", on);
    document.addEventListener("keydown", on);
    return () => {
      document.removeEventListener("mousedown", on);
      document.removeEventListener("keydown", on);
    };
  }, [open, close]);
  return ref;
}

// ---------------------------------------------------------------- ⋯ 메뉴

function CardMenu({ editable, productId, onEdit, onDelete }: { editable: boolean; productId: number; onEdit: () => void; onDelete: () => void }) {
  const [open, setOpen] = useState(false);
  const [close] = useState(() => () => setOpen(false));
  const ref = useDismiss(open, close);
  const item = "block w-full px-3 py-2 text-left text-[13px] hover:bg-[#f5f5f7]";
  return (
    <div ref={ref} className="relative ml-auto">
      <button
        type="button"
        aria-label="후기 메뉴"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="grid h-8 w-8 place-items-center rounded-md text-[18px] leading-none text-sub hover:bg-[#f0f0f2] hover:text-ink"
      >
        ⋯
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-9 z-20 w-44 overflow-hidden rounded-lg border border-line bg-white py-1 shadow-lg">
          {editable && (
            <button
              type="button"
              role="menuitem"
              className={`${item} text-ink`}
              onClick={() => {
                setOpen(false);
                onEdit();
              }}
            >
              상품·작성일 바꾸기
            </button>
          )}
          <a role="menuitem" href={`/product/${productId}`} target="_blank" rel="noopener noreferrer" className={`${item} text-ink`} onClick={() => setOpen(false)}>
            상품 페이지 보기 ↗
          </a>
          {editable && (
            <button
              type="button"
              role="menuitem"
              className={`${item} text-[#d93036]`}
              onClick={() => {
                setOpen(false);
                onDelete();
              }}
            >
              삭제 (휴지통으로)
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- 본문 (4줄 넘으면 더보기)

function ReviewText({ text }: { text: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && !open) setLong(el.scrollHeight > el.clientHeight + 1);
  }, [text, open]);
  if (!text.trim()) return <p className="mt-3 text-[13px] text-sub">(글 없음)</p>;
  return (
    <div className="mt-3">
      <p ref={ref} className={`whitespace-pre-line break-words text-[14px] leading-6 text-ink ${open ? "" : "line-clamp-4"}`}>
        {text}
      </p>
      {(long || open) && (
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="mt-1 text-[12px] font-semibold text-sub underline-offset-2 hover:text-ink hover:underline">
          {open ? "접기" : "더보기"}
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- 답글

type Template = { label: string; text: string };
const TEMPLATE_KEY = "admin.reviewReplyTemplates";
const DEFAULT_TEMPLATES: Template[] = [
  { label: "감사", text: "{이름}님, 소중한 후기 남겨 주셔서 감사합니다. 앞으로도 만족하실 수 있는 상품으로 보답하겠습니다." },
  { label: "사진 감사", text: "{이름}님, 사진과 함께 후기 남겨 주셔서 감사합니다. 오래도록 잘 사용해 주세요." },
  {
    label: "불편 사과",
    text: "{이름}님, 이용에 불편을 드려 죄송합니다. 말씀해 주신 부분은 꼼꼼히 확인해 개선하겠습니다. 도움이 필요하시면 고객센터로 연락 주세요.",
  },
];

function loadTemplates(): Template[] {
  try {
    const raw = window.localStorage.getItem(TEMPLATE_KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : null;
    if (Array.isArray(list)) return list.filter((t): t is Template => typeof t?.label === "string" && typeof t?.text === "string");
  } catch {
    // 깨진 값이면 기본 문구
  }
  return DEFAULT_TEMPLATES;
}
function saveTemplates(list: Template[]) {
  try {
    window.localStorage.setItem(TEMPLATE_KEY, JSON.stringify(list));
  } catch {
    // 저장 공간을 못 쓰는 브라우저: 이번 화면에서만 쓴다
  }
}

function ReplyBox({ c, editable, busy, onSave }: { c: Card; editable: boolean; busy: boolean; onSave: (reply: string, ok: string) => Promise<boolean> }) {
  const [editing, setEditing] = useState(!c.reply);
  const [draft, setDraft] = useState(c.reply ?? "");
  const area = useRef<HTMLTextAreaElement>(null);

  // 내용만큼 늘어나는 칸
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [draft, editing]);

  async function save() {
    const text = draft.trim();
    if (text === (c.reply ?? "")) {
      if (c.reply) setEditing(false);
      return;
    }
    if (await onSave(text, text ? "답글을 저장했습니다." : "답글을 지웠습니다.")) setEditing(!text);
  }

  async function remove() {
    if (!window.confirm("답글을 삭제할까요?")) return;
    if (await onSave("", "답글을 지웠습니다.")) {
      setDraft("");
      setEditing(true);
    }
  }

  if (c.reply && !editing) {
    return (
      <div className="mt-3 rounded-lg bg-[#f5f5f7] p-3">
        <div className="flex items-center gap-2">
          <p className="text-[12px] font-bold text-ink">답글</p>
          {c.repliedAt && <span className="text-[11px] text-sub">{fmtDate(c.repliedAt)}</span>}
          {editable && (
            <span className="ml-auto flex gap-1">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setDraft(c.reply ?? "");
                  setEditing(true);
                }}
                className="rounded px-1.5 py-0.5 text-[12px] text-sub hover:bg-white hover:text-ink"
              >
                수정
              </button>
              <button type="button" disabled={busy} onClick={remove} className="rounded px-1.5 py-0.5 text-[12px] text-[#d93036] hover:bg-white">
                삭제
              </button>
            </span>
          )}
        </div>
        <p className="mt-1 whitespace-pre-line break-words text-[13px] leading-6 text-ink">{c.reply}</p>
      </div>
    );
  }
  if (!editable) return null;

  return (
    <div className="mt-3">
      <textarea
        ref={area}
        value={draft}
        maxLength={REPLY_MAX}
        rows={2}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            void save();
          }
        }}
        placeholder="답글 (고객에게 공개됩니다 · Ctrl+Enter 저장)"
        aria-label={`후기 #${c.id} 답글`}
        className="block max-h-[400px] min-h-[60px] w-full resize-none rounded-lg border border-line bg-white px-3 py-2 text-[13px] leading-6 text-ink outline-none placeholder:text-[#aaa] focus:border-ink"
      />
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
        <TemplateMenu name={c.maskedName} draft={draft} onPick={(t) => setDraft((d) => (d.trim() ? `${d.trimEnd()}\n${t}` : t).slice(0, REPLY_MAX))} />
        <span className="ml-auto text-[11px] tabular-nums text-sub">
          {draft.length.toLocaleString()} / {REPLY_MAX.toLocaleString()}
        </span>
        {c.reply && (
          <button
            type="button"
            onClick={() => {
              setDraft(c.reply ?? "");
              setEditing(false);
            }}
            className={adminBtn.small}
          >
            취소
          </button>
        )}
        <button type="button" disabled={busy || (!draft.trim() && !c.reply)} onClick={save} className={`${adminBtn.small} border-ink bg-ink text-white hover:bg-black`}>
          답글 저장
        </button>
      </div>
    </div>
  );
}

/** 자주 쓰는 답글 문구 (이 브라우저에만 저장). {이름} 은 고객 화면에 보이는 이름('김**')으로 바꾼다 */
function TemplateMenu({ name, draft, onPick }: { name: string; draft: string; onPick: (text: string) => void }) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<Template[]>([]);
  const [close] = useState(() => () => setOpen(false));
  const ref = useDismiss(open, close);

  function addCurrent() {
    const text = draft.trim();
    if (!text) return;
    const label = window.prompt("문구 이름", text.replace(/\s+/g, " ").slice(0, 14))?.trim();
    if (!label) return;
    // 지금 후기 작성자 이름은 {이름} 으로 되돌려 다른 후기에도 쓸 수 있게
    const next = [...list, { label: label.slice(0, 30), text: name ? text.split(name).join("{이름}") : text }];
    saveTemplates(next);
    setList(next);
  }
  function remove(i: number) {
    if (!window.confirm(`'${list[i].label}' 문구를 지울까요?`)) return;
    const next = list.filter((_, j) => j !== i);
    saveTemplates(next);
    setList(next);
  }

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          if (!open) setList(loadTemplates());
          setOpen((v) => !v);
        }}
        className={adminBtn.small}
      >
        자주 쓰는 문구 ▾
      </button>
      {open && (
        <div role="menu" className="absolute left-0 top-9 z-20 w-72 max-w-[80vw] overflow-hidden rounded-lg border border-line bg-white py-1 shadow-lg">
          {list.length === 0 && <p className="px-3 py-2 text-[12px] text-sub">저장한 문구가 없습니다.</p>}
          {list.map((t, i) => (
            <div key={`${t.label}-${i}`} className="flex items-start hover:bg-[#f5f5f7]">
              <button
                type="button"
                role="menuitem"
                title={t.text}
                onClick={() => {
                  onPick(fillReplyTemplate(t.text, name));
                  setOpen(false);
                }}
                className="min-w-0 flex-1 px-3 py-2 text-left"
              >
                <span className="block truncate text-[13px] font-semibold text-ink">{t.label}</span>
                <span className="block truncate text-[11px] text-sub">{t.text}</span>
              </button>
              <button type="button" aria-label={`'${t.label}' 문구 삭제`} onClick={() => remove(i)} className="px-2.5 py-2 text-[14px] text-sub hover:text-[#d93036]">
                ×
              </button>
            </div>
          ))}
          <button
            type="button"
            role="menuitem"
            disabled={!draft.trim()}
            onClick={addCurrent}
            className="block w-full border-t border-line px-3 py-2 text-left text-[12px] font-semibold text-brand hover:bg-[#f5f5f7] disabled:text-[#aaa]"
          >
            + 지금 쓴 답글을 문구로 저장
          </button>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- 상품 옮기기 · 작성일 바로잡기

type PickedProduct = { id: number; name: string; reviews: number };

/**
 * 연결 상품 옮기기 (모든 후기) + 작성일 바로잡기 (이전 쇼핑몰에서 가져온 후기만).
 * 구매 후기를 다른 상품으로 옮기면 그 상품의 구매 인증 후기로 집계되지 않는다 (원래 구매한 상품으로 되돌리면 다시 집계). 저장 전에 알린다.
 * 구매 후기의 작성일은 고객이 쓴 날 그대로 둔다 (날짜 칸을 보여 주지 않고, 서버도 거절한다).
 */
function ReviewEdit({ c, busy, onPatch, onDone }: { c: Card; busy: boolean; onPatch: ItemProps["onPatch"]; onDone: () => void }) {
  const canDate = c.source === "imported";
  const initialDate = kstYmd(new Date(c.createdAt));
  const today = kstYmd(new Date());
  const [date, setDate] = useState(initialDate);
  const [picking, setPicking] = useState(false);
  const [product, setProduct] = useState<PickedProduct | null>(null);
  const moved = product !== null && product.id !== c.productId;
  const dated = canDate && date !== initialDate;
  /** 구매 후기를 원래 구매한 상품으로 되돌리는가 */
  const restoring = moved && c.movedFrom?.id === product.id;
  const moveNote = !moved || c.source !== "purchase" ? "" : restoring ? "원래 구매한 상품으로 되돌리면 다시 구매 인증 후기로 집계됩니다." : "다른 상품으로 옮기면 구매 인증 후기로 집계되지 않습니다.";

  async function save() {
    if (canDate && !date) return;
    if (moved && moveNote && !window.confirm(`후기를 '${product.name}' 상품으로 옮길까요?\n${moveNote}${c.customerId ? "\n회원 후기 적립금은 원래 구매한 상품 기준 그대로 둡니다." : ""}`)) return;
    if (await onPatch({ ...(dated && { date }), ...(moved && { productId: product.id }) }, "후기를 수정했습니다.")) onDone();
  }

  const row = "grid items-start gap-2 md:grid-cols-[72px_1fr]";
  const label = "pt-1.5 text-[12px] font-semibold text-ink";
  return (
    <div className="mt-3 space-y-2.5 rounded-lg border border-line bg-[#fcfcfd] p-3">
      {canDate && (
        <div className={row}>
          <label htmlFor={`review-${c.id}-date`} className={label}>
            작성일
          </label>
          <div>
            <input id={`review-${c.id}-date`} type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} className={`${adminInput} h-9 w-44`} />
            <p className="mt-1 text-[12px] text-sub">이전 쇼핑몰에서 잘못 들어온 날짜를 원래 작성일로 바로잡을 때만 씁니다.</p>
          </div>
        </div>
      )}
      <div className={row}>
        <p className={label}>상품</p>
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2 pt-1 text-[13px]">
            {moved ? (
              <>
                <span className="break-all text-sub line-through">{c.productName}</span>
                <span aria-hidden>→</span>
                <span className="break-all font-semibold text-ink">
                  {product.name} #{product.id}
                </span>
                <button type="button" onClick={() => setProduct(null)} className={adminBtn.small}>
                  되돌리기
                </button>
              </>
            ) : (
              <>
                <span className="break-all font-semibold text-ink">
                  {c.productName} #{c.productId}
                </span>
                <button type="button" onClick={() => setPicking((v) => !v)} aria-expanded={picking} className={adminBtn.small}>
                  {picking ? "닫기" : "상품 바꾸기"}
                </button>
              </>
            )}
          </div>
          {c.movedFrom && !moved && <p className="text-[12px] leading-5 text-sub">{movedFromLabel(c.movedFrom)}에서 옮겨진 후기입니다. 이 상품의 구매 인증 후기로 집계되지 않으며, 원래 상품으로 되돌리면 다시 집계됩니다.</p>}
          {moveNote && <p className="text-[12px] font-semibold leading-5 text-ink">{moveNote}</p>}
          {picking && !moved && (
            <SearchPick<PickedProduct>
              endpoint="/api/admin/reviews"
              placeholder="상품명·상품코드·번호로 검색"
              render={(p) => `${p.name} #${p.id} · 후기 ${p.reviews}`}
              disabledIds={[c.productId]}
              onPick={(p) => {
                setProduct(p);
                setPicking(false);
              }}
            />
          )}
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onDone} className={adminBtn.small}>
          닫기
        </button>
        <button type="button" disabled={busy || (canDate && !date) || (!dated && !moved)} onClick={save} className={`${adminBtn.small} border-ink bg-ink text-white hover:bg-black`}>
          {busy ? "저장 중…" : canDate ? "작성일·상품 저장" : "상품 저장"}
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- 사진 크게 보기

function Lightbox({ images, start, onClose }: { images: string[]; start: number; onClose: () => void }) {
  const [i, setI] = useState(start);
  const closeRef = useRef<HTMLButtonElement>(null);
  const n = images.length;
  const go = (d: number) => setI((x) => (x + d + n) % n);
  useEffect(() => {
    closeRef.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowLeft") setI((x) => (x - 1 + n) % n);
      else if (e.key === "ArrowRight") setI((x) => (x + 1) % n);
    };
    document.addEventListener("keydown", key);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", key);
      document.body.style.overflow = overflow;
    };
  }, [n, onClose]);
  const arrow = "absolute top-1/2 grid h-12 w-12 -translate-y-1/2 place-items-center rounded-full bg-white/15 text-[22px] text-white hover:bg-white/30";
  return (
    <div role="dialog" aria-modal="true" aria-label="후기 사진" className="fixed inset-0 z-[60] grid place-items-center bg-black/85 p-4" onClick={(e) => e.target === e.currentTarget && onClose()}>
      {/* eslint-disable-next-line @next/next/no-img-element -- 회원 업로드 사진 */}
      <img src={images[i]} alt={`후기 사진 ${i + 1}`} className="max-h-[85dvh] max-w-[90vw] rounded-lg object-contain" />
      <p className="absolute bottom-5 left-1/2 -translate-x-1/2 rounded-full bg-black/60 px-3 py-1 text-[13px] font-semibold tabular-nums text-white">
        {i + 1} / {n}
      </p>
      <button ref={closeRef} type="button" aria-label="닫기" onClick={onClose} className="absolute right-4 top-4 grid h-10 w-10 place-items-center rounded-full bg-white/15 text-[20px] text-white hover:bg-white/30">
        ×
      </button>
      {n > 1 && (
        <>
          <button type="button" aria-label="이전 사진" onClick={() => go(-1)} className={`${arrow} left-4`}>
            ‹
          </button>
          <button type="button" aria-label="다음 사진" onClick={() => go(1)} className={`${arrow} right-4`}>
            ›
          </button>
        </>
      )}
    </div>
  );
}
