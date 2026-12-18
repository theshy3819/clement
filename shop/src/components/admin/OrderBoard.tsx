"use client";

// 주문 목록 + 일괄 처리
// - 입금전: 입금(바로 준비로) / 취소. '체크하면 바로 입금'을 켜면 줄을 체크하는 즉시 그 주문만 입금 처리한다.
// - 배송준비중: 준비(입금 건만) / 배송(택배사·송장 입력한 건).
//   상품이 2개 이상인 주문은 상품 왼쪽 체크박스로 이번에 나가는 상품만 골라 출고할 수 있다 (상품별 부분 출고).
//   고른 상품만 '배송'이 되고 주문은 '준비'로 남아, 남은 상품은 다음 운송장으로 보낸다. 하나도 고르지 않으면 주문 전체 출고.
// - 배송중: 완료. 부분 출고 주문은 이미 나간 상품만 완료.
// - 취소: 조회 + [취소 철회].
// - 주문 상세목록(view="list"): 금액 칸·누적주문수·합계 줄이 더 붙고, 머리글을 눌러 정렬한다.
// 넓은 화면은 표, 좁은 화면(휴대폰)은 주문 한 건이 카드 한 장이다. 카드에는 그 주문만 바로 처리하는 버튼이 있다.
// 모든 일괄 처리는 누르기 전에 건수·대상·제외 사유를 확인창으로 보여 주고, 끝나면 성공·실패 건수와 실패 사유를 보여 준다.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { won } from "@/lib/format";
import { api, ApiError } from "@/lib/client/api";
import { thumbSrc } from "@/lib/image";
import { trackUrlFor } from "@/lib/track-url";
import {
  BULK_LABEL,
  canBulk,
  isPartial,
  isSentItem,
  isWaitItem,
  outcomeText,
  planBulk,
  sentGroups,
  type BoardItem,
  type BulkOutcome,
  type BulkPlan,
  type BulkTo,
  type ShipDraft,
} from "@/lib/admin-order-board";
import { adminStatusLabel, isCard, paymentMethodLabel, type ItemStatus, type OrderStatus, type PaymentMethod } from "@/lib/shop-types";
import CancelWithdrawButton from "./CancelWithdrawButton";
import Modal from "./Modal";
import RecipientCopy from "./RecipientCopy";
import { adminBtn, adminInput, ExchangeTag, fmtDate, fmtPhone, OrderStatusBadge } from "./ui";
import { STORAGE } from "@/lib/app-keys";

export type { BulkTo };
export type OrderBoardView = "all" | "wait" | "ready" | "shipping" | "done" | "cancel" | "list";
type SortKey = "created" | "total" | "receipt" | "cancel" | "misu";

type Row = {
  orderNo: string;
  status: OrderStatus;
  customerId: number | null;
  memberLabel: string | null;
  orderCount: number;
  ordererName: string;
  ordererPhone: string;
  recipientName: string;
  recipientPhone: string;
  zipcode: string;
  address1: string;
  address2: string;
  deliveryMemo: string;
  customsCode: string;
  paymentMethod: string;
  depositorName: string | null;
  bankAccount: string;
  total: number;
  couponDiscount: number;
  receiptPrice: number;
  cancelPrice: number;
  refundPrice: number;
  misu: number;
  refundNeeded: boolean;
  payIssue: string | null;
  /** 옵션을 바꾼 적이 있는 주문 */
  optionChanged: boolean;
  carrier: string | null;
  trackingNo: string | null;
  createdAt: string;
  paidAt: string | null;
  shippedAt: string | null;
  expiresAt: string;
  itemCount: number;
  items: BoardItem[];
};

type Props = {
  view: OrderBoardView;
  rows: Row[];
  /** 이 화면에서 할 수 있는 일괄 처리 (권한이 없으면 빈 배열) */
  actions: BulkTo[];
  carriers: string[];
  defaultCarrier: string;
  canWrite: boolean;
  /** 주문 상세목록: 머리글 정렬 주소와 지금 정렬 */
  sort?: { key: string; dir: "asc" | "desc"; links: Record<SortKey, string> };
  /** 주문 상세목록: 조건에 맞는 주문 전체의 합계 */
  sums?: { total: number; receipt: number; cancel: number; coupon: number; misu: number };
};

// '체크하면 바로 입금' 스위치는 켜 둔 상태를 브라우저에 기억한다
const MEMO = STORAGE.adminDepositInstant;
const subscribeInstant = (cb: () => void) => {
  window.addEventListener("storage", cb);
  window.addEventListener(MEMO, cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener(MEMO, cb);
  };
};
const readInstant = () => {
  try {
    return localStorage.getItem(MEMO) === "1";
  } catch {
    return false;
  }
};
const writeInstant = (on: boolean) => {
  try {
    localStorage.setItem(MEMO, on ? "1" : "0");
  } catch {
    /* 저장이 막힌 브라우저에서는 기억하지 않는다 */
  }
  window.dispatchEvent(new Event(MEMO));
};

type BulkResult = { done: number; failed: { orderNo: string; message: string }[] };

/** 운송장번호. 택배사 배송조회 주소가 있으면 새 창으로 여는 링크 (배송 현황을 보고 배송완료 처리하려고) */
function TrackNo({ carrier, no, block = true }: { carrier: string | null; no: string; block?: boolean }) {
  // 서버와 같은 함수를 쓴다: 택배사가 다른 표기(한진택배, cj 등)로 저장돼 있어도 찾고, 조회 주소에는 숫자·영문만 넣는다
  const href = trackUrlFor(carrier, no);
  const cls = `font-mono${block ? " block" : ""}`;
  if (!href) return <span className={`${cls} text-ink`}>{no}</span>;
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      title={`${carrier} 배송조회 (새 창)`}
      className={`${cls} w-fit text-brand underline underline-offset-2 hover:text-ink`}
    >
      {no}
    </a>
  );
}

