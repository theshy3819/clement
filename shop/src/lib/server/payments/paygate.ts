// 선택 결제 어댑터 (기본 꺼짐)
//
// 승인 결과를 돌려주지 않고 '결제됐는지'만 물어볼 수 있는 결제 게이트웨이를 쓰는 상점을 위한 어댑터다.
// 기본 결제 경로(payments/toss.ts)와 섞이지 않게 이 파일 안에 가둔다. 새 상점은 쓰지 않는다.
//
// - 환경변수 PAYGATE_ENABLED=1 과 아래 값이 모두 있을 때만 켜진다. 꺼져 있으면 관리자 화면에도 나타나지 않는다.
//     CARD_GATE_BASE        예: https://pay-gate.example (간편·일반 공용)
//     CARD_KSNET_USER_ID    간편 카드결제 아이디
//     CARD_MANUAL_USER_ID   일반 카드결제 아이디
//     CARD_MANUAL_PREFIX    수기결제 상품명 앞에 붙는 말 (상품명 = 앞말 + '-' 뺀 주문번호)
// - 간편 카드결제(card_simple): 인증결제창(/ksnet/checkout)을 띄운다. 결제 여부는 /ksnet/payment-status 로 묻는다.
// - 일반 카드결제(card_manual): 수기결제 링크(/pay-gate/gen-payment)를 띄운다. 결제 여부는 /pay-gate/payment-status 로 묻는다.
// - 결과를 알려 주는 콜백이 없어서, 고객이 결제창에서 돌아올 때와 cron 이 결제 여부를 묻고 입금 처리한다 (orders.ts 의 confirmCardPayment).
//   이 조회는 승인 금액을 알려 주지 않으므로 결제창을 연 금액 기록(orders.card_attempts)과 대조한다.
// - 환불 API 가 없다. 관리자가 결제사 화면에서 취소한 뒤 환불 기록만 남긴다 (manual 공급자).
import type { CardGate, PaymentMethod } from "@/lib/shop-types";
import type { PaymentProvider } from "./provider";

/** 수기결제 링크를 만들 때 붙이는 JSONP 콜백 함수 이름 (게이트웨이가 이 값이 없으면 400 을 준다) */
const PAY_JSONP_CALLBACK = "shopPay";

/** 'paid' 결제됨 · 'unpaid' 결제 안 됨(기록 없음 포함) · 'unknown' 알 수 없음(통신 오류 등) */
export type PayState = "paid" | "unpaid" | "unknown";

type Gate = { base: string; ksnetUser: string; manualUser: string; manualPrefix: string };

function gateConfig(): Gate | null {
  if (process.env.PAYGATE_ENABLED !== "1") return null;
  const base = process.env.CARD_GATE_BASE?.replace(/\/$/, "");
  const ksnetUser = process.env.CARD_KSNET_USER_ID ?? "";
  const manualUser = process.env.CARD_MANUAL_USER_ID ?? "";
  if (!base || (!ksnetUser && !manualUser)) return null;
  return { base, ksnetUser, manualUser, manualPrefix: process.env.CARD_MANUAL_PREFIX ?? "" };
}

/** 수기결제 상품명 = 앞말 + 주문번호('-' 뺌). pay-gate 는 '-' 가 들어간 상품명으로는 링크를 못 찾는다 */
const manualProductName = (g: Gate, orderNo: string) => g.manualPrefix + orderNo.replace(/-/g, "");

/** 어댑터가 켜져 있는지 (환경변수 기준). 꺼져 있으면 card_simple · card_manual 수단은 어디에도 나오지 않는다 */
export const paygateEnabled = () => gateConfig() !== null;

/** 이 결제수단을 지금 받을 수 있는지 */
export function paygateMethodReady(method: PaymentMethod) {
  const g = gateConfig();
  if (!g) return false;
  return method === "card_simple" ? !!g.ksnetUser : method === "card_manual" ? !!g.manualUser : false;
}

async function gateStatus(url: string): Promise<string> {
  try {
    const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(20_000) });
    if (!res.ok) return "error";
    const body = (await res.json()) as { status?: unknown };
    return typeof body.status === "string" ? body.status : "error";
  } catch {
    return "error";
  }
}

/** 게이트별 결제 여부. 'none' = 그 게이트를 쓰지 않음(아이디 미설정) */
export type GateStates = Record<CardGate, PayState | "none">;

/**
 * 게이트웨이가 이 주문의 돈을 받았는지 게이트별로 묻는다.
 * 결제수단을 바꾼 주문은 예전 수단으로도 결제될 수 있어서(수기결제 링크는 만료되지 않음) 두 곳을 다 본다.
 * 한쪽이 결제됐어도 멈추지 않고 둘 다 물어 이중 결제를 알아챈다.
 * 어댑터가 꺼져 있으면 전부 'unknown' (물어볼 곳이 없다)
 */
