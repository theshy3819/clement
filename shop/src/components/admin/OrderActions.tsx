"use client";

// 관리자 주문 상세의 처리 도구
// - 상품별 상태 버튼: 주문·입금·준비·배송·완료·취소·반품·품절 (선택한 상품만, 수량도 함께 바꿀 수 있음)
// - [교환]: 상태만 바꾸지 않고 교환 처리 창(/admin/exchange/<주문번호>)을 새 창으로 연다. 체크한 상품이 미리 체크된다
//   '배송'으로 바꿀 때는 언제나 운송장을 물어 상품마다 남긴다. 입금·준비 상품이면 상품별 출고(부분 출고)로 처리한다. 배송 전 상품은 옵션을 바꿀 수 있다.
// - 결제상세: 입금자·받은 금액·입금일시·환불액·택배사·송장·출고일시
// - 상점메모, 주문자·배송지 수정, 환불 필요 표시 해제
import { useRouter } from "next/navigation";
import { fromKstInput, toKstInput } from "@/lib/kst-input";
import { useState } from "react";
import { won } from "@/lib/format";
import { api, ApiError } from "@/lib/client/api";
import { TRACKING_RE } from "@/lib/admin-order-board";
import { adminStatusLabel, type ItemStatus } from "@/lib/shop-types";
import { trackUrlFor } from "@/lib/track-url";
import { isExchangeable, isPreExchangeItem } from "@/lib/exchange-calc";
import Modal from "./Modal";
import OptionChangeButton from "./OptionChangeButton";
import { adminBtn, adminInput, ExchangeTag, OrderStatusBadge } from "./ui";

function useAction(orderNo: string) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  async function run(body: Record<string, unknown>, okText = "저장했습니다.") {
    setBusy(true);
    setMsg(null);
    try {
      await api(`/api/admin/orders/${encodeURIComponent(orderNo)}`, { method: "PATCH", body });
      setMsg({ ok: true, text: okText });
      router.refresh();
      return true;
    } catch (e) {
      setMsg({ ok: false, text: e instanceof ApiError ? e.message : "처리하지 못했습니다." });
      return false;
    } finally {
      setBusy(false);
    }
  }
  const note = msg && (
    <p role="status" className={`rounded-lg px-3 py-2 text-[13px] ${msg.ok ? "bg-[#e9f8ef] text-[#18794e]" : "bg-[#fff0f0] text-[#d93036]"}`}>
      {msg.text}
    </p>
  );
  return { busy, run, note, clear: () => setMsg(null) };
}

type Item = {
  id: number;
  productName: string;
  optionName: string;
  unitPrice: number;
  quantity: number;
  status: string;
  stockUsed: boolean;
  stock: number | null;
  /** false 면 재고 사용안함 옵션 (재고를 따지지 않음) */
  trackStock?: boolean | null;
  available: number;
  /** 이 상품이 나간 운송장 (상품이 따로 나간 주문은 상품마다 다르다) */
  carrier?: string | null;
  trackingNo?: string | null;
  /** old 교환 전 · new 교환 상품 (교환 처리 창으로 교환한 줄) */
  exchangeRole?: string | null;
};

const ITEM_BUTTONS: ItemStatus[] = ["pending_payment", "paid", "preparing", "shipped", "delivered", "cancelled", "returned", "soldout"];
const STOP: ItemStatus[] = ["cancelled", "returned", "soldout"];
const WAIT = ["paid", "preparing"];
/** 옵션을 바꿀 수 있는 상품 상태 (배송 전) */
const OPTION_CHANGEABLE = ["pending_payment", "paid", "preparing"];

type Ask =
  /** 배송: 운송장을 받는다. split 이면 상품별 출고(남은 상품은 준비중으로 남는다), 아니면 상태 변경과 함께 운송장만 남긴다 */
  | { kind: "ship"; ids: number[]; split: boolean }
  /** 상태만 바꾸기 전에 한 번 묻는다 (취소·반품·품절) */
  | { kind: "status"; ids: number[]; to: ItemStatus };

