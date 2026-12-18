"use client";

// 추가 결제 화면 (/order/extra/토큰)
// - 카드: 서버가 정한 금액으로 결제창을 연다 (toss → 토스페이먼츠 결제창, mock → 화면 안의 데모 결제창). 금액은 화면에서 정하지 않는다.
// - 무통장: 계좌와 금액만 안내한다. 입금은 쇼핑몰에서 확인한 뒤 반영한다.
// - 결제창에서 돌아왔거나(retry) 열어 둔 결제창이 있으면(tried) 들어오자마자 결제됐는지 서버에 묻는다.
// 처음 결제 화면(CardPayClient)과 달리 떠나도 주문을 건드리지 않는다 (이미 결제를 마친 주문이다).
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, ApiError } from "@/lib/client/api";
import { won } from "@/lib/format";
import { loadTossSdk, type MockStart, type TossSdk, type TossStart } from "./CardPayClient";
import { CopyButton } from "./CopyButton";
import { btn } from "./ui";

type State = "start" | "paid" | "unpaid" | "unknown" | "review" | "closed" | "open";
type Notice = { tone: "info" | "wait" | "error"; text: string };

const noticeCls: Record<Notice["tone"], string> = {
  info: "bg-[#f8f8fa] text-ink",
  wait: "bg-brand-soft text-brand",
  error: "bg-[#fff0f0] text-[#d93036]",
};

const TEXT = {
  review: "결제는 확인됐지만 결제 내용을 한 번 더 확인하고 있습니다. 다시 결제하지 마시고 잠시 기다려 주세요. 문제가 있으면 고객센터에서 연락드리겠습니다.",
  unpaid: "결제가 완료되지 않았어요. 아래에서 다시 결제할 수 있어요.",
  unknown: "결제 여부를 아직 확인하지 못했습니다. 결제하셨다면 다시 결제하지 말고, 잠시 뒤 다시 확인해 주세요.",
  checking: "결제 여부를 확인하고 있습니다…",
};

type Props = {
  token: string;
  amount: number;
  /** 카드로 결제할 수 있는 쇼핑몰인지 */
  card: boolean;
  /** 데모 결제로 결제되는지 ('데모 결제' 띠를 보인다) */
  demo: boolean;
  /** 무통장 입금 계좌 (없으면 무통장 안내를 보이지 않는다) */
  bankAccounts: string[];
  /** 결제창에서 돌아옴 */
  retry: boolean;
  /** 열어 둔 결제창이 있음 */
  tried: boolean;
  /** 결제창에서 결제하지 못하고 돌아온 까닭 (서버가 고른 안내 문구) */
  returnNote?: string;
};

