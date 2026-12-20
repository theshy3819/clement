import { NextResponse, type NextRequest } from "next/server";
import { getCustomer } from "@/lib/server/customer/auth";
import { AppError, handle, tooMany } from "@/lib/server/errors";
import { grantOrderAccess } from "@/lib/server/order-access";
import { lookupOrder } from "@/lib/server/orders";
import { clearHits, clientIp, hit, peekHits } from "@/lib/server/rate-limit";
import { orderLookupSchema } from "@/lib/server/validation";
import { assertSameOrigin, readJson } from "@/lib/server/http";

/** 한 주문번호에 틀린 휴대폰 번호를 이만큼 넣으면 잠시 막는다 (번호 대입 방지) */
const ORDER_MAX_FAILS = 5;
const ORDER_WINDOW_MS = 30 * 60_000;
/** 한 IP 의 조회 횟수 (여러 주문번호를 훑는 것 방지) */
const IP_MAX = 30;
const IP_WINDOW_MS = 10 * 60_000;

/** 비회원 주문조회. 휴대폰 번호가 URL/로그에 남지 않도록 POST 로 받는다. */
export async function POST(req: NextRequest) {
  return handle(async () => {
    assertSameOrigin(req);
    const { orderNo, phone } = orderLookupSchema.parse(await readJson(req));

    if ((await hit(`lookup:ip:${clientIp(req.headers)}`, IP_WINDOW_MS)) > IP_MAX) {
      throw tooMany("조회를 너무 많이 시도했습니다. 10분 뒤에 다시 시도해 주세요.");
    }
    const orderKey = `lookup:order:${orderNo}`;
    if ((await peekHits(orderKey)) >= ORDER_MAX_FAILS) {
      throw tooMany("이 주문번호로 잘못된 조회가 여러 번 있어 30분 동안 조회를 막았습니다. 급하시면 고객센터로 문의해 주세요.");
    }

    try {
      const { order, customerId } = await lookupOrder(orderNo, phone);
      await clearHits(orderKey);
      // [재결제] 비회원 주문: 조회에 성공한 브라우저는 30분 동안 이 주문의 카드 결제·옵션 변경을 할 수 있다.
      // 회원 주문은 로그인한 본인만 할 수 있다. 버튼은 숨기지 않는다: 누르면 결제 화면이 로그인으로 보낸다 (고객이 막히지 않게)
      if (customerId == null) await grantOrderAccess(order.orderNo);
      // canCancel: 결제 전 취소 버튼을 보일지. 비회원 주문은 방금 받은 조회 인증으로, 회원 주문은 로그인한 본인일 때만 취소할 수 있다
      // (취소 API 가 같은 기준으로 다시 확인한다. 여기서는 눌러도 안 되는 버튼을 보이지 않으려는 것)
      const canCancel = customerId == null || (await getCustomer())?.id === customerId;
      return NextResponse.json({ order, canCancel });
    } catch (e) {
      if (e instanceof AppError && e.status === 404) await hit(orderKey, ORDER_WINDOW_MS);
      throw e;
    }
  });
}