export function OrderItemsPanel({
  orderNo,
  orderStatus,
  items: allItems,
  canWrite,
  carriers,
  defaultCarrier,
  orderTracked = false,
}: {
  orderNo: string;
  orderStatus: string;
  items: Item[];
  canWrite: boolean;
  carriers: string[];
  defaultCarrier: string;
  /** 주문에 운송장이 적혀 있는가 (상품별 운송장이 없던 예전 주문은 이것을 상품에 옮겨 적는다) */
  orderTracked?: boolean;
}) {
  // 교환 전 줄은 목록·선택·상태 변경에서 모두 뺀다 (내용은 아래 '교환 내역'에)
  const items = allItems.filter((i) => !isPreExchangeItem(i));
  const router = useRouter();
  const { busy, run, note, clear } = useAction(orderNo);
  const [checked, setChecked] = useState<Set<number>>(new Set());
  const [qty, setQty] = useState<Record<number, string>>({});
  const [warn, setWarn] = useState<string | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [ship, setShip] = useState({ carrier: defaultCarrier, trackingNo: "", shippedAt: "" });
  const [shipBusy, setShipBusy] = useState(false);
  const [shipError, setShipError] = useState<string | null>(null);
  const [shipDone, setShipDone] = useState<string | null>(null);

  const byId = new Map(items.map((i) => [i.id, i]));
  const names = (ids: number[]) => ids.map((id) => byId.get(id)).filter((i): i is Item => !!i);

  /** 교환 처리 창을 연다 (체크한 상품이 미리 체크된다). 넓은 화면은 새 창, 좁은 화면·팝업이 막힌 곳은 같은 창 */
  function openExchange() {
    setShipDone(null);
    const ids = [...checked].filter((id) => {
      const it = byId.get(id);
      return it && isExchangeable(it);
    });
    if (checked.size && !ids.length) return setWarn("주문·입금·준비·배송·완료 상태의 상품만 교환할 수 있습니다.");
    setWarn(null);
    const url = `/admin/exchange/${encodeURIComponent(orderNo)}${ids.length ? `?items=${ids.join(",")}` : ""}`;
    const w = window.innerWidth >= 1024 ? window.open(url, `exchange-${orderNo}`, "width=1280,height=900,scrollbars=yes,resizable=yes") : null;
    if (!w) router.push(url);
  }

  async function apply(ids: number[], to: ItemStatus, shipment?: { carrier: string; trackingNo: string; shippedAt: string | null }) {
    const quantities = Object.fromEntries(ids.filter((id) => qty[id] && Number(qty[id]) !== byId.get(id)?.quantity).map((id) => [id, Number(qty[id])]));
    const ok = await run({ action: "items", itemIds: ids, to, quantities: Object.keys(quantities).length ? quantities : undefined, shipment }, `${adminStatusLabel[to]} 처리했습니다.`);
    if (ok) {
      setChecked(new Set());
      setQty({});
    }
    return ok;
  }

  /** 운송장을 꼭 받아야 하는가: 고른 상품 중 운송장이 없는 것이 있고, 주문에도 적힌 운송장이 없을 때 */
  const needTracking = (ids: number[]) => !orderTracked && ids.some((id) => !byId.get(id)?.trackingNo);

  function change(to: ItemStatus) {
    const ids = [...checked];
    setShipDone(null);
    if (!ids.length) return setWarn("바꿀 상품을 먼저 체크하세요.");
    setWarn(null);
    if (to === "shipped") {
      // 언제나 운송장을 받아 상품마다 남긴다. 입금·준비 상품만 골랐으면 상품별 출고로 처리한다 (남은 상품은 준비중으로 남는다)
      const split = WAIT.includes(orderStatus) && ids.every((id) => WAIT.includes(byId.get(id)?.status ?? ""));
      // 상품별 출고는 수량을 함께 바꾸지 않는다. 고친 수량이 말없이 버려지지 않게 먼저 저장하도록 알린다
      if (split && ids.some((id) => qty[id] !== undefined && Number(qty[id]) !== byId.get(id)?.quantity)) {
        return setWarn("수량을 고친 상품이 있습니다. 지금 상태 버튼(입금·준비)을 눌러 수량을 먼저 저장한 뒤 출고하세요.");
      }
      setShipError(null);
      return setAsk({ kind: "ship", ids, split });
    }
    if (STOP.includes(to)) return setAsk({ kind: "status", ids, to });
    void apply(ids, to);
  }

  async function shipNow(ids: number[], split: boolean) {
    const trackingNo = ship.trackingNo.trim();
    // 이미 운송장이 있는 상품만 골랐으면 비워 둘 수 있다 (그 운송장을 그대로 둔다)
    const keep = !split && !trackingNo && !needTracking(ids);
    if (!keep && !TRACKING_RE.test(trackingNo)) return setShipError("운송장번호는 영문·숫자·하이픈(-) 6~30자로 입력하세요.");
    if (!keep && !ship.carrier) return setShipError("택배사를 선택하세요.");
    setShipError(null);
    if (!split) {
      // 상태 변경과 함께 운송장을 상품에 남긴다 (입금 전 주문, 완료·반품에서 되돌리는 상품 등)
      setShipBusy(true);
      const ok = await apply(ids, "shipped", keep ? undefined : { carrier: ship.carrier, trackingNo, shippedAt: fromKstInput(ship.shippedAt) });
      setShipBusy(false);
      setAsk(null);
      if (ok) setShip((s) => ({ ...s, trackingNo: "", shippedAt: "" }));
      return;
    }
    setShipBusy(true);
    try {
      const res = await api<{ done: number; failed: { orderNo: string; message: string }[] }>("/api/admin/orders/bulk", {
        body: { to: "shipped", orderNos: [orderNo], shipments: { [orderNo]: { carrier: ship.carrier, trackingNo, shippedAt: fromKstInput(ship.shippedAt), itemIds: ids } } },
      });
      if (res.done > 0) {
        setAsk(null);
        setChecked(new Set());
        setShip((s) => ({ ...s, trackingNo: "", shippedAt: "" }));
        clear();
        setShipDone(`상품 ${ids.length}개를 ${ship.carrier} 운송장 ${trackingNo}번으로 출고했습니다.`);
        router.refresh();
      } else setShipError(res.failed[0]?.message ?? "처리하지 못했습니다.");
    } catch (e) {
      setShipError(e instanceof ApiError ? e.message : "처리하지 못했습니다. 잠시 뒤 다시 해 주세요.");
    } finally {
      setShipBusy(false);
    }
  }

  const waitingCount = items.filter((i) => WAIT.includes(i.status)).length;
  const cols = canWrite ? "xl:grid-cols-[24px_minmax(0,1fr)_88px_64px_92px_112px_96px]" : "xl:grid-cols-[minmax(0,1fr)_88px_64px_92px_112px_96px]";

  return (
    <div className="space-y-3">
      {/* 넓은 화면은 표처럼 한 줄, 좁은 화면은 상품마다 한 덩어리 (가로 스크롤 없이) */}
      <div className="text-[13px]">
        <div className={`hidden items-center gap-x-3 border-b border-line pb-2 text-[12px] font-semibold text-sub xl:grid ${cols}`}>
          {canWrite && (
            <span>
              <input
                type="checkbox"
                aria-label="모두 선택"
                checked={items.length > 0 && checked.size === items.length}
                onChange={(e) => setChecked(e.target.checked ? new Set(items.map((i) => i.id)) : new Set())}
              />
            </span>
          )}
          <span>상품 · 옵션</span>
          <span className="text-right">
            판매가
          </span>
          <span className="text-center">
            수량
          </span>
          <span className="text-right">
            소계
          </span>
          <span>상태</span>
          <span className="text-right">
            재고(가용)
          </span>
        </div>
        {canWrite && items.length > 1 && (
          <label className="flex min-h-9 items-center gap-2 border-b border-line pb-2 text-[12px] text-sub xl:hidden">
            <input
              type="checkbox"
              className="h-5 w-5"
              checked={checked.size === items.length}
              onChange={(e) => setChecked(e.target.checked ? new Set(items.map((i) => i.id)) : new Set())}
            />
            모두 선택
          </label>
        )}
        {items.map((i) => (
          <div key={i.id} className={`grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-1.5 border-b border-line py-3 last:border-0 xl:items-center ${cols}`}>
            {canWrite && (
              <span className="row-span-2 xl:row-span-1">
                <input
                  type="checkbox"
                  aria-label={`${i.productName} 선택`}
                  className="h-5 w-5 xl:h-auto xl:w-auto"
                  checked={checked.has(i.id)}
                  onChange={(e) =>
                    setChecked((s) => {
                      const n = new Set(s);
                      if (e.target.checked) n.add(i.id);
                      else n.delete(i.id);
                      return n;
                    })
                  }
                />
              </span>
            )}
            <span className={`min-w-0 [overflow-wrap:anywhere] ${canWrite ? "" : "col-span-2 xl:col-span-1"}`}>
              <span className="font-semibold text-ink">{i.productName}</span>
              {i.exchangeRole === "new" && <ExchangeTag role="new" />}
              {i.optionName && <span className="block text-sub">{i.optionName}</span>}
              {canWrite && OPTION_CHANGEABLE.includes(i.status) && !i.stockUsed && <OptionChangeButton orderNo={orderNo} itemId={i.id} />}
            </span>
            {/* 좁은 화면: 금액·수량·상태를 상품 아래 한 줄로 */}
            <span className={`flex flex-wrap items-center gap-x-4 gap-y-1.5 xl:contents ${canWrite ? "col-start-2" : "col-span-2"}`}>
              <span className="text-ink xl:text-right">
                <span className="text-sub xl:hidden">판매가 </span>
                {won(i.unitPrice)}
              </span>
              <span className="flex items-center gap-2 xl:justify-center">
                <span className="text-sub xl:hidden">수량</span>
                {canWrite ? (
                  <input
                    aria-label={`${i.productName} 수량`}
                    inputMode="numeric"
                    value={qty[i.id] ?? String(i.quantity)}
                    onChange={(e) => {
                      setQty((q) => ({ ...q, [i.id]: e.target.value.replace(/\D/g, "") }));
                      setChecked((s) => new Set(s).add(i.id));
                    }}
                    className={`${adminInput} max-w-16 text-center xl:max-w-14`}
                  />
                ) : (
                  i.quantity
                )}
              </span>
              <span className="font-semibold text-ink xl:text-right">
                <span className="font-normal text-sub xl:hidden">소계 </span>
                {won(i.unitPrice * i.quantity)}
              </span>
              <span>
                <OrderStatusBadge status={i.status as ItemStatus} />
                {i.stockUsed && <span className="ml-1 text-[11px] text-sub">재고 차감됨</span>}
                {i.trackingNo && (i.status === "shipped" || i.status === "delivered") && (
                  <span className="mt-0.5 block text-[11px] text-sub [overflow-wrap:anywhere]">
                    {i.carrier} <ItemTrackNo carrier={i.carrier ?? null} no={i.trackingNo} />
                  </span>
                )}
              </span>
              <span className="text-sub xl:text-right">
                <span className="xl:hidden">재고(가용) </span>
                {i.trackStock === false ? "재고 사용안함" : `${i.stock ?? "-"} (${i.available})`}
              </span>
            </span>
          </div>
        ))}
        {items.length === 0 && <p className="py-8 text-center text-sub">주문 상품이 없습니다.</p>}
      </div>
      {canWrite && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 w-full text-[12px] text-sub sm:w-auto">선택 상품 {checked.size}개를</span>
          {ITEM_BUTTONS.map((s) => (
            <button key={s} type="button" disabled={busy} onClick={() => change(s)} className={STOP.includes(s) ? adminBtn.danger : adminBtn.outline}>
              {adminStatusLabel[s]}
            </button>
          ))}
          <button type="button" disabled={busy || !items.some((i) => isExchangeable(i))} onClick={openExchange} className={adminBtn.outline} title="교환 처리 창을 엽니다">
            교환
          </button>
        </div>
      )}
      {warn && (
        <p role="alert" className="rounded-lg bg-[#fff0f0] px-3 py-2 text-[13px] text-[#d93036]">
          {warn}
        </p>
      )}
      {shipDone && (
        <p role="status" className="rounded-lg bg-[#e9f8ef] px-3 py-2 text-[13px] text-[#18794e]">
          {shipDone}
        </p>
      )}
      <p className="text-[12px] leading-5 text-sub">
        [배송]을 누르면 운송장을 물어 고른 상품에 남깁니다. 입금·준비 상품만 골랐으면 그 상품만 먼저 출고됩니다. 배송·완료로 바꾸면 창고재고에서 빠지고, 배송 뒤 주문·취소·반품·품절로 바꾸면 재고가 돌아옵니다. 모든
        상품이 취소·반품·품절이면 주문이 취소되고 쓴 적립금을 돌려줍니다. [교환]은 교환 처리 창을 엽니다: 교환 상품이 &lsquo;준비&rsquo;로 추가되고, 교환 전 상품은 이 목록에서 빠져 아래 &lsquo;교환
        내역&rsquo;에만 남습니다.
      </p>
      {note}

      {ask?.kind === "ship" && (
        <Modal
          title={ask.split ? `상품 ${ask.ids.length}개를 출고할까요?` : `상품 ${ask.ids.length}개를 '배송'(으)로 바꿀까요?`}
          onClose={() => setAsk(null)}
          busy={shipBusy}
          footer={
            <>
              <button type="button" disabled={shipBusy} onClick={() => setAsk(null)} className={adminBtn.outline}>
                닫기
              </button>
              <button
                type="button"
                disabled={shipBusy || (!ship.trackingNo.trim() && (ask.split || needTracking(ask.ids)))}
                onClick={() => shipNow(ask.ids, ask.split)}
                className={adminBtn.primary}
              >
                {shipBusy ? "처리 중…" : ask.split ? "출고 처리" : "배송 처리"}
              </button>
            </>
          }
        >
          <ul className="mb-3 list-disc pl-4">
            {names(ask.ids).map((i) => (
              <li key={i.id}>
                {i.productName} {i.optionName && <span className="text-sub">{i.optionName}</span>} {i.quantity}개
                {!ask.split && <span className="text-sub"> · 지금 {adminStatusLabel[i.status as ItemStatus]}</span>}
                {!ask.split && i.trackingNo && (
                  <span className="block text-[12px] text-sub">
                    적힌 운송장 {i.carrier} <span className="font-mono">{i.trackingNo}</span>
                  </span>
                )}
              </li>
            ))}
          </ul>
          <p className="mb-3 rounded-lg bg-[#f8f8fa] px-3 py-2">
            {!ask.split
              ? needTracking(ask.ids)
                ? "상태를 '배송'으로 바꾸고, 입력한 운송장을 고른 상품에 남깁니다."
                : "상태를 '배송'으로 바꿉니다. 운송장번호를 비워 두면 적혀 있던 운송장을 그대로 두고, 새로 넣으면 고른 상품의 운송장이 바뀝니다."
              : ask.ids.length < waitingCount
                ? `남은 상품 ${waitingCount - ask.ids.length}개는 준비중으로 남습니다. 주문은 배송중 화면에 '부분 출고'로 보입니다.`
                : "남은 상품을 모두 보내므로 주문이 '배송' 상태가 됩니다."}
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="text-[12px] text-sub">
              택배사
              <select value={ship.carrier} onChange={(e) => setShip((s) => ({ ...s, carrier: e.target.value }))} className={`${adminInput} mt-1`}>
                {!carriers.includes(ship.carrier) && <option>{ship.carrier}</option>}
                {carriers.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <label className="text-[12px] text-sub">
              운송장번호{!ask.split && !needTracking(ask.ids) && " (비우면 그대로)"}
              <input
                autoFocus
                autoComplete="off"
                enterKeyHint="done"
                value={ship.trackingNo}
                onChange={(e) => setShip((s) => ({ ...s, trackingNo: e.target.value.replace(/[^0-9A-Za-z-]/g, "") }))}
                onKeyDown={(e) => e.key === "Enter" && !shipBusy && shipNow(ask.ids, ask.split)}
                aria-invalid={!!shipError}
                className={`${adminInput} mt-1`}
              />
            </label>
            <label className="text-[12px] text-sub sm:col-span-2">
              배송일시 (비우면 지금)
              <input type="datetime-local" value={ship.shippedAt} onChange={(e) => setShip((s) => ({ ...s, shippedAt: e.target.value }))} className={`${adminInput} mt-1`} />
            </label>
          </div>
          <p className="mt-3 text-[12px] text-sub">
            {ask.split
              ? "창고재고에서 빠지고, 고객에게 출고 안내 메일을 보냅니다."
              : "아직 빼지 않은 상품은 창고재고에서 빠집니다. 이 변경으로 주문이 처음 '배송' 상태가 되면 고객에게 출고 안내 메일을 보냅니다."}
          </p>
          {shipError && (
            <p role="alert" className="mt-3 rounded-lg bg-[#fff0f0] px-3 py-2 text-[#d93036]">
              {shipError}
            </p>
          )}
        </Modal>
      )}

      {ask?.kind === "status" && (
        <Modal
          title={`상품 ${ask.ids.length}개를 '${adminStatusLabel[ask.to]}'(으)로 바꿀까요?`}
          onClose={() => setAsk(null)}
          busy={busy}
          footer={
            <>
              <button type="button" disabled={busy} onClick={() => setAsk(null)} className={adminBtn.outline}>
                닫기
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  const { ids, to } = ask;
                  await apply(ids, to);
                  setAsk(null);
                }}
                className={STOP.includes(ask.to) ? adminBtn.danger : adminBtn.primary}
              >
                {busy ? "처리 중…" : `${adminStatusLabel[ask.to]} 처리`}
              </button>
            </>
          }
        >
          <ul className="mb-3 list-disc pl-4">
            {names(ask.ids).map((i) => (
              <li key={i.id}>
                {i.productName} {i.optionName && <span className="text-sub">{i.optionName}</span>} · 지금 {adminStatusLabel[i.status as ItemStatus]}
              </li>
            ))}
          </ul>
          <p>결제된 돈의 환불은 카드사·계좌에서 직접 한 뒤 결제상세의 환불액에 입력하세요. 배송 뒤 상품이면 재고가 돌아옵니다.</p>
        </Modal>
      )}
    </div>
  );
}