export async function payStates(orderNo: string): Promise<GateStates> {
  const g = gateConfig();
  if (!g) return { ksnet: "unknown", manual: "unknown" };
  const ask = async (gate: CardGate): Promise<PayState | "none"> => {
    let status: string;
    if (gate === "ksnet") {
      if (!g.ksnetUser) return "none";
      status = await gateStatus(`${g.base}/ksnet/payment-status?${new URLSearchParams({ user_id: g.ksnetUser, orderno: orderNo })}`);
    } else {
      if (!g.manualUser) return "none";
      status = await gateStatus(
        `${g.base}/pay-gate/payment-status?${new URLSearchParams({ user_id: g.manualUser, msd_order_product_name: manualProductName(g, orderNo) })}`,
      );
    }
    if (status === "paid") return "paid";
    // 'none' = pay-gate 에 이 주문의 결제 기록이 없음 (결제창을 열지 않았거나 결제 전)
    if (status === "unpaid" || status === "none") return "unpaid";
    console.error(`[paygate] ${gate} payment-status ${orderNo}: ${status}`);
    return "unknown";
  };
  const [ksnet, manual] = await Promise.all([ask("ksnet"), ask("manual")]);
  return { ksnet, manual };
}

/** 간편 결제창이 닫히며 부모 창에 보내는 postMessage 의 type (결제 화면이 이 값으로 '결제창에서 돌아옴'을 안다) */
const RETURN_MESSAGE = "ksnet-return";

/** redirect.message: 결제창이 끝났을 때 부모 창에 보내는 postMessage 의 type */
export type CardStart = { kind: "redirect"; url: string; origin: string; message: string } | { kind: "error"; message: string };

/** 앞서 만든 수기결제 링크로 다시 여는 결제창 */
export const savedLinkStart = (url: string): CardStart => ({ kind: "redirect", url, origin: new URL(url).origin, message: RETURN_MESSAGE });

/** 결제창 주소 만들기 */
export async function startCardPayment(input: {
  method: "card_simple" | "card_manual";
  orderNo: string;
  amount: number;
  buyerName: string;
  buyerPhone: string;
  /** 모바일 간편결제: 결제창에서 그냥 돌아올 때(취소·뒤로)의 주소 */
  returnUrl: string;
  /** 모바일 간편결제: 결제를 마치고 돌아올 주소 */
  doneUrl: string;
  mobile: boolean;
}): Promise<CardStart> {
  const g = gateConfig();
  if (!g) return { kind: "error", message: "지금은 카드결제를 받을 수 없습니다." };
  const origin = new URL(g.base).origin;
  if (input.method === "card_simple") {
    const q = new URLSearchParams({
      user_id: g.ksnetUser,
      orderno: input.orderNo,
      amt: String(input.amount),
      buyernm: input.buyerName,
      buyerTel: input.buyerPhone,
      mobile: input.mobile ? "true" : "false",
    });
    if (input.mobile) {
      q.set("back", input.returnUrl);
      q.set("done", input.doneUrl);
    }
    return { kind: "redirect", url: `${g.base}/ksnet/checkout?${q}`, origin, message: RETURN_MESSAGE };
  }
  // 수기결제 링크 생성. 원본은 브라우저에서 JSONP 로 부른다. 응답이 JSONP 여도 읽을 수 있게 괄호 안을 꺼낸다
  try {
    const q = new URLSearchParams({
      user_id: g.manualUser,
      msd_order_product_name: manualProductName(g, input.orderNo),
      msd_order_name: input.buyerName,
      // 게이트웨이가 하이픈 넣은 휴대폰 번호를 받으므로 010-1234-5678 형식으로 보낸다
      msd_order_mobile_number: input.buyerPhone.replace(/\D/g, "").replace(/^(\d{3})(\d{3,4})(\d{4})$/, "$1-$2-$3"),
      msd_order_price: String(input.amount),
      // 원본은 jQuery JSONP 라 callback 이 붙는다. pay-gate 가 이 값이 없으면 400 을 준다
      callback: PAY_JSONP_CALLBACK,
    });
    const res = await fetch(`${g.base}/pay-gate/gen-payment?${q}`, { cache: "no-store", signal: AbortSignal.timeout(20_000) });
    const text = (await res.text()).trim();
    let json: { url?: unknown } = {};
    try {
      json = JSON.parse(text.replace(/^[^({]*\(([\s\S]*)\);?$/, "$1")) as { url?: unknown };
    } catch {
      // 아래에서 기록
    }
    // 결제창 주소는 https 만 받는다 (엉뚱한 응답이 고객 창에 그대로 들어가지 않게)
    const linkOk = typeof json.url === "string" && /^https:\/\//i.test(json.url.trim()) && URL.canParse(json.url.trim());
    if (typeof json.url === "string" && linkOk) {
      if (process.env.NODE_ENV !== "production") console.log(`[paygate] gen-payment ${input.orderNo}: link ${new URL(json.url).origin}${new URL(json.url).pathname}`);
      return { kind: "redirect", url: json.url.trim(), origin: new URL(json.url).origin, message: RETURN_MESSAGE };
    }
    // 결제창을 못 받은 이유를 남긴다 (응답 앞부분만. 고객 정보는 응답에 없다)
    console.error(`[paygate] gen-payment ${input.orderNo}: HTTP ${res.status} ${res.headers.get("content-type") ?? ""} ${text.slice(0, 300)}`);
  } catch (e) {
    console.error(`[paygate] gen-payment ${input.orderNo}: ${e instanceof Error ? e.message : String(e)}`);
  }
  return { kind: "error", message: "결제창 불러오기에 실패하였습니다." };
}

/** 환불 기록용 공급자. 이 게이트웨이는 환불 API 가 없어 관리자가 결제사 화면에서 취소한 뒤 기록만 남긴다 */
export const paygateProvider: PaymentProvider = {
  id: "paygate",
  label: "카드결제 (결제 게이트웨이)",
  manual: true,
  async cancel() {
    return { ok: true, transactionKey: null, canceledAt: new Date() };
  },
};
