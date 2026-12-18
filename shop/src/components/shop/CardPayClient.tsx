"use client";

// 카드 결제 화면
// - 카드결제(card): 결제 공급자의 결제창을 연다. 서버가 준 값(start.kind)에 따라
//     toss → 토스페이먼츠 결제창(PC 는 화면 위 창, 모바일은 같은 창 이동). 결제를 마치면 결제사가 우리 서버의 승인 주소로 보내고, 승인되면 주문 완료 화면으로 간다.
//     mock → 데모 결제(설정 pay.demoMode): 화면 안의 연습용 결제창. 돈은 움직이지 않으며 '데모 결제' 띠를 언제나 보인다.
//   결제하지 못하고 돌아오면(?retry=1&pg=코드) 까닭을 알리고 다시 결제할 수 있게 한다. 주문은 그대로 둔다.
// - 선택 어댑터의 수단(card_simple · card_manual)은 서버가 준 주소(start.kind = redirect)를 팝업·같은 창으로 연다:
//     간편 카드결제는 PC 팝업·모바일 같은 창, 일반 카드결제는 결제 링크를 팝업(모바일은 새 탭)으로. 창이 닫히면 서버에 결제 여부를 묻는다.
//     주문서에서 막 넘어온 간편 카드결제를 결제 없이 닫고 돌아오면 주문을 취소하고 상품을 장바구니로 되돌린다 (결제 대기 주문을 남기지 않는다).
//     쓰던 주문서는 이 탭에 남아 있어 다시 적지 않아도 된다 (CheckoutClient 의 임시 저장).
// - 결제하지 않은 채 다른 페이지로 가려 하면(링크·메뉴·뒤로가기) 물어본 뒤 주문을 취소하고 상품을 장바구니로 되돌린다.
//   단, 주문 내역의 '카드 결제하기' 로 들어온 주문(fromList)은 이미 내역에 있는 주문이므로 묻지도 취소하지도 않는다.
//   '주문은 두고 나중에 결제하기' 링크도 주문을 그대로 둔다 (결제 기한이 지나면 자동 취소된다).
// - 일반 카드결제는 링크가 살아 있어 나중에 결제될 수 있으므로 자동으로 취소하지 않는다.
// - 팝업 차단을 피하려고 버튼을 누르는 순간 빈 창을 먼저 띄우고, 주소는 서버 응답 뒤에 넣는다.
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { STORAGE } from "@/lib/app-keys";
import { api, ApiError, notifyCartChanged } from "@/lib/client/api";
import { won } from "@/lib/format";
import { withJosa } from "@/lib/josa";
import { isGateMethod, paymentMethodLabel, type PaymentMethod } from "@/lib/shop-types";
import { btn, inputCls } from "./ui";

type State = "paid" | "unpaid" | "unknown" | "short" | "review" | "closed" | "switched" | "cancelled";
export type TossStart = {
  kind: "toss";
  clientKey: string;
  pgOrderId: string;
  amount: number;
  orderName: string;
  successUrl: string;
  failUrl: string;
  customerName: string;
  customerEmail: string | null;
  customerPhone: string | null;
};
export type MockStart = { kind: "mock"; pgOrderId: string; amount: number };
/** redirect: 선택 어댑터의 결제창 주소. message = 결제창이 끝났을 때 부모 창에 보내는 postMessage 의 type */
type Start = { kind: "redirect"; url: string; origin: string; message: string } | TossStart | MockStart;
/** info 안내(다시 해 볼 수 있음) · wait 확인 중 · error 문제 */
type Notice = { tone: "info" | "wait" | "error"; text: string };

type Props = {
  orderNo: string;
  method: PaymentMethod;
  amount: number;
  /** 결제창에서 돌아옴 (주소의 retry=1): 결제됐는지 먼저 확인한다 */
  retry: boolean;
  /** [재결제] 주문 내역·주문 상세의 '카드 결제하기' 로 들어옴 (주소의 check=1). 떠나도 주문을 취소하지 않는다 */
  fromList: boolean;
  /** [재결제] 결제창을 연 적이 있을 수 있는 주문 (화면에 들어올 때 이미 결제됐는지 조용히 한 번 확인한다) */
  tried: boolean;
  /** 결제를 마치고 돌아온 주소인지 (이때는 결제 확인이 늦어도 주문을 취소하지 않는다) */
  done: boolean;
  methods: PaymentMethod[];
  bankAccounts: string[];
  deadlineHours: number;
  ordererName: string;
  /** [재결제] 주문 상세 주소 (지금 결제하지 않거나 결제 여부를 확인하지 못했을 때 돌아갈 곳) */
  detailHref: string;
  /** 데모 결제로 결제되는 주문 (화면에 '데모 결제' 띠를 보인다) */
  demo: boolean;
  /** 결제창에서 결제하지 못하고 돌아온 까닭 (서버가 고른 안내 문구) */
  returnNote?: string;
};