/** 상품에 적힌 운송장번호. 배송조회 주소를 아는 택배사면 새 창 링크 */
function ItemTrackNo({ carrier, no }: { carrier: string | null; no: string }) {
  const href = trackUrlFor(carrier, no);
  if (!href) return <span className="font-mono">{no}</span>;
  return (
    <a href={href} target="_blank" rel="noreferrer" title={`${carrier} 배송조회 (새 창)`} className="font-mono text-brand underline underline-offset-2">
      {no}
    </a>
  );
}

type Receipt = {
  depositorName: string;
  receiptPrice: number;
  paidAt: string | null;
  refundPrice: number;
  carrier: string;
  trackingNo: string;
  shippedAt: string | null;
};

/** datetime-local 입력값 (한국 시간) */
const toLocal = toKstInput;
const fromLocal = fromKstInput;

export function ReceiptForm({
  orderNo,
  initial,
  misu,
  bank,
  carriers,
  defaultCarrier,
  canWrite,
  canRefund,
  refundLockNote = "대표만 수정",
  split = false,
}: {
  orderNo: string;
  initial: Receipt;
  misu: number;
  bank: boolean;
  carriers: string[];
  defaultCarrier: string;
  canWrite: boolean;
  /** 환불액은 대표만 바꿀 수 있다 (서버도 같은 것을 확인한다) */
  canRefund: boolean;
  /** 환불액 칸이 잠겼을 때 이름 옆에 보일 까닭 */
  refundLockNote?: string;
  /** 상품이 따로 나간 주문 (운송장이 여러 개이거나 남은 상품이 있음) */
  split?: boolean;
}) {
  const { busy, run, note } = useAction(orderNo);
  const [f, setF] = useState({
    depositorName: initial.depositorName,
    receiptPrice: String(initial.receiptPrice),
    paidAt: toLocal(initial.paidAt),
    refundPrice: String(initial.refundPrice),
    carrier: initial.carrier || defaultCarrier,
    trackingNo: initial.trackingNo,
    shippedAt: toLocal(initial.shippedAt),
  });
  const set = (k: keyof typeof f, v: string) => setF((s) => ({ ...s, [k]: v }));
  const num = (v: string) => Number(v.replace(/\D/g, "") || 0);
  // 저장하면 바뀔 미수금 미리보기 (받은 금액·환불액 변화만 반영)
  const nextMisu = misu - (num(f.receiptPrice) - initial.receiptPrice) + (num(f.refundPrice) - initial.refundPrice);

  function save() {
    run({
      action: "receipt",
      depositorName: f.depositorName,
      receiptPrice: num(f.receiptPrice),
      paidAt: fromLocal(f.paidAt),
      refundPrice: num(f.refundPrice),
      carrier: f.trackingNo ? f.carrier : "",
      trackingNo: f.trackingNo,
      shippedAt: fromLocal(f.shippedAt),
    });
  }

  const field = "grid grid-cols-[88px_minmax(0,1fr)] items-center gap-2 text-[13px]";
  return (
    <div className="space-y-3">
      {bank && (
        <label className={field}>
          <span className="text-sub">입금자명</span>
          <input disabled={!canWrite} value={f.depositorName} onChange={(e) => set("depositorName", e.target.value)} className={adminInput} />
        </label>
      )}
      <label className={field}>
        <span className="text-sub">받은 금액</span>
        <div className="flex gap-1.5">
          <input disabled={!canWrite} inputMode="numeric" value={f.receiptPrice} onChange={(e) => set("receiptPrice", e.target.value.replace(/\D/g, ""))} className={adminInput} />
          {canWrite && misu > 0 && (
            <button
              type="button"
              className={adminBtn.outline}
              onClick={() => setF((s) => ({ ...s, receiptPrice: String(initial.receiptPrice + misu), paidAt: s.paidAt || toLocal(new Date().toISOString()) }))}
            >
              미수금 채우기
            </button>
          )}
        </div>
      </label>
      <label className={field}>
        <span className="text-sub">입금일시</span>
        <input disabled={!canWrite} type="datetime-local" value={f.paidAt} onChange={(e) => set("paidAt", e.target.value)} className={adminInput} />
      </label>
      <label className={field}>
        <span className="text-sub">환불액{canWrite && !canRefund && ` (${refundLockNote})`}</span>
        <input disabled={!canWrite || !canRefund} inputMode="numeric" value={f.refundPrice} onChange={(e) => set("refundPrice", e.target.value.replace(/\D/g, ""))} className={adminInput} />
      </label>
      <label className={field}>
        <span className="text-sub">택배사</span>
        <select disabled={!canWrite} value={f.carrier} onChange={(e) => set("carrier", e.target.value)} className={adminInput}>
          {/* 다른 표기로 저장된 택배사(가져온 주문 등)도 고른 값 그대로 보이게 */}
          {!carriers.includes(f.carrier) && <option>{f.carrier}</option>}
          {carriers.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>
      <label className={field}>
        <span className="text-sub">운송장번호</span>
        <input disabled={!canWrite} value={f.trackingNo} onChange={(e) => set("trackingNo", e.target.value.replace(/[^0-9A-Za-z-]/g, ""))} className={adminInput} />
      </label>
      <label className={field}>
        <span className="text-sub">출고일시</span>
        <input disabled={!canWrite} type="datetime-local" value={f.shippedAt} onChange={(e) => set("shippedAt", e.target.value)} className={adminInput} />
      </label>
      <p className="text-[13px] text-ink">
        저장 후 미수금 <b className={nextMisu > 0 ? "text-[#b25e00]" : nextMisu < 0 ? "text-[#d93036]" : ""}>{won(nextMisu)}</b>
        {nextMisu < 0 && <span className="text-[12px] text-[#d93036]"> (돌려줄 금액)</span>}
      </p>
      {canWrite && (
        <button type="button" disabled={busy} onClick={save} className={`${adminBtn.primary} w-full`}>
          결제상세 저장
        </button>
      )}
      <p className="text-[12px] leading-5 text-sub">미수금이 0이 되면 입금, 입금·준비 주문에 송장을 넣으면 배송으로 바뀝니다.</p>
      {split && (
        <p className="rounded-lg bg-[#f8f8fa] px-3 py-2 text-[12px] leading-5 text-sub">
          상품이 따로 나간 주문입니다. 여기 운송장은 가장 최근 것이고, 회차별 운송장은 위 출고 내역에 있습니다. 운송장번호를 새로 바꿔 저장하면 남은 상품이 모두 그 운송장으로 출고됩니다.
        </p>
      )}
      {note}
    </div>
  );
}

export function MemoBox({ orderNo, memo: initial, canWrite }: { orderNo: string; memo: string; canWrite: boolean }) {
  const { busy, run, note } = useAction(orderNo);
  const [memo, setMemo] = useState(initial);
  return (
    <div className="space-y-2">
      <textarea
        aria-label="상점메모"
        disabled={!canWrite}
        value={memo}
        onChange={(e) => setMemo(e.target.value)}
        rows={5}
        className={`${adminInput} h-auto py-2 leading-5`}
        placeholder="관리자만 보는 메모"
      />
      {canWrite && (
        <button type="button" disabled={busy || memo === initial} onClick={() => run({ action: "memo", memo })} className={`${adminBtn.outline} w-full`}>
          메모 저장
        </button>
      )}
      {note}
    </div>
  );
}

type Address = {
  ordererName: string;
  ordererPhone: string;
  ordererEmail: string;
  recipientName: string;
  recipientPhone: string;
  zipcode: string;
  address1: string;
  address2: string;
  deliveryMemo: string;
  customsCode: string;
};

const ADDRESS_FIELDS: [keyof Address, string][] = [
  ["ordererName", "주문자"],
  ["ordererPhone", "주문자 휴대폰"],
  ["ordererEmail", "이메일"],
  ["recipientName", "받는 분"],
  ["recipientPhone", "받는 분 휴대폰"],
  ["zipcode", "우편번호"],
  ["address1", "주소"],
  ["address2", "상세주소"],
  ["deliveryMemo", "배송 메모"],
  ["customsCode", "통관번호"],
];

export function AddressForm({ orderNo, initial, canWrite }: { orderNo: string; initial: Address; canWrite: boolean }) {
  const { busy, run, note } = useAction(orderNo);
  const [f, setF] = useState(initial);
  const [open, setOpen] = useState(false);
  const dirty = (Object.keys(initial) as (keyof Address)[]).some((k) => f[k] !== initial[k]);
  if (!open) {
    return (
      <div className="space-y-1.5 text-[13px]">
        <p className="text-ink">
          {initial.ordererName} · {initial.ordererPhone} {initial.ordererEmail && `· ${initial.ordererEmail}`}
        </p>
        <p className="text-ink">
          받는 분 {initial.recipientName} · {initial.recipientPhone}
        </p>
        <p className="text-ink">
          ({initial.zipcode}) {initial.address1} {initial.address2}
        </p>
        {initial.deliveryMemo && <p className="text-sub">메모: {initial.deliveryMemo}</p>}
        {initial.customsCode && <p className="text-ink">통관번호(개인통관고유부호): {initial.customsCode}</p>}
        {canWrite && (
          <button type="button" onClick={() => setOpen(true)} className={`${adminBtn.outline} mt-2`}>
            주문자·배송지 수정
          </button>
        )}
        {note}
      </div>
    );
  }
  return (
    <div className="space-y-2">
      {ADDRESS_FIELDS.map(([k, label]) => (
        <label key={k} className="grid grid-cols-[88px_minmax(0,1fr)] items-center gap-2 text-[13px] sm:grid-cols-[100px_minmax(0,1fr)]">
          <span className="text-sub">{label}</span>
          <input value={f[k]} onChange={(e) => setF((s) => ({ ...s, [k]: e.target.value }))} className={adminInput} />
        </label>
      ))}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy || !dirty}
          onClick={async () => {
            if (await run({ action: "address", ...f })) setOpen(false);
          }}
          className={adminBtn.primary}
        >
          저장
        </button>
        {dirty && (
          <button type="button" disabled={busy} onClick={() => setF(initial)} className={adminBtn.outline}>
            되돌리기
          </button>
        )}
        <button type="button" onClick={() => (setF(initial), setOpen(false))} className={adminBtn.outline}>
          닫기
        </button>
      </div>
      {note}
    </div>
  );
}

