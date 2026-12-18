// 결제 공급자 등록부
import { getSettings } from "../settings";
import { bankProvider } from "./bank";
import { tossClientKey } from "./config";
import { mockProvider } from "./mock";
import { paygateProvider } from "./paygate";
import { fail, type PaymentProvider, type ProviderId } from "./provider";
import { tossProvider } from "./toss";

const toss: PaymentProvider = {
  ...tossProvider,
  async start(i) {
    const clientKey = tossClientKey((await getSettings()).pay);
    if (!clientKey) return fail("NO_CLIENT_KEY", "결제 연동 키가 설정되지 않았습니다.", true);
    return {
      ok: true,
      client: {
        kind: "toss",
        clientKey,
        pgOrderId: i.pgOrderId,
        amount: i.amount,
        orderName: i.orderName.slice(0, 100),
        // 주소에 물음표를 넣지 않는다 (결제창이 paymentKey · orderId · amount 를 붙여 돌려보낸다)
        successUrl: `${i.origin}/api/payments/toss/success`,
        failUrl: `${i.origin}/api/payments/toss/fail`,
        customerName: i.customerName.slice(0, 100),
        customerEmail: i.customerEmail,
        customerPhone: i.customerPhone && /^\d{8,15}$/.test(i.customerPhone) ? i.customerPhone : null,
      },
    };
  },
};

const PROVIDERS: Record<ProviderId, PaymentProvider> = { bank: bankProvider, mock: mockProvider, toss, paygate: paygateProvider };
const overrides = new Map<string, PaymentProvider>();

/**
 * 공급자 찾기. payments.provider 에는 공급자 이름 말고 수단 코드(관리자 입금 처리 기록: bank · card · card_simple …)도 들어 있다.
 * 그런 기록은 환불 API 가 없으므로 '직접 환불하고 기록만 남기는' 공급자로 다룬다
 */
export function getProvider(id: string): PaymentProvider {
  const o = overrides.get(id);
  if (o) return o;
  if (id in PROVIDERS) return PROVIDERS[id as ProviderId];
  if (id === "card_simple" || id === "card_manual") return paygateProvider;
  return bankProvider;
}

/** 결제창을 여는 공급자인지 (승인 요청을 받을 수 있는 공급자) */
export const isCheckoutProvider = (id: string): id is "mock" | "toss" => id === "mock" || id === "toss";

/** 테스트에서 공급자를 바꿔 끼운다 (null 이면 원래대로) */
export function setProviderForTest(id: ProviderId, provider: PaymentProvider | null) {
  if (process.env.NODE_ENV === "production") throw new Error("테스트 전용");
  if (provider) overrides.set(id, provider);
  else overrides.delete(id);
}

export type { PaymentProvider, ProviderId } from "./provider";