const TOSS_SDK = "https://js.tosspayments.com/v2/standard";

export type TossSdk = ((clientKey: string) => { payment(opts: { customerKey: string }): { requestPayment(req: Record<string, unknown>): Promise<unknown> } }) & { ANONYMOUS?: string };

/** 결제창 스크립트를 한 번만 불러온다 (실패하면 다음에 다시 불러올 수 있게 태그를 지운다) */
let sdkLoading: Promise<TossSdk> | null = null;
export function loadTossSdk(): Promise<TossSdk> {
  const ready = () => (window as unknown as { TossPayments?: TossSdk }).TossPayments;
  const now = ready();
  if (now) return Promise.resolve(now);
  sdkLoading ??= new Promise<TossSdk>((resolve, reject) => {
    const el = document.createElement("script");
    el.src = TOSS_SDK;
    el.async = true;
    el.onload = () => {
      const sdk = ready();
      if (sdk) resolve(sdk);
      else reject(new Error("sdk"));
    };
    el.onerror = () => reject(new Error("sdk"));
    document.head.appendChild(el);
  }).catch((e) => {
    sdkLoading = null;
    document.head.querySelector(`script[src="${TOSS_SDK}"]`)?.remove();
    throw e;
  });
  return sdkLoading;
}

const isMobile = () => /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);

const noticeCls: Record<Notice["tone"], string> = {
  info: "bg-[#f8f8fa] text-ink",
  wait: "bg-brand-soft text-brand",
  error: "bg-[#fff0f0] text-[#d93036]",
};

const TEXT = {
  review: "결제는 확인됐지만 결제 내용을 한 번 더 확인하고 있습니다. 다시 결제하지 마시고 잠시 기다려 주세요. 문제가 있으면 고객센터에서 연락드리겠습니다.",
  short: "결제는 확인됐지만 그 사이 품절된 상품이 있습니다. 결제는 취소(환불)해 드리며 고객센터에서 연락드리겠습니다.",
  closed: "취소된 주문입니다. 다시 주문하려면 상품을 장바구니에 담아 주세요.",
  unpaid: "결제가 완료되지 않았어요. 다시 결제하거나 아래에서 다른 결제수단으로 바꿀 수 있어요.",
  unknown: "결제 여부를 아직 확인하지 못했습니다. 결제하셨다면 다시 결제하지 말고, 잠시 뒤 다시 확인해 주세요.",
  checking: "결제 여부를 확인하고 있습니다…",
};