/** 확인창에 띄울 처리 한 건 (결제 확인·환불 완료 버튼) */
type Confirming = {
  title: string;
  /** 누르기 전에 관리자가 끝냈어야 하는 일 */
  check: string;
  /** 누르면 일어나는 일 */
  effect: string;
  label: string;
  danger?: boolean;
  body: Record<string, unknown>;
  okText: string;
};

/** 결제 확인·환불 완료 버튼의 확인창. 처리가 끝나면 닫고, 결과는 버튼 아래 안내에 남는다 */
function ConfirmAction({ ask, busy, onClose, run }: { ask: Confirming; busy: boolean; onClose: () => void; run: (body: Record<string, unknown>, okText?: string) => Promise<boolean> }) {
  return (
    <Modal
      title={ask.title}
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <button type="button" disabled={busy} onClick={onClose} className={adminBtn.outline}>
            닫기
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              await run(ask.body, ask.okText);
              onClose();
            }}
            className={ask.danger ? adminBtn.danger : adminBtn.primary}
          >
            {busy ? "처리 중…" : ask.label}
          </button>
        </>
      }
    >
      <p className="font-semibold text-ink">{ask.check}</p>
      <p className="mt-1 text-sub">{ask.effect}</p>
    </Modal>
  );
}

/** 결제 확인 필요 정리: 입금 전 주문은 '입금 처리' 또는 '주문 취소', 이미 취소된 주문은 표시만 지운다 */
export function PayIssueButtons({ orderNo, pending }: { orderNo: string; pending: boolean }) {
  const { busy, run, note } = useAction(orderNo);
  const [ask, setAsk] = useState<Confirming | null>(null);
  return (
    <>
      {pending ? (
        <>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              setAsk({
                title: "입금 처리할까요?",
                check: "결제대행사(PG) 관리 화면에서 승인 금액이 주문 금액과 같은지 확인했나요?",
                effect: "주문을 입금 처리하고 '결제 확인 필요' 표시를 지웁니다.",
                label: "확인함 · 입금 처리",
                body: { action: "pay_issue", resolve: "deposit" },
                okText: "입금 처리했습니다.",
              })
            }
            className={adminBtn.outline}
          >
            확인함 · 입금 처리
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              setAsk({
                title: "주문을 취소할까요?",
                check: "결제대행사(PG) 관리 화면에서 결제 취소(환불)를 마쳤나요?",
                effect: "주문을 취소합니다. 여기서는 환불이 나가지 않으니 PG 에서 먼저 환불해야 합니다.",
                label: "환불함 · 주문 취소",
                danger: true,
                body: { action: "pay_issue", resolve: "cancel" },
                okText: "주문을 취소했습니다.",
              })
            }
            className={adminBtn.outline}
          >
            환불함 · 주문 취소
          </button>
        </>
      ) : (
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            setAsk({
              title: "정리 완료로 표시할까요?",
              check: "결제대행사(PG) 관리 화면에서 결제 취소(환불) 등 정리를 마쳤나요?",
              effect: "'결제 확인 필요' 표시를 지웁니다. 주문 상태와 금액은 바뀌지 않습니다.",
              label: "정리 완료 표시",
              body: { action: "pay_issue", resolve: "clear" },
              okText: "표시를 지웠습니다.",
            })
          }
          className={adminBtn.outline}
        >
          정리 완료 표시
        </button>
      )}
      {note}
      {ask && <ConfirmAction ask={ask} busy={busy} run={run} onClose={() => setAsk(null)} />}
    </>
  );
}

export function RefundDoneButton({ orderNo }: { orderNo: string }) {
  const { busy, run, note } = useAction(orderNo);
  const [ask, setAsk] = useState<Confirming | null>(null);
  return (
    <>
      <button
        type="button"
        disabled={busy}
        onClick={() =>
          setAsk({
            title: "환불 완료로 표시할까요?",
            check: "결제대행사(PG)·카드사에서 결제 취소를 마쳤나요?",
            effect: "'환불 필요' 표시를 지우고 주문을 취소합니다. 여기서는 환불이 나가지 않습니다.",
            label: "환불 완료 표시",
            danger: true,
            body: { action: "refund_done" },
            okText: "환불 완료로 표시했습니다.",
          })
        }
        className={adminBtn.outline}
      >
        환불 완료 표시
      </button>
      {note}
      {ask && <ConfirmAction ask={ask} busy={busy} run={run} onClose={() => setAsk(null)} />}
    </>
  );
}