export function ExtraPayClient({ token, amount, card, demo, bankAccounts, retry, tried, returnNote }: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [mock, setMock] = useState<MockStart | null>(null);
  /** 결제 여부를 확인하지 못함: '다시 확인' 버튼을 보인다 */
  const [unknown, setUnknown] = useState(false);
  /** 더 결제하면 안 되는 상태로 끝남 (결제 확인 중) */
  const [ended, setEnded] = useState(false);

  const call = (body: Record<string, unknown>) => api<{ state: State; start?: TossStart | MockStart; message?: string }>(`/api/payment-requests/${encodeURIComponent(token)}`, { body });
  const failText = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : `${fallback} 인터넷 연결을 확인한 뒤 다시 시도해 주세요.`);

  /** 서버가 알려 준 상태 가운데 화면을 새로 그려야 끝나는 것 (결제됨·요청이 닫힘). 처리했으면 true */
  function settled(state: State) {
    if (state === "paid" || state === "closed") {
      setMock(null);
      setNotice({ tone: "wait", text: state === "paid" ? "결제가 완료되었습니다." : "더 결제하실 금액이 없습니다." });
      router.refresh();
      return true;
    }
    if (state === "review") {
      setMock(null);
      setEnded(true);
      setNotice({ tone: "wait", text: TEXT.review });
      return true;
    }
    if (state === "unknown") {
      setMock(null);
      setUnknown(true);
      setNotice({ tone: "wait", text: TEXT.unknown });
      return true;
    }
    return false;
  }

  async function recheck({ quiet = false, first = false }: { quiet?: boolean; first?: boolean } = {}) {
    setBusy(true);
    setUnknown(false);
    if (!quiet) setNotice({ tone: "wait", text: TEXT.checking });
    try {
      // 결제 직후에는 반영이 조금 늦을 수 있어 몇 번 더 묻는다
      let state: State = "unknown";
      for (let i = 0; i < (quiet ? 1 : 3); i++) {
        if (i) await new Promise((r) => window.setTimeout(r, 2000));
        ({ state } = await call({ action: "check" }));
        if (state !== "unpaid" && state !== "unknown") break;
      }
      if (settled(state)) return;
      if (!quiet) setNotice({ tone: "info", text: (first && returnNote) || TEXT.unpaid });
    } catch (e) {
      if (!quiet) {
        setUnknown(true);
        setNotice({ tone: "error", text: failText(e, "결제 여부를 확인하지 못했습니다.") });
      }
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!retry && !tried) return;
    const t = window.setTimeout(() => recheck(retry ? { first: true } : { quiet: true }), 0);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** 토스페이먼츠 결제창을 연다. 결제를 마치면 결제사가 승인 주소로 보내고, 승인 뒤 이 화면으로 돌아온다 */
  async function openToss(start: TossStart) {
    let sdk: TossSdk;
    try {
      sdk = await loadTossSdk();
    } catch {
      setNotice({ tone: "error", text: "결제창을 불러오지 못했습니다. 인터넷 연결을 확인한 뒤 다시 시도해 주세요." });
      return;
    }
    // 결제창에서 뒤로 돌아왔을 때도 결제 여부를 다시 묻게 주소를 바꿔 둔다
    window.history.replaceState(window.history.state, "", `${window.location.pathname}?retry=1`);
    setNotice({ tone: "wait", text: "결제창에서 결제를 진행해 주세요." });
    try {
      await sdk(start.clientKey)
        .payment({ customerKey: sdk.ANONYMOUS ?? "ANONYMOUS" })
        .requestPayment({
          method: "CARD",
          amount: { currency: "KRW", value: start.amount },
          orderId: start.pgOrderId,
          orderName: start.orderName,
          successUrl: start.successUrl,
          failUrl: start.failUrl,
          customerName: start.customerName,
          ...(start.customerEmail ? { customerEmail: start.customerEmail } : {}),
          ...(start.customerPhone ? { customerMobilePhone: start.customerPhone } : {}),
          card: { useEscrow: false, flowMode: "DEFAULT", useCardPoint: false, useAppCardOnly: false },
        });
    } catch {
      // 결제창을 닫았거나 열지 못함 (결제는 되지 않았다)
      setNotice({ tone: "info", text: TEXT.unpaid });
    }
  }

  async function pay() {
    setNotice(null);
    setUnknown(false);
    setBusy(true);
    try {
      const { state, start } = await call({ action: "start" });
      if (state !== "start" || !start) {
        if (!settled(state)) setNotice({ tone: "error", text: "결제창을 열지 못했습니다. 잠시 뒤 다시 시도해 주세요." });
        return;
      }
      if (start.kind === "mock") setMock(start);
      else await openToss(start);
    } catch (e) {
      setNotice({ tone: "error", text: failText(e, "결제창을 열지 못했습니다.") });
    } finally {
      setBusy(false);
    }
  }

  /** 데모 결제 승인: 진짜 결제와 같은 길(금액 대조·주문 반영)을 탄다. 돈은 움직이지 않는다 */
  async function mockApprove() {
    if (!mock) return;
    setBusy(true);
    try {
      const { state, message } = await call({ action: "mock", pgOrderId: mock.pgOrderId, amount: mock.amount });
      if (settled(state)) return;
      setMock(null);
      setNotice({ tone: "error", text: message ?? "데모 결제를 반영하지 못했습니다. 다시 시도해 주세요." });
      // 금액이 바뀌었을 수 있다: 화면의 금액을 다시 읽는다
      router.refresh();
    } catch (e) {
      setNotice({ tone: "error", text: failText(e, "데모 결제를 처리하지 못했습니다.") });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      {card && demo && (
        <p role="note" className="flex items-start gap-2 rounded-lg border border-dashed border-[#e0b84a] bg-[#fff9e9] px-4 py-3 text-[13px] leading-5 text-[#8a5a00]">
          <span className="shrink-0 rounded bg-[#8a5a00] px-1.5 py-0.5 text-[11px] font-bold text-white">데모 결제</span>
          <span>연습용 결제입니다. 실제 결제는 이루어지지 않으며 돈이 빠져나가지 않습니다.</span>
        </p>
      )}

      {/* 확인 중·안내는 조용히(status), 문제는 바로(alert) 읽어 준다 */}
      <div aria-live={notice?.tone === "error" ? "assertive" : "polite"} role={notice?.tone === "error" ? "alert" : "status"}>
        {notice && <p className={`rounded-lg px-4 py-3 text-[13px] leading-5 ${noticeCls[notice.tone]}`}>{notice.text}</p>}
      </div>

      {!ended && (
        <>
          {unknown && (
            <button type="button" disabled={busy} onClick={() => recheck()} className={`${btn.primary} w-full`}>
              {busy ? "확인 중…" : "결제 여부 다시 확인"}
            </button>
          )}

          {card &&
            (mock ? (
              <section aria-label="데모 결제창" className="overflow-hidden rounded-xl border border-dashed border-[#e0b84a] bg-white">
                <p className="bg-[#8a5a00] px-4 py-1.5 text-center text-[12px] font-bold tracking-wide text-white">데모 결제</p>
                <div className="space-y-3 p-5 text-[13px] leading-6 text-ink">
                  <p>
                    <b>{won(mock.amount)}</b>을 결제한 것으로 처리합니다. 실제 카드 승인은 일어나지 않습니다.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" disabled={busy} onClick={mockApprove} aria-busy={busy} className={btn.brand}>
                      {busy ? "처리 중…" : "결제 승인"}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setMock(null);
                        setNotice({ tone: "info", text: TEXT.unpaid });
                      }}
                      className={btn.outline}
                    >
                      결제창 닫기
                    </button>
                  </div>
                </div>
              </section>
            ) : (
              <button type="button" disabled={busy} onClick={pay} aria-busy={busy} className={`${btn.brand} w-full`}>
                {busy ? "확인 중…" : `${won(amount)} 카드로 결제하기`}
              </button>
            ))}

          {bankAccounts.length > 0 && (
            <section className="rounded-xl border border-line px-5 py-4">
              <h2 className="text-[14px] font-bold text-ink">{card ? "계좌로 보내기 (무통장입금)" : "입금 안내"}</h2>
              <dl className="mt-3 space-y-1.5 text-[13px]">
                {bankAccounts.map((a) => (
                  <div key={a} className="flex gap-4">
                    <dt className="w-16 shrink-0 pt-1 text-sub">입금 계좌</dt>
                    <dd className="flex min-w-0 flex-wrap items-center gap-2 font-semibold text-ink">
                      <span className="min-w-0 select-all break-all tracking-wide">{a}</span>
                      <CopyButton value={a} label="입금 계좌" />
                    </dd>
                  </div>
                ))}
                <div className="flex gap-4">
                  <dt className="w-16 shrink-0 text-sub">입금 금액</dt>
                  <dd className="font-semibold text-ink">{won(amount)}</dd>
                </div>
              </dl>
              <p className="mt-3 text-[12px] leading-5 text-sub">
                {bankAccounts.length > 1 && "위 계좌 가운데 한 곳으로 보내 주세요. "}
                주문하신 분 이름으로, 금액을 똑같이 보내 주셔야 빨리 확인됩니다. 입금은 쇼핑몰에서 확인한 뒤 반영되며, 확인되면 이 화면에 결제 완료로 바뀝니다.
              </p>
            </section>
          )}

          {!card && bankAccounts.length === 0 && (
            <p className="rounded-xl bg-[#f8f8fa] px-5 py-4 text-[13px] leading-6 text-sub">지금은 이 화면에서 결제할 수 없습니다. 결제 방법은 쇼핑몰 고객센터로 문의해 주세요.</p>
          )}
        </>
      )}
    </div>
  );
}
