// 설정(pay) → 지금 받을 수 있는 결제수단과 그 수단을 맡는 공급자
import { PAYMENT_METHODS, GATE_PAYMENT_METHODS, type PaymentMethod } from "@/lib/shop-types";
import type { PaySettings } from "../settings";
import { paygateEnabled, paygateMethodReady } from "./paygate";
import type { ProviderId } from "./provider";
import { getSecret } from "./secrets";

/** 토스페이먼츠 클라이언트 키: 설정에 넣은 값이 먼저, 없으면 환경변수 */
export const tossClientKey = (pay: PaySettings) => pay.tossClientKey.trim() || process.env.TOSS_CLIENT_KEY?.trim() || "";

/** 토스페이먼츠로 결제를 받을 준비가 됐는지 (클라이언트 키 + 시크릿 키) */
export async function tossReady(pay: PaySettings) {
  return !!tossClientKey(pay) && !!(await getSecret("pay.toss.secretKey"));
}

/** 테스트 키로 연결돼 있는지 (실제 돈이 움직이지 않는다) */
export const tossTestMode = (pay: PaySettings) => tossClientKey(pay).startsWith("test_");

/** 카드결제를 맡는 공급자: 데모 결제가 켜져 있으면 mock, 아니면 설정한 공급자 */
export const cardProviderId = (pay: PaySettings): Extract<ProviderId, "mock" | "toss"> => (pay.demoMode ? "mock" : pay.provider);

/** 이 수단을 맡는 공급자 */
export function providerOfMethod(method: string, pay: PaySettings): ProviderId {
  if (method === "card") return cardProviderId(pay);
  if (method === "card_simple" || method === "card_manual") return "paygate";
  return "bank";
}

/** 이 결제수단을 지금 받을 수 있는지 (설정에서 켰고 공급자가 준비됨) */
export async function methodAvailable(method: PaymentMethod, pay: PaySettings): Promise<boolean> {
  switch (method) {
    case "bank":
      return pay.bank && pay.bankAccounts.length > 0;
    case "card":
      // 데모 결제는 그 자체로 카드결제 연습 수단이다 (키 없이도 주문 흐름을 끝까지 돌려 볼 수 있게)
      return pay.demoMode || (pay.card && (await tossReady(pay)));
    case "card_simple":
      return pay.cardSimple && paygateMethodReady(method);
    case "card_manual":
      return pay.cardManual && paygateMethodReady(method);
  }
}

/** 주문서에 보일 결제수단 (보이는 순서대로) */
export async function availableMethods(pay: PaySettings): Promise<PaymentMethod[]> {
  const order: PaymentMethod[] = ["card", ...GATE_PAYMENT_METHODS, "bank"];
  const ok = await Promise.all(order.map((m) => methodAvailable(m, pay)));
  return order.filter((_, i) => ok[i]);
}

/** 관리자 화면에서 고를 수 있는 수단 (선택 어댑터 수단은 어댑터를 켠 상점에서만 보인다) */
export const adminPaymentMethods = (): PaymentMethod[] => (paygateEnabled() ? [...PAYMENT_METHODS, ...GATE_PAYMENT_METHODS] : PAYMENT_METHODS);

export { paygateEnabled };
