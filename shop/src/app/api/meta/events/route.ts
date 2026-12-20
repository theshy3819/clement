import { cookies } from "next/headers";
import { after, type NextRequest } from "next/server";
import { z } from "zod";
import { RELAY_EVENTS, pixelOffPath } from "@/lib/meta-events";
import { ADMIN_COOKIE } from "@/lib/server/admin/auth";
import { getCustomer } from "@/lib/server/customer/auth";
import { handle } from "@/lib/server/errors";
import { assertSameOrigin, readJson } from "@/lib/server/http";
import { buildEvent, capiConfigured, sendEvents, trackingFrom } from "@/lib/server/meta-capi";

const item = z.object({ id: z.string().max(40), quantity: z.number().int().min(0).max(100_000), item_price: z.number().min(0).max(1_000_000_000).optional() });

const schema = z.object({
  event: z.enum(RELAY_EVENTS),
  /** 브라우저 픽셀에 넣은 eventID 와 같은 값 (중복 제거) */
  eventId: z.string().regex(/^[\w-]{8,80}$/),
  /** 이벤트가 일어난 화면 주소 */
  url: z.string().max(2000),
  custom: z
    .object({
      content_type: z.literal("product"),
      content_ids: z.array(z.string().max(40)).max(200),
      contents: z.array(item).max(200),
      num_items: z.number().int().min(0).max(1_000_000),
      value: z.number().min(0).max(10_000_000_000),
      currency: z.literal("KRW"),
      content_name: z.string().max(200).optional(),
    })
    .optional(),
});

/**
 * 브라우저 픽셀이 보낸 이벤트를 메타 전환 API 로도 보낸다 (PageView·ViewContent·AddToCart·InitiateCheckout).
 * 같은 event_id 라 메타가 한 번으로 센다. 구매(Purchase)는 여기서 받지 않고 결제 확정 때 서버가 직접 보낸다.
 * 토큰(META_CAPI_TOKEN)이 없으면 아무 일도 하지 않는다.
 */
export async function POST(req: NextRequest) {
  return handle(async () => {
    assertSameOrigin(req);
    if (!capiConfigured()) return new Response(null, { status: 204 });
    const input = schema.parse(await readJson(req));
    // 우리 사이트 화면에서 일어난 이벤트만
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
    let url: string | null = null;
    try {
      const u = new URL(input.url);
      // 주소에 비밀값이 실리는 화면의 이벤트는 받지 않는다 (브라우저도 보내지 않지만 한 번 더 막는다)
      if (pixelOffPath(u.pathname)) return new Response(null, { status: 204 });
      if (u.host === host) url = input.url;
    } catch {
      // 주소가 이상하면 뺀다
    }
    const jar = await cookies();
    // 관리자로 로그인한 브라우저의 이벤트는 보내지 않는다 (픽셀도 켜지 않지만 한 번 더 막는다)
    if (jar.has(ADMIN_COOKIE)) return new Response(null, { status: 204 });
    const tracking = trackingFrom(req.headers, (n) => jar.get(n)?.value, url);
    // 로그인한 회원이면 이메일·전화번호를 해시해 같이 보낸다 (매칭률)
    const customer = await getCustomer().catch(() => null);
    const event = buildEvent({
      name: input.event,
      eventId: input.eventId,
      tracking,
      person: customer ? { email: customer.email, phone: customer.phone, externalId: customer.id } : undefined,
      custom: input.custom,
    });
    // 응답을 먼저 보내고 전송한다. 실패해도 던지지 않는다
    after(() => sendEvents([event]));
    return new Response(null, { status: 204 });
  });
}