export function CardPayClient({ orderNo, method, amount, retry, fromList: fromListProp, tried, done, methods, bankAccounts, deadlineHours, ordererName, detailHref, demo, returnNote }: Props) {
  const router = useRouter();
  /** 선택 어댑터의 수단 (팝업으로 열고, 닫히면 결제 여부를 묻는 방식) */
  const gate = isGateMethod(method);
  // 결제사 결제창에 다녀오면 주소의 check=1 이 사라진다. 떠나기 전에 탭에 적어 둔 표시로 '주문 내역에서 온 주문'임을 잇는다
  const listKey = `${STORAGE.payFromList}${orderNo}`;
  const [fromList] = useState(() => {
    if (fromListProp) return true;
    try {
      return typeof window !== "undefined" && window.sessionStorage.getItem(listKey) === "1";
    } catch {
      return false;
    }
  });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [mock, setMock] = useState<MockStart | null>(null);
  /** 더 결제할 수 없는 상태로 끝남 (결제 확인 중·품절·취소됨): 결제·취소 버튼을 치우고 주문 내역으로 안내한다 */
  const [ended, setEnded] = useState(false);
  /** 결제 여부를 확인하지 못함: '다시 확인' 버튼을 보인다 */
  const [unknown, setUnknown] = useState(false);
  const [bankAccount, setBankAccount] = useState(bankAccounts[0] ?? "");
  const [depositor, setDepositor] = useState("");
  const watching = useRef<number | null>(null);
  const popupRef = useRef<Window | null>(null);
  /** 열어 둔 결제창을 닫는다 (주문을 취소하거나 결제수단을 바꾼 뒤 그 창으로 결제되지 않게) */
  const closePopup = () => {
    if (watching.current) {
      window.clearInterval(watching.current);
      watching.current = null;
    }
    popupRef.current?.close();
    popupRef.current = null;
  };
  /** 더 물어볼 필요가 없는 상태 (결제됨·취소됨·결제수단 바꿈·결제창으로 이동 중·주문을 두고 나감) */
  const settled = useRef(false);
  const doneUrl = `/order/complete?orderNo=${encodeURIComponent(orderNo)}`;
  const payUrl = `/order/pay/${encodeURIComponent(orderNo)}`;

  const call = (body: Record<string, unknown>) => api<{ state: State; start?: Start; message?: string }>(`/api/orders/${encodeURIComponent(orderNo)}/pay`, { body });
  const failText = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : `${fallback} 인터넷 연결을 확인한 뒤 다시 시도해 주세요.`);

  function handleState(state: State) {
    if (state === "paid") {
      settled.current = true;
      setNotice({ tone: "wait", text: "결제가 완료되었습니다. 주문 완료 화면으로 이동합니다…" });
      router.replace(doneUrl);
      return true;
    }
    if (state === "short" || state === "closed" || state === "review") {
      settled.current = true;
      setEnded(true);
      setNotice({ tone: state === "review" ? "wait" : "error", text: TEXT[state] });
      return true;
    }
    return false;
  }

  /** 결제 전 주문을 취소하고 상품을 장바구니로 되돌린다 */
  async function cancelToCart(go: () => void = () => router.replace("/cart")) {
    closePopup();
    setBusy(true);
    setNotice(null);
    try {
      await call({ action: "cancel" });
      settled.current = true;
      notifyCartChanged();
      go();
    } catch (e) {
      if (e instanceof ApiError && e.code === "ALREADY_PAID") {
        settled.current = true;
        router.replace(doneUrl);
        return;
      }
      setNotice({ tone: "error", text: failText(e, "주문을 취소하지 못했습니다.") });
      setBusy(false);
    }
  }

  // 결제하지 않고 다른 페이지로 가려 할 때 (링크·메뉴·뒤로가기): 물어본 뒤 주문을 취소하고 상품을 장바구니로 되돌린다
  const leaveRef = useRef(cancelToCart);
  const recheckRef = useRef(recheck);
  useEffect(() => {
    leaveRef.current = cancelToCart;
    recheckRef.current = recheck;
  });
  useEffect(() => {
    // 결제창(같은 창)에서 뒤로가기로 돌아와 화면이 그대로 되살아난 경우: 결제됐는지 다시 확인한다
    const onShow = (ev: PageTransitionEvent) => {
      if (!ev.persisted) return;
      settled.current = false;
      recheckRef.current({ abandoned: true });
    };
    window.addEventListener("pageshow", onShow);
    // 주문 내역에서 결제하러 온 주문은 떠나도 그대로 둔다
    if (fromList) return () => window.removeEventListener("pageshow", onShow);

    const ask = () => window.confirm("다른 페이지로 이동하면 이 주문은 취소되고, 주문한 상품은 장바구니에 다시 담깁니다.\n이동할까요?");
    const onClick = (ev: MouseEvent) => {
      if (settled.current || ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
      const a = (ev.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      // '주문은 두고 나중에 결제하기': 묻지 않고 주문을 그대로 둔 채 나간다
      if (a.dataset.keepOrder != null) {
        settled.current = true;
        return;
      }
      const url = new URL(a.href, window.location.href);
      if (!/^https?:$/.test(url.protocol)) return;
      if (url.origin === window.location.origin && url.pathname === window.location.pathname) return;
      ev.preventDefault();
      ev.stopPropagation();
      if (!ask()) return;
      const same = url.origin === window.location.origin;
      leaveRef.current(() => (same ? router.push(url.pathname + url.search + url.hash) : (window.location.href = url.href)));
    };
    // 뒤로가기: 같은 주소를 한 칸 더 쌓아 두고, 그 칸이 빠질 때 물어본다
    const arm = () => {
      if (!window.history.state?.__payGuard) window.history.pushState({ ...window.history.state, __payGuard: true }, "", window.location.href);
    };
    const onPop = () => {
      if (settled.current) return;
      if (!ask()) return arm();
      leaveRef.current(() => window.history.back());
    };
    arm();
    document.addEventListener("click", onClick, true);
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("pageshow", onShow);
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("popstate", onPop);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * 결제됐는지 서버에 묻는다.
   * abandoned: 결제를 마치지 않고 결제창을 닫고 돌아온 경우. 주문서에서 막 넘어온 간편 카드결제가 안 됐으면 주문을 취소하고 장바구니로 보낸다.
   * quiet: 아직 결제를 시도하지 않았을 수 있는 고객(주문 내역에서 들어옴)에게는 한 번만 묻고 '결제 안 됨' 문구를 띄우지 않는다.
   */
  async function recheck({ abandoned = false, quiet = false, first = false }: { abandoned?: boolean; quiet?: boolean; first?: boolean } = {}) {
    setBusy(true);
    setUnknown(false);
    if (!quiet) setNotice({ tone: "wait", text: TEXT.checking });
    try {
      // 결제 직후에는 결제 서버 반영이 조금 늦을 수 있다. 바로 '결제 안 됨'으로 보고 주문을 취소하거나 다시 결제하게 만들지 않도록 몇 번 더 묻는다
      let state: State = "unknown";
      for (let i = 0; i < (quiet ? 1 : 4); i++) {
        if (i) await new Promise((r) => window.setTimeout(r, 2000));
        ({ state } = await call({ action: "confirm" }));
        if (state !== "unpaid" && state !== "unknown") break;
      }
      if (state === "unpaid" && abandoned && method === "card_simple" && !fromList) return await cancelToCart();
      if (handleState(state)) return;
      if (state === "unknown") {
        // 결제창을 연 적이 있는데 결과를 모른다: 조용한 확인이어도 알린다 (모르는 채로 다시 결제하면 두 번 결제될 수 있다)
        setUnknown(true);
        setNotice({ tone: "wait", text: TEXT.unknown });
      } else if (!quiet) {
        // 결제창에서 결제하지 못하고 돌아왔으면 그 까닭을 먼저 알린다
        setNotice({ tone: "info", text: (first && returnNote) || TEXT.unpaid });
      }
    } catch (e) {
      // 조용히 확인하다 실패한 것은 알리지 않는다. 결제창을 열 때 서버가 다시 확인한다
      if (!quiet) {
        setUnknown(true);
        setNotice({ tone: "error", text: failText(e, "결제 여부를 확인하지 못했습니다.") });
      }
    } finally {
      setBusy(false);
    }
  }

  // 결제창에서 돌아왔으면 (retry) 먼저 결제됐는지 확인한다.
  // [재결제] 그 밖에 결제창을 연 적 있는 주문이면 버튼을 누르기 전에 이미 결제됐는지 조용히 한 번 확인한다 (버튼을 누를 때도 서버가 다시 확인한다)
  useEffect(() => {
    if (!retry && !tried) return;
    const t = window.setTimeout(() => recheck(retry ? { abandoned: !done, first: true } : { quiet: true }), 0);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(
    () => () => {
      if (watching.current) window.clearInterval(watching.current);
    },
    [],
  );

  /** 토스페이먼츠 결제창을 연다. 결제를 마치면 결제사가 승인 주소로 보내므로 이 화면으로는 돌아오지 않는다 */
  async function openToss(start: TossStart) {
    let sdk: TossSdk;
    try {
      sdk = await loadTossSdk();
    } catch {
      setNotice({ tone: "error", text: "결제창을 불러오지 못했습니다. 인터넷 연결을 확인한 뒤 다시 시도해 주세요." });
      return;
    }
    try {
      if (fromList) window.sessionStorage.setItem(listKey, "1");
    } catch {
      // 저장소를 못 쓰는 브라우저: 표시 없이 진행한다
    }
    // 지금 주소를 retry 로 바꿔 두어 결제창에서 뒤로 돌아왔을 때도 결제 여부를 다시 묻는다
    window.history.replaceState(window.history.state, "", `${payUrl}?retry=1${fromList ? "&check=1" : ""}`);
    settled.current = true;
    setNotice({ tone: "wait", text: "결제창에서 결제를 진행해 주세요." });
    try {
      // 비회원·회원 모두 일반 결제창으로 연다 (카드 정보를 결제사에 저장하지 않는다)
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
      // 결제창을 닫았거나 열지 못함 (결제는 되지 않았다). 다시 결제할 수 있게 둔다
      settled.current = false;
      setNotice({ tone: "info", text: TEXT.unpaid });
    }
  }

  async function pay() {
    setNotice(null);
    setUnknown(false);
    const mobile = isMobile();
    // 팝업은 선택 어댑터의 결제창에만 쓴다 (모바일 간편결제는 같은 창으로 이동하므로 팝업이 필요 없다)
    const popup = !gate || (mobile && method === "card_simple") ? null : window.open("", "cardPay", "width=520,height=760");
    setBusy(true);
    try {
      const { state, start } = await call({ action: "start", mobile, fromList });
      if (!start) {
        popup?.close();
        if (!handleState(state)) {
          setUnknown(true);
          setNotice({ tone: "wait", text: "결제 여부를 확인하지 못해 결제창을 열지 않았습니다. 잠시 뒤 다시 시도해 주세요." });
        }
        return;
      }
      if (start.kind === "mock") {
        popup?.close();
        setMock(start);
        return;
      }
      if (start.kind === "toss") {
        popup?.close();
        await openToss(start);
        return;
      }
      // 지금 주소를 retry 로 바꿔 두어 뒤로가기·새로고침 때도 결제 여부를 다시 묻는다
      window.history.replaceState(window.history.state, "", `${payUrl}?retry=1${fromList ? "&check=1" : ""}`);
      if (mobile && method === "card_simple") {
        settled.current = true;
        setNotice({ tone: "wait", text: "결제창으로 이동합니다…" });
        window.location.href = start.url;
        return;
      }
      if (!popup) {
        setNotice({ tone: "error", text: "결제창이 열리지 않았습니다. 브라우저의 팝업 차단을 해제한 뒤 다시 눌러 주세요." });
        return;
      }
      popupRef.current = popup;
      popup.location.href = start.url;
      setNotice({ tone: "wait", text: "열린 결제창에서 결제를 진행해 주세요. 결제를 마치면 이 화면이 자동으로 넘어갑니다." });
      const onMessage = (ev: MessageEvent) => {
        if (ev.origin !== start.origin || ev.data?.type !== start.message) return;
        window.removeEventListener("message", onMessage);
        if (watching.current) window.clearInterval(watching.current);
        watching.current = null;
        recheck();
      };
      window.addEventListener("message", onMessage);
      watching.current = window.setInterval(() => {
        if (popup.closed) {
          window.clearInterval(watching.current!);
          watching.current = null;
          window.removeEventListener("message", onMessage);
          recheck({ abandoned: true });
        }
      }, 800);
    } catch (e) {
      popup?.close();
      setNotice({ tone: "error", text: failText(e, "결제창을 열지 못했습니다.") });
    } finally {
      setBusy(false);
    }
  }

  /** 데모 결제 승인: 진짜 결제와 같은 길(금액 대조·재고 확인·입금 처리)을 탄다. 돈은 움직이지 않는다 */
  async function mockApprove() {
    if (!mock) return;
    setBusy(true);
    try {
      const { state, message } = await call({ action: "mock", pgOrderId: mock.pgOrderId, amount: mock.amount });
      if (handleState(state)) return;
      setMock(null);
      if (state === "unknown") {
        setUnknown(true);
        setNotice({ tone: "wait", text: TEXT.unknown });
      } else setNotice({ tone: "error", text: message ?? "데모 결제를 반영하지 못했습니다. 다시 시도해 주세요." });
    } catch (e) {
      setNotice({ tone: "error", text: failText(e, "데모 결제를 처리하지 못했습니다.") });
    } finally {
      setBusy(false);
    }
  }

  async function switchTo(to: PaymentMethod) {
    closePopup();
    setBusy(true);
    setNotice(null);
    try {
      await call({ action: "switch", to, bankAccount, depositorName: depositor.trim() || undefined });
      if (to === "bank") settled.current = true;
      if (to === "bank") router.replace(doneUrl);
      else router.replace(`${payUrl}${fromList ? "?check=1" : ""}`);
      router.refresh();
    } catch (e) {
      setNotice({ tone: "error", text: failText(e, "결제수단을 바꾸지 못했습니다.") });
    } finally {
      setBusy(false);
    }
  }

  const others = methods.filter((m) => m !== method);
  return (
    <div className="space-y-5">
      {demo && (
        <p role="note" className="flex items-start gap-2 rounded-lg border border-dashed border-[#e0b84a] bg-[#fff9e9] px-4 py-3 text-[13px] leading-5 text-[#8a5a00]">
          <span className="shrink-0 rounded bg-[#8a5a00] px-1.5 py-0.5 text-[11px] font-bold text-white">데모 결제</span>
          <span>연습용 결제입니다. 실제 결제는 이루어지지 않으며 돈이 빠져나가지 않습니다.</span>
        </p>
      )}
      <div className="rounded-xl bg-[#f8f8fa] px-5 py-4">
        <p className="text-[12px] text-sub">주문번호</p>
        <p className="font-mono text-[15px] font-bold tracking-wide text-ink">{orderNo}</p>
        <p className="mt-2 text-[14px] text-ink">
          {paymentMethodLabel[method]} · <b>{won(amount)}</b>
        </p>
      </div>

      {/* 확인 중·안내는 조용히(status), 문제는 바로(alert) 읽어 준다 */}
      <div aria-live={notice?.tone === "error" ? "assertive" : "polite"} role={notice?.tone === "error" ? "alert" : "status"}>
        {notice && <p className={`rounded-lg px-4 py-3 text-[13px] leading-5 ${noticeCls[notice.tone]}`}>{notice.text}</p>}
      </div>

      {ended ? (
        <a href={detailHref} data-keep-order className={`${btn.primary} w-full`}>
          주문 내역 보기
        </a>
      ) : (
        <>
          {unknown && (
            <button type="button" disabled={busy} onClick={() => recheck()} className={`${btn.primary} w-full`}>
              {busy ? "확인 중…" : "결제 여부 다시 확인"}
            </button>
          )}
          {mock ? (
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
              {busy ? "확인 중…" : `${won(amount)} ${retry ? "다시 결제하기" : "결제하기"}`}
            </button>
          )}

          <button type="button" disabled={busy} onClick={() => cancelToCart()} className={`${btn.outline} w-full`}>
            주문 취소하고 장바구니로
          </button>

          {/* [재결제] 지금 결제하지 않을 때: 주문은 그대로 두고 나간다 (결제 기한이 지나면 자동 취소) */}
          <p className="text-center text-[13px]">
            <a href={detailHref} data-keep-order className="inline-flex min-h-9 items-center text-sub underline underline-offset-4 hover:text-ink">
              주문은 두고 나중에 결제하기
            </a>
          </p>

          {others.length > 0 && (
            <section className="space-y-3 rounded-xl border border-line p-5">
              <h2 className="text-[14px] font-bold text-ink">다른 결제수단으로 바꾸기</h2>
              {others.includes("bank") && (
                <div className="space-y-2">
                  {bankAccounts.length > 1 && (
                    <select aria-label="입금 계좌" value={bankAccount} onChange={(e) => setBankAccount(e.target.value)} className={inputCls}>
                      {bankAccounts.map((a) => (
                        <option key={a}>{a}</option>
                      ))}
                    </select>
                  )}
                  <input aria-label="입금자명" placeholder={`입금자명 (비우면 ${ordererName})`} value={depositor} onChange={(e) => setDepositor(e.target.value)} maxLength={30} className={inputCls} />
                  <p className="text-[12px] text-sub">무통장입금은 {deadlineHours}시간 안에 입금하지 않으면 자동 취소됩니다.</p>
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                {others.map((m) => (
                  <button key={m} type="button" disabled={busy} onClick={() => switchTo(m)} className={btn.outline}>
                    {withJosa(paymentMethodLabel[m], "으로/로")} 바꾸기
                  </button>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
