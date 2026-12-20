import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { readCartId } from "@/lib/server/cart";
import { ADMIN_COOKIE } from "@/lib/server/admin/auth";
import { capiConfigured, trackingFrom, type MetaTracking } from "@/lib/server/meta-capi";
import { getCustomer } from "@/lib/server/customer/auth";
import { AppError, badRequest, handle, tooMany } from "@/lib/server/errors";
import { createOrder } from "@/lib/server/orders";
import { clientIp, hit, peekHits } from "@/lib/server/rate-limit";
import { getSettings } from "@/lib/server/settings";
import { createOrderSchema, orderConsentSchema } from "@/lib/server/validation";
import { guestMayOrder } from "@/lib/checkout";
import { TRACK_CONSENT_COOKIE } from "@/lib/app-keys";
import { assertSameOrigin, readJson } from "@/lib/server/http";

/** 한 IP 가 한 시간에 만들 수 있는 주문 수 */
const IP_MAX_ORDERS = 30;
const IP_WINDOW_MS = 3_600_000;

/** 주문서 제출 → 주문 생성 + 재고 예약. 응답의 orderNo/amount/orderName 으로 결제창을 연다. */
export async function POST(req: NextRequest) {
  return handle(async () => {
    assertSameOrigin(req);
    const body = await readJson(req);
    const input = createOrderSchema.parse(body);
    const { agree } = orderConsentSchema.parse(body);
    const cartId = await readCartId();
    if (!cartId) throw badRequest("장바구니가 비어 있습니다.");
    // 로그인한 회원이면 회원 주문으로 남겨 마이페이지에서 볼 수 있게 한다
    const [customer, { checkout, integrations }] = await Promise.all([getCustomer(), getSettings()]);
    // 회원만 주문받는 상점: 주문서 화면을 거치지 않고 직접 부른 요청도 막는다
    if (!customer && !guestMayOrder(checkout.guestOrder)) throw new AppError(401, "LOGIN_REQUIRED", "회원만 주문할 수 있습니다. 로그인한 뒤 다시 주문해 주세요.");
    // 동의: 화면을 거치지 않고 직접 부른 요청도 체크 없이는 주문을 만들지 않는다. 비회원은 개인정보 수집·이용 동의도 받는다
    if (!agree.purchase) throw new AppError(400, "CONSENT_REQUIRED", "주문 내용과 결제 금액을 확인하고 구매에 동의해 주세요.", { field: "purchase" });
    if (!customer && !agree.privacy) throw new AppError(400, "CONSENT_REQUIRED", "개인정보 수집·이용에 동의해 주세요.", { field: "privacy" });
    // 개인통관고유부호: 받지 않는 상점은 보내온 값을 버리고, 필수인 상점은 비어 있으면 그 칸의 오류로 돌려준다
    if (checkout.customsCode === "off") input.customsCode = "";
    else if (checkout.customsCode === "required" && !input.customsCode) {
      throw new AppError(400, "VALIDATION_ERROR", "개인통관고유부호를 입력해 주세요.", [{ path: ["customsCode"], message: "개인통관고유부호를 입력해 주세요." }]);
    }
    // 메타 전환 API 를 쓸 때만: 결제 확정 때 구매 전환에 붙일 방문자 정보(_fbp·_fbc·IP·브라우저)를 주문에 남긴다
    let tracking: MetaTracking | null = null;
    if (capiConfigured()) {
      const jar = await cookies();
      // 관리자로 로그인한 브라우저의 주문(테스트 주문)은 구매 전환을 보내지 않게 표시해 둔다
      // 동의를 먼저 받는 상점에서 측정에 동의하지 않은 방문자의 주문도 보내지 않는다
      const declined = integrations.consentFirst && jar.get(TRACK_CONSENT_COOKIE)?.value !== "1";
      tracking = jar.has(ADMIN_COOKIE) || declined ? { skip: true } : trackingFrom(req.headers, (n) => jar.get(n)?.value, req.headers.get("referer"));
    }
    // 한 IP 에서 주문을 마구 만들어 재고를 묶어 두지 못하게 한다 (무통장 주문은 입금기한까지 재고를 잡는다). 만들어진 주문만 센다
    const ipKey = `order:ip:${clientIp(req.headers)}`;
    if ((await peekHits(ipKey)) >= IP_MAX_ORDERS) throw tooMany("주문이 너무 많이 접수되었습니다. 잠시 후 다시 시도하거나 고객센터로 문의해 주세요.");
    const order = await createOrder(cartId, input, customer?.id ?? null, tracking);
    await hit(ipKey, IP_WINDOW_MS);
    return NextResponse.json({ order }, { status: 201 });
  });
}
