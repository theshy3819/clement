// 무통장입금: 결제창도 환불 API 도 없다. 관리자가 입금을 확인하고, 환불은 직접 송금한 뒤 기록만 남긴다.
import type { PaymentProvider } from "./provider";

export const bankProvider: PaymentProvider = {
  id: "bank",
  label: "무통장입금",
  manual: true,
  async cancel() {
    return { ok: true, transactionKey: null, canceledAt: new Date() };
  },
};