/** 운송장 칸에서 Enter 를 누르면 다음 주문의 운송장 칸으로 간다 (송장을 연달아 찍거나 붙여 넣을 때) */
function nextTrackInput(e: KeyboardEvent<HTMLInputElement>) {
  if (e.key !== "Enter") return;
  e.preventDefault();
  const all = [...document.querySelectorAll<HTMLInputElement>("input[data-track]")].filter((el) => el.offsetParent !== null);
  all[all.indexOf(e.currentTarget) + 1]?.focus();
}

const misuTone = (v: number) => (v > 0 ? "text-[#b25e00]" : v < 0 ? "text-[#d93036]" : "text-sub");
const chip = "rounded px-1 py-0.5 text-[11px] font-bold whitespace-nowrap";

export default function OrderBoard({ view, rows, actions, carriers, defaultCarrier, canWrite, sort, sums }: Props) {
  const router = useRouter();
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [ship, setShip] = useState<Record<string, ShipDraft>>({});
  /** 이번에 나가는 상품 (주문상품 번호). 상품별 부분 출고 */
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  /** 누르기 전에 걸러진 안내 (대상 없음 등). orderNo 가 있으면 그 주문 카드 안에 보여 준다 */
  const [error, setError] = useState<{ orderNo?: string; text: string } | null>(null);
  /** 확인창에 띄운 처리 계획 */
  const [pending, setPending] = useState<BulkPlan | null>(null);
  /** 마지막 일괄 처리 결과. inModal 이면 확인창 자리에 결과를 보여 주는 중 */
  const [outcome, setOutcome] = useState<(BulkOutcome & { ok: boolean; inModal: boolean }) | null>(null);
  // 체크 즉시 입금: 줄마다 처리 결과
  const [rowState, setRowState] = useState<Record<string, { state: "busy" | "done" | "fail"; text: string }>>({});
  const instantOn = useSyncExternalStore(subscribeInstant, readInstant, () => false);

  const isList = view === "list";
  const canInstant = view === "wait" && actions.includes("paid");
  const instant = canInstant && instantOn;
  const showShip = view === "ready" || view === "shipping" || view === "done" || isList;
  const showAddr = showShip;
  const canShip = actions.includes("shipped");
  const amountCols = isList ? 5 : 3;
  const colCount = (actions.length ? 1 : 0) + 3 + (showShip ? 1 : 0) + (view === "wait" ? 1 : 0) + amountCols + 3;

  /** 이 주문에 지금 운송장을 넣어 출고할 수 있는가 (배송중 화면에 함께 보이는 부분 출고 주문은 거기서는 입력하지 않는다) */
  const editable = (r: Row) => canShip && canBulk("shipped", r);
  /** 상품이 둘 이상인 주문은 남은 상품이 하나뿐이어도 상품 체크박스를 보여 준다 */
  const pickable = (r: Row) => editable(r) && r.items.length > 1 && r.items.some(isWaitItem);
  // 이미 일부 나간 주문은 다음 운송장을 새로 넣도록 칸을 비운다
  const shipOf = (r: Row): ShipDraft => ship[r.orderNo] ?? { carrier: r.carrier || defaultCarrier, trackingNo: isPartial(r) ? "" : (r.trackingNo ?? ""), shippedAt: "" };
  const setShipOf = (r: Row, patch: Partial<ShipDraft>) => setShip((m) => ({ ...m, [r.orderNo]: { ...shipOf(r), ...patch } }));
  const selectable = rows.filter((r) => rowState[r.orderNo]?.state !== "done");
  const allOn = selectable.length > 0 && selectable.every((r) => checked.has(r.orderNo));
  const thenPrepare = view === "wait";

  const setCheck = (r: Row, on: boolean) => {
    setChecked((s) => {
      const n = new Set(s);
      if (on) n.add(r.orderNo);
      else n.delete(r.orderNo);
      return n;
    });
    // 주문 체크를 풀면 고른 상품도 푼다
    if (!on) {
      const ids = new Set(r.items.map((it) => it.id));
      setPicked((s) => new Set([...s].filter((id) => !ids.has(id))));
    }
  };

  /** 상품을 고르면 그 주문도 체크한다 */
  const pick = (r: Row, id: number, on: boolean) => {
    setPicked((s) => {
      const n = new Set(s);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });
    if (on) setChecked((s) => new Set(s).add(r.orderNo));
  };

  /** 입금전 관리: 체크한 그 주문 하나를 바로 입금 → 준비 */
  async function depositNow(no: string) {
    setRowState((m) => ({ ...m, [no]: { state: "busy", text: "처리 중…" } }));
    try {
      const res = await api<BulkResult>("/api/admin/orders/bulk", { body: { to: "paid", orderNos: [no], thenPrepare: true } });
      if (res.done > 0) setRowState((m) => ({ ...m, [no]: { state: "done", text: "입금 완료 → 배송 준비중" } }));
      else setRowState((m) => ({ ...m, [no]: { state: "fail", text: res.failed[0]?.message ?? "처리하지 못했습니다." } }));
    } catch (e) {
      const text = e instanceof ApiError ? e.message : "처리하지 못했습니다. 로그인이 풀렸을 수 있습니다. 새로고침 후 다시 해 주세요.";
      setRowState((m) => ({ ...m, [no]: { state: "fail", text } }));
    }
  }

  function onCheck(r: Row, on: boolean) {
    if (instant && on) {
      if (rowState[r.orderNo]?.state !== "busy") void depositNow(r.orderNo);
      return;
    }
    setCheck(r, on);
  }

  /** 확인창 열기. only 를 주면 그 주문 한 건만 (카드의 버튼) */
  function ask(to: BulkTo, only?: string) {
    setOutcome(null);
    const plan = planBulk({
      to,
      rows,
      selected: only ? [only] : checked,
      thenPrepare,
      shipOf,
      picked,
      // 목록 위 [배송]: 송장을 입력한 줄은 체크하지 않아도 대상으로 본다
      includeTyped: !only,
    });
    if ("error" in plan) return setError({ orderNo: only, text: plan.error });
    setError(null);
    setPending(plan);
  }

  async function runPending() {
    if (!pending) return;
    const plan = pending;
    setBusy(true);
    try {
      const res = await api<BulkResult>("/api/admin/orders/bulk", { body: plan.body });
      // 실패한 주문은 다시 시도할 수 있게 체크·입력값을 남기고, 끝난 주문은 지운다
      const failedNos = new Set(res.failed.map((f) => f.orderNo));
      const keepIds = new Set(rows.filter((r) => failedNos.has(r.orderNo)).flatMap((r) => r.items.map((it) => it.id)));
      setChecked(failedNos);
      setPicked((s) => new Set([...s].filter((id) => keepIds.has(id))));
      setShip((m) => Object.fromEntries(Object.entries(m).filter(([no]) => failedNos.has(no))));
      setRowState({});
      setOutcome({ label: plan.label, done: res.done, failed: res.failed, skipped: plan.skipped, ok: res.failed.length === 0, inModal: true });
      setPending(null);
      router.refresh();
    } catch (e) {
      setPending(null);
      setOutcome({
        label: plan.label,
        done: 0,
        failed: [{ orderNo: "", message: e instanceof ApiError ? e.message : "처리하지 못했습니다. 로그인이 풀렸을 수 있습니다. 새로고침 후 다시 해 주세요." }],
        skipped: [],
        ok: false,
        inModal: true,
      });
    } finally {
      setBusy(false);
    }
  }

  // ---------------------------------------------------------------- 표·카드가 같이 쓰는 조각

  const shipInputs = (o: Row, wide: boolean) => {
    const s = shipOf(o);
    const partial = isPartial(o);
    const h = wide ? "h-11" : "h-9";
    return (
      <div className={wide ? "grid grid-cols-2 gap-1.5" : "flex w-[160px] flex-col gap-1"}>
        <select aria-label={`${o.orderNo} 택배사`} disabled={!canWrite} value={s.carrier} onChange={(e) => setShipOf(o, { carrier: e.target.value })} className={`${adminInput} ${h} px-2`}>
          {/* 설정에서 지운 택배사가 주문에 남아 있어도 고른 값이 보이게 */}
          {!carriers.includes(s.carrier) && <option>{s.carrier}</option>}
          {carriers.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <input
          data-track
          aria-label={`${o.orderNo} 운송장번호`}
          disabled={!canWrite}
          inputMode="text"
          autoComplete="off"
          enterKeyHint="next"
          value={s.trackingNo}
          onChange={(e) => setShipOf(o, { trackingNo: e.target.value.replace(/[^0-9A-Za-z-]/g, "") })}
          onKeyDown={nextTrackInput}
          placeholder={partial ? "다음 운송장번호" : "운송장번호"}
          className={`${adminInput} ${h}`}
        />
        <input
          type="datetime-local"
          aria-label={`${o.orderNo} 배송일시 (비우면 지금)`}
          title="배송일시 (비우면 지금)"
          disabled={!canWrite}
          value={s.shippedAt}
          onChange={(e) => setShipOf(o, { shippedAt: e.target.value })}
          className={`${adminInput} ${h} px-2 text-[12px] ${wide ? "col-span-2" : ""}`}
        />
        {sentGroups(o.items).map((g) => (
          <span key={`${g.carrier}|${g.trackingNo}`} className={`text-[12px] text-[#18794e] ${wide ? "col-span-2" : ""}`}>
            {g.delivered ? "배송완료" : "출고됨"} · {g.carrier} <TrackNo carrier={g.carrier} no={g.trackingNo} block={false} />
          </span>
        ))}
      </div>
    );
  };

  /** 운송장 정보: 입력칸(출고 전) 또는 나간 운송장 */
  const shipInfo = (o: Row, wide: boolean) => {
    if (editable(o)) return shipInputs(o, wide);
    const sent = sentGroups(o.items);
    const partial = isPartial(o);
    if (sent.length > 1 || (sent.length > 0 && partial)) {
      // 운송장이 여러 개 (상품별 출고)
      return (
        <div className={`space-y-1.5 text-[12px] text-ink ${wide ? "" : "w-[170px]"}`}>
          {sent.map((g) => (
            <div key={`${g.carrier}|${g.trackingNo}`} className="border-b border-dotted border-line pb-1.5 last:border-0">
              {g.carrier}
              <TrackNo carrier={g.carrier} no={g.trackingNo} />
              <span className="block text-sub">
                {fmtDate(g.shippedAt)}
                {g.delivered && " · 배송완료"}
              </span>
              <span className="block text-sub [overflow-wrap:anywhere]">{g.names.join(", ")}</span>
            </div>
          ))}
          {partial && <span className={`inline-block bg-[#f4f4f5] text-sub ${chip}`}>남은 상품 준비중</span>}
        </div>
      );
    }
    if (o.trackingNo) {
      return (
        <div className="text-[13px]">
          <span className="block text-ink">{o.carrier}</span>
          <TrackNo carrier={o.carrier} no={o.trackingNo} />
          {o.shippedAt && <span className="block text-[12px] text-sub">{fmtDate(o.shippedAt)}</span>}
        </div>
      );
    }
    return <span className="text-[12px] text-sub">입력 전</span>;
  };

  const itemList = (o: Row) => {
    if (o.items.length === 0) return <span className="text-sub">-</span>;
    const partial = isPartial(o);
    const canPick = pickable(o);
    return (
      <ul className="space-y-1.5">
        {o.items.map((it) => (
          <li key={it.id} className="flex items-start gap-2">
            {canPick &&
              (isWaitItem(it) ? (
                <input
                  type="checkbox"
                  aria-label={`${it.name} 이 상품만 출고`}
                  title="이 상품만 출고"
                  className="mt-3 h-4 w-4 shrink-0"
                  checked={picked.has(it.id)}
                  onChange={(e) => pick(o, it.id, e.target.checked)}
                />
              ) : (
                <span className="w-4 shrink-0" />
              ))}
            <span className="h-10 w-10 shrink-0 overflow-hidden rounded border border-line bg-[#f7f7f7]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {it.image && <img src={thumbSrc(it.image)} alt="" loading="lazy" className="h-full w-full object-cover" />}
            </span>
            <span className="min-w-0 [overflow-wrap:anywhere]">
              {it.name}
              {it.option && it.option !== it.name && <span className="ml-1 text-[12px] text-sub">{it.option}</span>}
              <span className="ml-1 whitespace-nowrap">{it.qty}개</span>
              {it.role === "new" && <ExchangeTag role="new" />}
              {partial && isSentItem(it) ? (
                <span className={`ml-1.5 bg-[#e9f8ef] text-[#18794e] ${chip}`}>
                  {it.status === "delivered" ? "배송완료" : "출고됨"}
                  {it.trackingNo ? ` · ${it.trackingNo}` : ""}
                </span>
              ) : partial && isWaitItem(it) ? (
                <span className={`ml-1.5 bg-[#f4f4f5] text-sub ${chip}`}>미출고</span>
              ) : (
                // 주문과 상태가 다른 상품만 표시 (부분 취소·반품·품절·교환)
                adminStatusLabel[it.status as ItemStatus] !== adminStatusLabel[o.status] && (
                  <span className="ml-1.5 align-middle">
                    <OrderStatusBadge status={it.status as ItemStatus} />
                  </span>
                )
              )}
            </span>
          </li>
        ))}
      </ul>
    );
  };

  /** 상태 아래에 붙는 표시들 */
  const flags = (o: Row, inline: boolean) => {
    const cls = inline ? "text-[12px]" : "mt-1 block text-[12px]";
    return (
      <>
        {isPartial(o) && <span className={`${cls} font-semibold text-[#18794e]`}>부분 출고</span>}
        {o.optionChanged && <span className={`${cls} font-bold text-[#6b3fc4]`}>옵션 변경</span>}
        {o.refundNeeded && <span className={`${cls} font-bold text-[#d93036]`}>환불 필요</span>}
        {o.payIssue && <span className={`${cls} font-bold text-[#d93036]`}>결제 확인 필요</span>}
      </>
    );
  };

  const overdueOf = (o: Row) => o.status === "pending_payment" && o.paymentMethod === "bank" && new Date(o.expiresAt) < new Date();
  const methodOf = (o: Row) => paymentMethodLabel[o.paymentMethod as PaymentMethod] ?? o.paymentMethod;
  const withdrawable = (o: Row) => view === "cancel" && canWrite && o.status === "cancelled";

  const th = "px-3 py-3 font-semibold whitespace-nowrap";
  const sortTh = (key: SortKey, label: string, right = true) => (
    <th className={`${th} ${right ? "text-right" : ""}`} aria-sort={sort?.key === key ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}>
      {sort ? (
        <Link href={sort.links[key]} className="hover:text-ink">
          {label}
          {sort.key === key && <span aria-hidden> {sort.dir === "asc" ? "▲" : "▼"}</span>}
        </Link>
      ) : (
        label
      )}
    </th>
  );
  const money = "px-3 py-3 text-right whitespace-nowrap";
  const actionText = (a: BulkTo) => `${BULK_LABEL[a]}${a === "paid" && thenPrepare ? " → 준비" : ""}`;

  return (
    <div className={`space-y-3 ${actions.length > 0 ? "pb-28 lg:pb-0" : ""}`}>
      {actions.length > 0 && (
        // 넓은 화면: 목록 위에 붙어 다니는 줄. 좁은 화면: 화면 아래에 고정 (엄지로 누르기 쉽게, 위쪽 메뉴 줄과 겹치지 않게)
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white px-3 pt-2.5 pb-[max(10px,env(safe-area-inset-bottom))] shadow-[0_-4px_16px_rgba(0,0,0,0.06)] lg:sticky lg:inset-x-auto lg:top-0 lg:bottom-auto lg:z-10 lg:rounded-xl lg:border lg:px-4 lg:py-3 lg:shadow-none">
          {error && !error.orderNo && (
            <p role="alert" className="mb-2 rounded-lg bg-[#fff0f0] px-3 py-2 text-[13px] text-[#d93036]">
              {error.text}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {!instant && (
              <label className="flex items-center gap-1.5 text-[13px] text-ink lg:hidden">
                <input
                  type="checkbox"
                  className="h-5 w-5"
                  checked={allOn}
                  onChange={(e) => setChecked(e.target.checked ? new Set(selectable.map((r) => r.orderNo)) : new Set())}
                />
                전체
              </label>
            )}
            <span className="text-[13px] text-sub" aria-live="polite">
              선택 {checked.size}건
            </span>
            {actions.map((a) => (
              <button key={a} type="button" disabled={busy} onClick={() => ask(a)} className={`${a === "cancelled" ? adminBtn.danger : adminBtn.primary} max-lg:h-11`}>
                {actionText(a)}
              </button>
            ))}
            {canInstant && (
              <label className={`flex items-center gap-1.5 text-[13px] lg:ml-2 ${instantOn ? "font-bold text-[#d6336c]" : "text-ink"}`}>
                <input type="checkbox" checked={instantOn} onChange={(e) => writeInstant(e.target.checked)} />
                체크하면 바로 입금
                {instantOn && <span className="hidden text-[12px] font-normal lg:inline">← 켜져 있음: 주문을 체크하는 즉시 입금 처리됩니다</span>}
              </label>
            )}
            {canShip && <span className="hidden text-[12px] text-sub lg:inline">송장을 입력한 줄은 체크하지 않아도 [배송]에 포함됩니다. 상품 왼쪽을 체크하면 그 상품만 먼저 출고합니다.</span>}
          </div>
        </div>
      )}

      {outcome && !outcome.inModal && (
        <div role="status" className={`rounded-xl border px-4 py-3 text-[13px] ${outcome.ok ? "border-[#bfe5cd] bg-[#e9f8ef] text-[#18794e]" : "border-[#f3c4c6] bg-[#fff8f8] text-[#d93036]"}`}>
          <div className="flex items-start justify-between gap-3">
            <p className="font-bold">{outcomeText(outcome)}</p>
            <button type="button" onClick={() => setOutcome(null)} className="shrink-0 text-[12px] underline underline-offset-2">
              닫기
            </button>
          </div>
          <OutcomeLists outcome={outcome} />
        </div>
      )}

      {/* ---------------------------------------------------------------- 좁은 화면: 카드 */}
      <ul className="space-y-2.5 lg:hidden">
        {rows.map((o) => {
          const rs = rowState[o.orderNo];
          const tone = rs?.state === "done" ? "border-[#bfe5cd] bg-[#f3fbf6] opacity-60" : checked.has(o.orderNo) ? "border-brand bg-brand-soft/40" : "border-line bg-white";
          const mine = actions.filter((a) => canBulk(a, o));
          return (
            <li key={o.orderNo} className={`rounded-xl border p-3.5 text-[13px] ${tone}`}>
              <div className="flex items-start gap-2.5">
                {actions.length > 0 && (
                  <input
                    type="checkbox"
                    aria-label={`${o.orderNo} 선택`}
                    className="mt-0.5 h-5 w-5 shrink-0"
                    disabled={rs?.state === "busy" || rs?.state === "done"}
                    checked={checked.has(o.orderNo) || rs?.state === "busy"}
                    onChange={(e) => onCheck(o, e.target.checked)}
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <Link href={`/admin/orders/${o.orderNo}`} className="font-mono text-[14px] font-semibold text-ink underline-offset-2 hover:underline">
                      {o.orderNo}
                    </Link>
                    <OrderStatusBadge status={o.status} />
                    {flags(o, true)}
                  </div>
                  <p className="mt-0.5 text-[12px] text-sub">
                    {fmtDate(o.createdAt)} · <span className={isCard(o.paymentMethod) ? "text-[#1764c0]" : ""}>{methodOf(o)}</span>
                  </p>
                </div>
                <Link href={`/admin/orders/${o.orderNo}`} className={`${adminBtn.small} shrink-0`}>
                  상세
                </Link>
              </div>
              {rs && (
                <p role="status" className={`mt-2 text-[12px] ${rs.state === "done" ? "text-[#2b8a3e]" : rs.state === "fail" ? "text-[#c92a2a]" : "text-sub"}`}>
                  {rs.text}
                </p>
              )}

              <p className="mt-2.5 text-ink">
                {o.ordererName} <span className="text-sub">· {fmtPhone(o.ordererPhone)}</span>
                {o.customerId ? (
                  <Link href={`/admin/members/${o.customerId}`} className="block truncate text-[12px] text-[#3a6ea5]">
                    {o.memberLabel}
                    {isList && ` · 누적 주문 ${o.orderCount.toLocaleString()}건`}
                  </Link>
                ) : (
                  <span className="block text-[12px] text-[#3a6ea5]">비회원</span>
                )}
              </p>
              {(view === "wait" || o.paymentMethod === "bank") && (
                <p className="mt-1 text-[12px] text-sub">
                  입금자 <b className="font-semibold text-ink">{o.depositorName || "-"}</b>
                  {o.status === "pending_payment" && o.paymentMethod === "bank" && <span className={overdueOf(o) ? "font-bold text-[#d93036]" : ""}> · 기한 {fmtDate(o.expiresAt)}</span>}
                </p>
              )}

              <div className="mt-2.5 border-t border-dotted border-line pt-2.5 text-ink">
                {itemList(o)}
                {o.itemCount > 1 && <span className="mt-1 block text-[12px] text-sub">총 {o.itemCount}개</span>}
                {pickable(o) && <span className="mt-1 block text-[12px] text-sub">상품을 체크하면 그 상품만 먼저 출고합니다.</span>}
              </div>

              <dl className="mt-2.5 grid grid-cols-3 gap-2 rounded-lg bg-[#fafafa] px-3 py-2 text-[12px]">
                <div>
                  <dt className="text-sub">주문금액</dt>
                  <dd className="font-semibold text-ink">{won(o.total)}</dd>
                </div>
                {view === "cancel" ? (
                  <>
                    <div>
                      <dt className="text-sub">취소금액</dt>
                      <dd className={`font-semibold ${o.cancelPrice > 0 ? "text-[#d93036]" : "text-sub"}`}>{won(o.cancelPrice)}</dd>
                    </div>
                    <div>
                      <dt className="text-sub">환불금액</dt>
                      <dd className={`font-semibold ${o.refundPrice > 0 ? "text-[#d93036]" : "text-sub"}`}>{won(o.refundPrice)}</dd>
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      <dt className="text-sub">받은 금액</dt>
                      <dd className="font-semibold text-ink">{won(o.receiptPrice)}</dd>
                    </div>
                    <div>
                      <dt className="text-sub">미수금</dt>
                      <dd className={`font-semibold ${misuTone(o.misu)}`}>{won(o.misu)}</dd>
                    </div>
                  </>
                )}
              </dl>
              {view !== "cancel" && (o.cancelPrice > 0 || o.refundPrice > 0 || (isList && o.couponDiscount > 0)) && (
                <p className="mt-1 text-[12px] text-sub">
                  {o.cancelPrice > 0 && `취소 ${won(o.cancelPrice)} `}
                  {o.refundPrice > 0 && `환불 ${won(o.refundPrice)} `}
                  {isList && o.couponDiscount > 0 && `쿠폰 ${won(o.couponDiscount)}`}
                </p>
              )}

              {showShip && (
                <div className="mt-2.5">
                  <p className="mb-1 text-[12px] font-semibold text-sub">운송장</p>
                  {shipInfo(o, true)}
                </div>
              )}
              {showAddr && (
                <details className="mt-2 text-[12px]">
                  <summary className="flex min-h-9 cursor-pointer items-center text-sub">
                    받는 분 · {o.recipientName} ({o.address1.split(" ").slice(0, 2).join(" ")})
                  </summary>
                  <RecipientCopy
                    name={o.recipientName}
                    phone={o.recipientPhone}
                    zipcode={o.zipcode}
                    address1={o.address1}
                    address2={o.address2}
                    customsCode={o.customsCode}
                    deliveryMemo={o.deliveryMemo}
                  />
                </details>
              )}

              {error?.orderNo === o.orderNo && (
                <p role="alert" className="mt-2 rounded-lg bg-[#fff0f0] px-3 py-2 text-[12px] text-[#d93036]">
                  {error.text}
                </p>
              )}
              {(mine.length > 0 || withdrawable(o)) && !instant && rs?.state !== "done" && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {mine.map((a) => (
                    <button key={a} type="button" disabled={busy} onClick={() => ask(a, o.orderNo)} className={`${a === "cancelled" ? adminBtn.danger : adminBtn.primary} h-11 flex-1`}>
                      이 주문 {actionText(a)}
                    </button>
                  ))}
                  {withdrawable(o) && <CancelWithdrawButton orderNo={o.orderNo} />}
                </div>
              )}
            </li>
          );
        })}
        {rows.length === 0 && <li className="rounded-xl border border-line bg-white py-14 text-center text-[13px] text-sub">조건에 맞는 주문이 없습니다.</li>}
        {isList && sums && rows.length > 0 && (
          <li className="rounded-xl border border-line bg-[#fafafa] px-3.5 py-3 text-[12px] text-sub">
            조건에 맞는 주문 전체 합계
            <span className="mt-1 block text-ink">
              주문 {won(sums.total)} · 입금 {won(sums.receipt)} · 취소 {won(sums.cancel)} · 쿠폰 {won(sums.coupon)} · 미수금 {won(sums.misu)}
            </span>
          </li>
        )}
      </ul>

      {/* ---------------------------------------------------------------- 넓은 화면: 표 */}
      <div className="hidden overflow-x-auto rounded-xl border border-line bg-white lg:block">
        <table className={`w-full text-[13px] ${isList ? "min-w-[1380px]" : "min-w-[1120px]"}`}>
          <thead className="border-b border-line bg-[#fafafa] text-left text-[12px] text-sub">
            <tr>
              {actions.length > 0 && (
                <th className="w-9 px-3 py-3">
                  {!instant && (
                    <input
                      type="checkbox"
                      aria-label="모두 선택"
                      checked={allOn}
                      onChange={(e) => setChecked(e.target.checked ? new Set(selectable.map((r) => r.orderNo)) : new Set())}
                    />
                  )}
                </th>
              )}
              {sortTh("created", "주문번호 · 일시", false)}
              <th className={th}>주문자</th>
              {showShip && <th className={th}>운송장 정보</th>}
              <th className={th}>주문상품</th>
              {view === "wait" && <th className={th}>입금자</th>}
              {isList ? (
                <>
                  {sortTh("total", "주문합계")}
                  {sortTh("receipt", "입금합계")}
                  {sortTh("cancel", "주문취소")}
                  <th className={`${th} text-right`}>쿠폰</th>
                  {sortTh("misu", "미수금")}
                </>
              ) : view === "cancel" ? (
                <>
                  <th className={`${th} text-right`}>주문금액</th>
                  <th className={`${th} text-right`}>취소금액</th>
                  <th className={`${th} text-right`}>환불금액</th>
                </>
              ) : (
                <>
                  <th className={`${th} text-right`}>주문금액</th>
                  <th className={`${th} text-right`}>받은 금액</th>
                  <th className={`${th} text-right`}>미수금</th>
                </>
              )}
              <th className={th}>결제수단</th>
              <th className={th}>상태</th>
              <th className={th}>보기</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((o) => {
              const rs = rowState[o.orderNo];
              const tone = rs?.state === "done" ? "bg-[#ebfbee] opacity-50" : checked.has(o.orderNo) ? "bg-brand-soft/40" : "hover:bg-[#fafafa]";
              return (
                <tr key={o.orderNo} className={`align-top transition-opacity ${tone}`}>
                  {actions.length > 0 && (
                    <td className="px-3 py-3">
                      <input
                        type="checkbox"
                        aria-label={`${o.orderNo} 선택`}
                        disabled={rs?.state === "busy" || rs?.state === "done"}
                        checked={checked.has(o.orderNo) || rs?.state === "busy"}
                        onChange={(e) => onCheck(o, e.target.checked)}
                      />
                      {rs && (
                        <span
                          role="status"
                          className={`mt-1 block w-[84px] text-[11px] leading-snug ${rs.state === "done" ? "text-[#2b8a3e]" : rs.state === "fail" ? "text-[#c92a2a]" : "text-sub"}`}
                        >
                          {rs.text}
                        </span>
                      )}
                    </td>
                  )}
                  <td className="px-3 py-3 whitespace-nowrap">
                    <Link href={`/admin/orders/${o.orderNo}`} className="font-mono font-semibold text-ink hover:text-brand">
                      {o.orderNo}
                    </Link>
                    <span className="block text-[12px] text-sub">{fmtDate(o.createdAt)}</span>
                  </td>
                  <td className="px-3 py-3 whitespace-nowrap">
                    <span className="text-ink">{o.ordererName}</span>
                    {o.customerId ? (
                      <Link href={`/admin/members/${o.customerId}`} className="block max-w-[180px] truncate text-[12px] text-[#3a6ea5] hover:underline">
                        {o.memberLabel}
                      </Link>
                    ) : (
                      <span className="block text-[12px] text-[#3a6ea5]">비회원</span>
                    )}
                    <span className="block text-[12px] text-sub">{fmtPhone(o.ordererPhone)}</span>
                    {isList && o.customerId && <span className="block text-[12px] text-sub">누적 주문 {o.orderCount.toLocaleString()}건</span>}
                  </td>
                  {showShip && <td className="px-3 py-3">{shipInfo(o, false)}</td>}
                  <td className="min-w-[260px] max-w-[360px] px-3 py-3 text-ink">
                    {itemList(o)}
                    {o.itemCount > 1 && <span className="mt-1 block text-[12px] text-sub">총 {o.itemCount}개</span>}
                    {showAddr && (
                      <RecipientCopy
                        name={o.recipientName}
                        phone={o.recipientPhone}
                        zipcode={o.zipcode}
                        address1={o.address1}
                        address2={o.address2}
                        customsCode={o.customsCode}
                        deliveryMemo={o.deliveryMemo}
                      />
                    )}
                  </td>
                  {view === "wait" && (
                    <td className="px-3 py-3 whitespace-nowrap">
                      <span className="text-ink">{o.depositorName || "-"}</span>
                      {o.paymentMethod === "bank" && <span className={`block text-[12px] ${overdueOf(o) ? "font-bold text-[#d93036]" : "text-sub"}`}>기한 {fmtDate(o.expiresAt)}</span>}
                    </td>
                  )}
                  {isList ? (
                    <>
                      <td className={`${money} text-ink`}>{won(o.total)}</td>
                      <td className={`${money} text-ink`}>{won(o.receiptPrice)}</td>
                      <td className={`${money} ${o.cancelPrice > 0 ? "text-[#d93036]" : "text-sub"}`}>{won(o.cancelPrice)}</td>
                      <td className={`${money} ${o.couponDiscount > 0 ? "text-ink" : "text-sub"}`}>{won(o.couponDiscount)}</td>
                      <td className={`${money} font-semibold ${misuTone(o.misu)}`}>{won(o.misu)}</td>
                    </>
                  ) : view === "cancel" ? (
                    <>
                      <td className={`${money} text-ink`}>{won(o.total)}</td>
                      <td className={`${money} ${o.cancelPrice > 0 ? "text-[#d93036]" : "text-sub"}`}>{won(o.cancelPrice)}</td>
                      <td className={`${money} ${o.refundPrice > 0 ? "text-[#d93036]" : "text-sub"}`}>{won(o.refundPrice)}</td>
                    </>
                  ) : (
                    <>
                      <td className={`${money} text-ink`}>{won(o.total)}</td>
                      <td className={`${money} text-ink`}>{won(o.receiptPrice)}</td>
                      <td className={`${money} font-semibold ${misuTone(o.misu)}`}>{won(o.misu)}</td>
                    </>
                  )}
                  <td className="px-3 py-3 whitespace-nowrap">
                    <span className={isCard(o.paymentMethod) ? "text-[#1764c0]" : "text-ink"}>{methodOf(o)}</span>
                    {view !== "wait" && o.paymentMethod === "bank" && <span className="block text-[12px] text-sub">입금자 {o.depositorName || "-"}</span>}
                  </td>
                  <td className="px-3 py-3 whitespace-nowrap">
                    <OrderStatusBadge status={o.status} />
                    {flags(o, false)}
                    {view !== "cancel" && !isList && (o.cancelPrice > 0 || o.refundPrice > 0) && (
                      <span className="mt-1 block text-[12px] text-sub">
                        {o.cancelPrice > 0 && `취소 ${won(o.cancelPrice)} `}
                        {o.refundPrice > 0 && `환불 ${won(o.refundPrice)}`}
                      </span>
                    )}
                    {isList && o.refundPrice > 0 && <span className="mt-1 block text-[12px] text-sub">환불 {won(o.refundPrice)}</span>}
                  </td>
                  <td className="px-3 py-3">
                    <Link href={`/admin/orders/${o.orderNo}`} className={adminBtn.small}>
                      보기
                    </Link>
                    {withdrawable(o) && (
                      <span className="mt-1 block">
                        <CancelWithdrawButton orderNo={o.orderNo} small />
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
          {isList && sums && rows.length > 0 && (
            <tfoot className="border-t border-line bg-[#fafafa] text-[13px] font-semibold text-ink">
              <tr>
                <td colSpan={colCount - amountCols - 3} className="px-3 py-3 text-right text-sub">
                  조건에 맞는 주문 전체 합계
                </td>
                <td className={money}>{won(sums.total)}</td>
                <td className={money}>{won(sums.receipt)}</td>
                <td className={money}>{won(sums.cancel)}</td>
                <td className={money}>{won(sums.coupon)}</td>
                <td className={money}>{won(sums.misu)}</td>
                <td colSpan={3} />
              </tr>
            </tfoot>
          )}
        </table>
        {rows.length === 0 && <p className="py-16 text-center text-[13px] text-sub">조건에 맞는 주문이 없습니다.</p>}
      </div>

      {/* ---------------------------------------------------------------- 확인창 → 결과 */}
      {pending && (
        <Modal
          title={`${pending.targets.length}건을 '${pending.label}' 처리할까요?`}
          onClose={() => setPending(null)}
          busy={busy}
          footer={
            <>
              <button type="button" disabled={busy} onClick={() => setPending(null)} className={adminBtn.outline}>
                닫기
              </button>
              <button type="button" disabled={busy} onClick={runPending} className={pending.to === "cancelled" ? adminBtn.danger : adminBtn.primary}>
                {busy ? `처리 중… (${pending.targets.length}건)` : `${pending.targets.length}건 ${pending.label} 처리`}
              </button>
            </>
          }
        >
          <dl className="grid grid-cols-2 gap-2">
            {pending.counts.map((c) => (
              <div key={c.label} className="rounded-lg bg-[#f8f8fa] px-3 py-2">
                <dt className="text-[12px] text-sub">{c.label}</dt>
                <dd className="text-[15px] font-bold text-ink">{c.value}</dd>
              </div>
            ))}
          </dl>
          <ul className="mt-3 list-disc space-y-0.5 pl-4 text-sub">
            {pending.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
          <h3 className="mt-4 mb-1 text-[12px] font-bold text-sub">처리할 주문</h3>
          <ul className="max-h-[220px] divide-y divide-line overflow-y-auto rounded-lg border border-line">
            {pending.targets.map((t) => (
              <li key={t.orderNo} className="px-3 py-1.5">
                <span className="font-mono font-semibold">{t.orderNo}</span> <span className="text-sub">{t.name}</span>
                {t.note && <span className="block text-[12px] text-sub [overflow-wrap:anywhere]">{t.note}</span>}
              </li>
            ))}
          </ul>
          {pending.skipped.length > 0 && (
            <>
              <h3 className="mt-4 mb-1 text-[12px] font-bold text-[#b25e00]">제외되는 주문 {pending.skipped.length}건</h3>
              <ul className="max-h-[140px] divide-y divide-line overflow-y-auto rounded-lg border border-line">
                {pending.skipped.map((s) => (
                  <li key={s.orderNo} className="px-3 py-1.5">
                    <span className="font-mono">{s.orderNo}</span>
                    <span className="block text-[12px] text-sub">{s.reason}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Modal>
      )}

      {outcome?.inModal && (
        <Modal
          title={outcome.ok ? `${outcome.label} 처리를 마쳤습니다` : outcome.done > 0 ? `${outcome.label} 처리 중 일부가 실패했습니다` : `${outcome.label} 처리하지 못했습니다`}
          onClose={() => setOutcome((o) => (o ? { ...o, inModal: false } : o))}
          footer={
            <button type="button" onClick={() => setOutcome((o) => (o ? { ...o, inModal: false } : o))} className={adminBtn.primary}>
              확인
            </button>
          }
        >
          <dl className="grid grid-cols-3 gap-2" role="status">
            <div className="rounded-lg bg-[#e9f8ef] px-3 py-2">
              <dt className="text-[12px] text-[#18794e]">성공</dt>
              <dd className="text-[15px] font-bold text-[#18794e]">{outcome.done}건</dd>
            </div>
            <div className={`rounded-lg px-3 py-2 ${outcome.failed.length ? "bg-[#fff0f0]" : "bg-[#f8f8fa]"}`}>
              <dt className={`text-[12px] ${outcome.failed.length ? "text-[#d93036]" : "text-sub"}`}>실패</dt>
              <dd className={`text-[15px] font-bold ${outcome.failed.length ? "text-[#d93036]" : "text-sub"}`}>{outcome.failed.length}건</dd>
            </div>
            <div className="rounded-lg bg-[#f8f8fa] px-3 py-2">
              <dt className="text-[12px] text-sub">제외</dt>
              <dd className="text-[15px] font-bold text-sub">{outcome.skipped.length}건</dd>
            </div>
          </dl>
          <OutcomeLists outcome={outcome} />
          {outcome.failed.some((f) => f.orderNo) && <p className="mt-3 text-[12px] text-sub">실패한 주문은 체크된 채로 남겨 두었습니다. 사유를 확인한 뒤 다시 처리할 수 있습니다.</p>}
        </Modal>
      )}
    </div>
  );
}

/** 실패·제외 주문과 사유 */
function OutcomeLists({ outcome }: { outcome: BulkOutcome }) {
  if (!outcome.failed.length && !outcome.skipped.length) return null;
  return (
    <div className="mt-3 space-y-3 text-[13px] text-ink">
      {outcome.failed.length > 0 && (
        <div>
          <p className="mb-1 text-[12px] font-bold text-[#d93036]">실패 {outcome.failed.length}건</p>
          <ul className="max-h-[200px] divide-y divide-line overflow-y-auto rounded-lg border border-line bg-white">
            {outcome.failed.map((f, i) => (
              <li key={f.orderNo || i} className="px-3 py-1.5">
                {f.orderNo && (
                  <Link href={`/admin/orders/${f.orderNo}`} className="font-mono font-semibold underline underline-offset-2">
                    {f.orderNo}
                  </Link>
                )}
                <span className="block text-[12px] text-sub [overflow-wrap:anywhere]">{f.message}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {outcome.skipped.length > 0 && (
        <details>
          <summary className="cursor-pointer text-[12px] font-bold text-sub">제외 {outcome.skipped.length}건 (처리하지 않음)</summary>
          <ul className="mt-1 max-h-[160px] divide-y divide-line overflow-y-auto rounded-lg border border-line bg-white">
            {outcome.skipped.map((s) => (
              <li key={s.orderNo} className="px-3 py-1.5">
                <Link href={`/admin/orders/${s.orderNo}`} className="font-mono underline underline-offset-2">
                  {s.orderNo}
                </Link>
                <span className="block text-[12px] text-sub">{s.reason}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
